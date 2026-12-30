//! Applies one action to the state.
//!
//! [`apply`] carries out what was asked. [`settle`] then lets the board flow: it seats Testers,
//! continues returned work, fills free places from Planned and works out what the cards show.
//! [`outcome`], [`tick`] and [`resume`] take in what the host found out. All of them are plain
//! functions over a [`Change`]; storing and undoing on error is the caller's.

mod access;
pub mod branch;
pub mod brief;
pub mod comments;
pub mod commits;
mod decide;
pub mod goal;
mod handed;
mod heal;
pub mod kind;
pub mod learn;
pub mod mirror;
pub mod moved;
pub mod network;
pub mod on_word;
mod orders;
mod outside;
pub mod overview;
pub mod parts;
mod plan;
pub mod quick;
pub mod repositories;
mod review;
pub mod reviewing;
pub mod rules;
#[cfg(test)]
pub(crate) mod scenarios;
pub mod sources;
mod standup;
mod start;
mod talk;
mod team;
#[cfg(test)]
pub(crate) mod tests;
mod ticket;
pub mod view;
mod work;
pub mod worked;

use crate::change::Change;
use crate::health::{self, IncidentKind};
use crate::limits;
use crate::model::*;
use crate::state::{Actor, Effect, EffectKind, EffectOutcome, State, Step, TaskRecord};
use crate::{design, policy, skills, usage};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) use access::THIS_TASK;
pub use access::use_access;
pub use review::{by_pull_request, may_go_out, seen as review_seen, text as pull_request_text};
pub(crate) use start::{activated, adopt, begin, edited_by_hand, is_left, leave, say_once};
pub use talk::{hold_back, is_persons, lead_failed};
pub use team::{
    allowed_setup, held, is_refused, members_of, model_refused, models_allowed, no_model, refused_in, waits_for_model,
};
pub use work::manual_edit;
pub(crate) use work::{ASKED, faultless, room_for};
pub use work::{ask_which_branch, checked_out, claim_version, comes_again};

const MINUTE: f64 = 60_000.0;
/// A member that shows no sign of life for this long lost its task. Any act of the member, a
/// saved step or [`renew`] starts the time again.
pub const LEASE_MS: f64 = 30.0 * MINUTE;
/// A woken member that has not picked up by then is woken again, then reported.
pub const PICKUP_MS: f64 = 5.0 * MINUTE;
/// Tries of one step before the task is held.
pub const MAX_TRIES: u32 = 3;
/// A member that is told to stop has this long to end its turn by itself.
pub const TO_END_SECONDS: u64 = 20;
/// An idle member's session is let go after this.
const IDLE_MS: f64 = 10.0 * MINUTE;
/// Nothing new starts while the Lead has not read what the person wrote, for this long at most.
const HEARD_MS: f64 = 10.0 * MINUTE;
/// Undo steps that are kept.
const UNDO_STEPS: usize = 300;
/// Steps of a task that are kept to look at.
const STEPS_KEPT: usize = 8;

/// The engine's own notes.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Book {
    /// How to take back what the Lead did, by the id of its [`LeadChange`].
    pub undo: BTreeMap<String, Undo>,
    /// The last lease generation of each task.
    pub generations: BTreeMap<u32, u32>,
    /// When the host was last asked to wake somebody for a delivery.
    pub woken: BTreeMap<String, f64>,
    /// Members with a live session, as far as the host said.
    pub running: BTreeSet<String>,
    /// When each member last gave a sign of life.
    pub heard: BTreeMap<String, f64>,
    /// The last message each member wrote itself. What the factory says in its name is not among them.
    pub wrote: BTreeMap<String, String>,
    /// A stronger model was given for this task only.
    pub model_for: BTreeMap<String, u32>,
    /// Paused because a limit was reached: goes on by itself when there is room again.
    pub limit_pause: bool,
    /// Records the engine made for the Lead that still lack the Lead's own words.
    pub unexplained: BTreeSet<String>,
    /// What had been spent when the person last looked.
    pub seen_spend_usd: Option<f64>,
    /// What was said once: a hand edit by its path with the digest of the content.
    pub said: BTreeMap<String, String>,
    /// The rolling updates worth looking back at, oldest first; the last one is the current one.
    pub briefings: Vec<Briefing>,
    /// Where every card was in the last of them.
    pub briefed: BTreeMap<u32, TaskState>,
    /// The edition of the default team it has taken over.
    pub team_edition: u32,
    /// The factory started without tasks: the person chooses each, and the Lead is not asked for more work.
    /// Holds what the person could not tell in the review, until the Lead first hears of a card.
    pub person_chooses: Option<Vec<String>>,
    /// When the Lead was last asked for more work ([`goal`]).
    pub fed: Option<goal::Fed>,
    /// What the team learned ([`learn`]), oldest first.
    pub lessons: Vec<Lesson>,
    /// What the Lead wrote down about Jira tickets ([`ticket`]), the newest last.
    pub tickets: Vec<TicketNotes>,
    /// Tasks whose start or merge keeps failing and is tried again, and why.
    pub trouble: BTreeMap<u32, String>,
    /// How often work on a task got stuck since it last came forward.
    pub stuck: BTreeMap<u32, u32>,
    /// Held tasks the Lead was reminded of: when, and how often.
    pub reminded: BTreeMap<u32, (f64, u32)>,
    /// Version numbers the host took for a commit before the version is recorded, by number.
    pub claimed: BTreeMap<u32, String>,
    /// The goal is being closed ([`goal`]).
    pub closing: Option<goal::Closing>,
    /// Lines of the goal that held when the whole product was tried, and at which version.
    pub tried: BTreeMap<String, u32>,
    /// How often a task went round for a reason that was not its product's: the test, this computer
    /// or a merge.
    pub no_fault: BTreeMap<u32, u32>,
    /// What the Lead was only told, by delivery: it reads it with the next thing that needs it.
    pub untold: Vec<String>,
    /// What the factory told the Lead and holds back, by delivery: the person's words go first, and
    /// nothing goes while paused.
    pub behind: Vec<String>,
    /// Messages of the factory the person asked for with a button, while the Lead has them.
    pub wished: BTreeSet<String>,
    /// What keeps going wrong and what was agreed about it ([`crate::health`]).
    pub health: crate::health::Kept,
    /// The standups of the last days, with what the Lead wrote for them.
    pub standups: crate::standup::Standups,
    /// Members the person has taken the running product from, with the task they had then.
    pub held: BTreeMap<String, u32>,
    /// What the person handed to the team, as it was before ([`handed`]).
    pub handed: BTreeMap<u32, handed::HandedOver>,
    /// Models this account was refused, until the person changes the team or looks again.
    pub refused_models: Vec<team::RefusedModel>,
    /// The tasks that waited in a repository when the person stopped the work there: they don't ask again.
    pub stopped_in: BTreeMap<RepositoryId, BTreeSet<u32>>,
    /// Whether finished work can land in a repository, once somebody has looked.
    pub landing: BTreeMap<RepositoryId, RepositoryLanding>,
    /// What the host does now in those that are being prepared.
    pub preparing: BTreeMap<RepositoryId, PrepareStep>,
    /// Tasks for which the person ruled a repository out and nobody has chosen another.
    pub unplaced: BTreeSet<u32>,
    /// Those of them whose checks were still open when a repository was chosen.
    pub open_checks: BTreeSet<u32>,
    /// The tasks that waited there when the person agreed to a repository that is being prepared.
    pub prepared_for: BTreeMap<RepositoryId, BTreeSet<u32>>,
    /// Counts above the machine's number that were lowered since: only taking that back brings one again.
    pub lowered: BTreeMap<RepositoryId, repositories::Lowered>,
    /// How often in a row the Architect was asked for the brief of a task and gave none ([`brief`]).
    pub no_brief: BTreeMap<u32, u32>,
    /// The sub-task the host made in Jira for a part, by its key: nothing else is ever deleted there.
    pub sub_tasks: BTreeMap<u32, String>,
    /// Parts for which a sub-task was asked of Jira and nobody knows yet what became of it.
    pub sub_task_tries: BTreeMap<u32, SubTaskTry>,
    /// What is known about the repositories, and the readings ([`network`]).
    pub network: network::Kept,
}

/// What was sent to Jira for a part, noted before it was sent. A sub-task says nothing of us, so one whose
/// answer was lost is found by this alone.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SubTaskTry {
    /// `ORD-820`.
    pub parent: String,
    pub summary: String,
    /// Wiki markup. Another try sends the same.
    pub description: String,
    pub at_ms: f64,
    /// The sub-tasks the parent had right before.
    pub known: BTreeSet<String>,
}

/// The inverse of one change by the Lead. It takes back only what still is as the Lead left it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Undo {
    Added {
        task: u32,
    },
    Edited {
        task: u32,
        before: Box<Agreement>,
        after: Box<Agreement>,
    },
    Ordered {
        before: Vec<u32>,
        #[serde(default)]
        after: Vec<u32>,
    },
    Aside {
        task: u32,
    },
    TakenBack {
        task: u32,
        reason: String,
    },
    Model {
        member: String,
        before: Option<String>,
        effort: Option<String>,
        after: String,
    },
    Specialist {
        member: String,
    },
    /// A ticket the factory or the Lead linked, or that a task goes out without one.
    Ticket {
        task: u32,
    },
    /// The person said the task is done ([`on_word`]).
    Closed {
        task: u32,
    },
    /// A ticket the Lead moved in Jira for the person. The host moves it back first.
    Moved {
        ticket: String,
        from: String,
        to: String,
    },
    /// Work somebody else did, linked to its ticket ([`worked`]).
    Work {
        ticket: String,
        work: String,
    },
    /// Something Health wrote down for whoever starts work.
    Lesson {
        lesson: String,
    },
    /// An access Health gave to a role: it is over with its rule.
    Standing,
    /// A skill Health turned off.
    SkillOff {
        skill: String,
    },
    /// The repository the Lead chose for a task. `ruled_out`: before that the task was in none.
    Placed {
        task: u32,
        before: Option<RepositoryId>,
        after: Option<RepositoryId>,
        ruled_out: bool,
    },
    /// The person dropped a quick task ([`quick`]).
    Dropped {
        task: u32,
    },
    /// Only the Lead can put it back: it is asked to.
    Ask,
}

/// What a task agreed on, as far as it can be edited.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agreement {
    pub title: String,
    pub goal: String,
    pub line: String,
    pub size: TaskSize,
    pub priority: TaskPriority,
    pub includes: Vec<String>,
    pub excludes: Vec<String>,
    pub may_touch: Vec<String>,
    pub after: Vec<u32>,
    pub checks: Vec<TaskCheck>,
    #[serde(default)]
    pub person_judges: Vec<String>,
}

/// Whether a member can take something on.
pub(crate) enum Seat {
    Free,
    /// Why not, as a part of a sentence.
    Taken(String),
}

/// The task a member works on or still holds.
fn busy_with(state: &State, member: &Member) -> Option<u32> {
    member.task.or_else(|| state.tasks.values().find(|t| t.holder() == Some(&member.name)).map(|t| t.card.id))
}

fn seat(state: &State, member: &Member, task: Option<&TaskRecord>) -> Seat {
    if member.role == Role::Tester
        && let Some(why) = task.and_then(|t| policy::not_independent(state, t, &member.name))
    {
        return Seat::Taken(why);
    }
    match member.state {
        MemberState::Gone => Seat::Taken(format!("{} left the team", member.label)),
        MemberState::NotAnswering => Seat::Taken(format!("{} is not answering", member.label)),
        _ if busy_with(state, member).is_some() => Seat::Taken(talk::busy_reason(state, member)),
        _ => Seat::Free,
    }
}

// ---------------------------------------------------------------------------------------------
// Actions

/// Carries out one action. The caller has checked [`policy::check`] and calls [`settle`] after.
pub fn apply(c: &mut Change<'_>, action: FactoryAction) -> IdeResult<()> {
    use FactoryAction as A;
    if let Actor::Member { name, .. } = c.actor {
        sign_of_life(c, &name.clone());
    }
    // A recap that waits stays until it is dismissed.
    if c.is_person() && crate::briefing::recap(c.state, c.now_ms).is_none() {
        looked(c);
    }
    match action {
        A::Pause { reason } => pause(c, reason, false),
        A::Resume => go_on(c),
        A::Decide { decision, revision, option, note } => decide::decide(c, &decision, revision, &option, note),
        A::UndoChange { change } => decide::undo(c, &change),
        A::SetDelegation { delegation } => {
            policy::workflow_holds(&delegation)?;
            // Changed with [`FactoryAction::SetBranch`] only, which sees to the work that is under way.
            let branch = std::mem::take(&mut c.state.delegation.branch);
            c.state.delegation = Delegation { branch, ..delegation };
            Ok(())
        }
        A::SetTeam { team } => team::set(c, team),
        A::SetKind { kind } => kind::set(c, &kind),
        A::SetBranch { branch } => branch::set(c, &branch),
        A::SetPlan { revision, change } => plan::edit(c, revision, change),
        A::RestoreVersion { version } => work::restore(c, version),
        A::DismissRecap => {
            looked(c);
            Ok(())
        }
        A::DismissResumed => {
            c.state.resumed = None;
            Ok(())
        }
        A::StandupAsk { range, task, section, text } => standup::ask(c, range, task, section, &text),
        A::StandupRefresh { range } => standup::refresh(c, range),
        A::StandupForm { section, short, people } => standup::form(c, section, short, people),
        A::StandupForget { wish } => standup::forget(c, &wish),
        A::StandupRemoveNote { note } => standup::remove_note(c, &note),

        A::ReadRepositories { ids, anew } => network::read(c, ids, anew),
        A::StopReading => network::stop(c),
        A::GoOnReading => network::go_on(c),
        A::CorrectRepository { repository, what, owner } => network::correct(c, &repository, what, owner),
        A::CorrectConnection { connection, answer } => network::correct_link(c, &connection, answer),
        A::LeaveOut { repository } => network::leave_out(c, &repository),
        A::TakeIn { repository } => network::take_in(c, &repository),
        A::AddKnowledge { repository, text } => network::add_knowledge(c, &repository, &text),
        A::TakeOutKnowledge { repository, line } => network::take_out_knowledge(c, &repository, &line),
        A::KnowledgeSeen { change } => {
            network::seen(c, change.as_deref());
            Ok(())
        }
        A::UndoKnowledge { change, keep } => network::undo(c, &change, keep),
        A::NoticeAnswered { notice } => network::answered(c, notice),

        A::Post { task, text, reply_to, proof, pin } => talk::post(c, task, &text, reply_to, proof, pin),
        A::AskLead { text, about, proof } => talk::ask_lead(c, &text, about, proof),
        A::AskInTask { task, text, about, proof } => talk::ask_in_task(c, task, &text, about, proof),
        A::OverviewAsk { task, text, tone } => overview::ask(c, task, &text, tone),
        A::OverviewWrite { task, lines } => overview::write(c, task, lines),
        A::OverviewUndo { task } => overview::undo(c, task),
        A::OverviewFirst { task } => overview::first(c, task),
        A::AskAgain { message } => talk::ask_again(c, &message),
        A::StopAnswer { message } => talk::stop_answer(c, &message),
        A::PassToTeam { task, text, message } => talk::pass_to_team(c, task, &text, &message),
        A::EditMessage { message, text } => talk::edit(c, &message, &text),
        A::SendPins { task, pins } => work::send_pins(c, task, pins),
        A::ResolvePin { message } => work::resolve_pin(c, &message),
        A::AddCriterion { task, text, message } => work::add_criterion(c, task, &text, message),
        A::PickUp { delivery } => talk::pick_up(c, &delivery),
        A::PassOn { delivery, to, reason } => talk::pass_on(c, &delivery, &to, &reason),
        A::BlockDelivery { delivery, reason } => talk::block(c, &delivery, &reason),
        A::Tell { task, text, proof } => talk::tell(c, task, &text, proof),

        A::CommentReply { task, comment, text } => comments::reply(c, task, &comment, &text),
        A::CommentWrite { task, source, text } => comments::write(c, task, source, &text),
        A::CommentSend { task, comment, note } => comments::send(c, task, &comment, note),
        A::CommentPost { task, comment, .. } => comments::begin_post(c, task, &comment),
        A::CommentPostNow { task, source, text, reply_to } => comments::post_now(c, task, source, &text, reply_to),
        A::CommentDiscard { task, comment } => comments::discard(c, task, &comment),
        A::CommentThread { task, comment, status } => comments::set_thread(c, task, &comment, status),
        A::CommentLike { task, comment, liked } => comments::like(c, task, &comment, liked),
        A::CommentEdit { task, comment, reply, text } => comments::edit(c, task, &comment, reply.as_deref(), &text),
        A::CommentDelete { task, comment, reply } => comments::delete(c, task, &comment, reply.as_deref()),
        A::CommentOnLine { task, path, line, text, blocking } => {
            comments::on_line(c, task, &path, line, &text, blocking)
        }
        A::CommentAnswer { task, comment, text } => comments::answer(c, task, &comment, &text),
        A::CommentCheck { task, comment, fine, note } => comments::check(c, task, &comment, fine, &note),
        A::CommentReport { task, comment, doing, done, decision } => {
            comments::report(c, task, &comment, &doing, done, decision)
        }

        A::CommitInclude { task, paths } => commits::include(c, task, paths),
        A::CommitLeaveOut { task, paths } => commits::leave_out(c, task, paths),
        A::CommitDiscard { task, paths } => commits::discard(c, task, paths),
        A::CommitMoveToTask { task, paths } => commits::move_to_task(c, task, paths),
        A::CommitMessage { task, commit, message } => commits::message(c, task, commit, message),
        A::CommitNotSecret { task, path, prints } => commits::not_secret(c, task, path, prints),
        A::CommitUndo { task, undo } => commits::undo(c, task, undo),

        A::AddTask { task } => work::add(c, task),
        A::EditTask { task, revision, change } => work::edit(c, task, revision, change),
        A::OrderPlanned { tasks } => work::order(c, &tasks),
        A::SetAside { task, reason } => work::set_aside(c, task, &reason),
        A::TakeBack { task } => work::take_back(c, task),
        A::MarkDone { tasks, message } => on_word::mark_done(c, &tasks, message.as_deref()),
        A::Reopen { tasks, message } => on_word::reopen(c, &tasks, message.as_deref()),
        A::Restart { task } => work::restart(c, task),
        A::TakeMerge { task } => work::take_merge(c, task),
        A::RunChecks { task, checks } => work::run_checks(c, task, &checks),
        A::AddRepository { source, name } => repositories::add(c, source, name),
        A::SetTaskRepository { task, repository } => {
            brief::may_choose(c, task)?;
            repositories::place(c, task, &repository)?;
            brief::chosen(c, task)
        }
        A::UnplaceTask { task } => {
            repositories::unplace(c, task)?;
            brief::open_again(c, task)
        }
        A::ApproveWork { repository, terms, revision } => repositories::approve(c, &repository, terms, revision),
        A::EditTerms { repository, terms, revision, also, undo } => {
            let first = TermsChange { repository, terms, revision };
            repositories::edit_terms(c, std::iter::once(first).chain(also).collect(), undo)
        }
        A::RefuseWork { repository, task } => {
            let before = c.state.book.unplaced.clone();
            repositories::refuse(c, &repository, task)?;
            brief::refused(c, &repository, &before)
        }
        A::StopWork { repository } => repositories::stop(c, &repository),
        A::ChangeBrief { task, repository, change, revision } => brief::change(c, task, &repository, change, revision),
        A::ApproveBrief { task, landing, answers, revision } => brief::approve(c, task, landing, answers, revision),
        A::PlanAgain { task, not } => brief::again(c, task, not),
        A::WriteBrief { task, brief } => brief::write(c, task, brief),
        A::SayWrongRepository { task, repository, why, evidence } => moved::said(c, task, &repository, &why, evidence),
        A::MoveTask { task, repository } => moved::move_task(c, task, &repository),
        A::NeedsBoth { task, repository } => moved::needs_both(c, task, &repository),
        A::StayHere { task } => moved::stay(c, task),
        A::MakeSubTaskAgain { task } => parts::try_sub_task_again(c, task),
        A::HandToTeam { task, repository } => handed::hand_over(c, task, repository.as_deref()),
        A::TakeFromTeam { task } => handed::take_from_team(c, task),
        A::PutBackWork { task, work } => worked::put_back(c, task, &work),
        A::MarkSeen { tasks } => outside::seen(c, &tasks),
        A::AskAboutTicket { ticket, ask, note } => ticket::ask(c, &ticket, ask, &note),
        A::DraftComment { ticket, text } => ticket::draft(c, &ticket, &text),
        A::DropDraft { ticket } => ticket::drop_draft(c, &ticket),
        A::LinkTicket { task, ticket, why } => review::link(c, task, &ticket, &why),
        A::NoTicket { task, why } => review::goes_without(c, task, &why),
        A::NoteTouches { ticket, endpoints, files } => ticket::touches(c, &ticket, endpoints, files),
        A::StartReview { .. }
        | A::ReadReviewAgain { .. }
        | A::StopReview { .. }
        | A::DraftReview { .. }
        | A::EditFinding { .. }
        | A::AddFinding { .. }
        | A::SetReviewVote { .. }
        | A::SendReview { .. } => reviewing::apply(c, action),
        A::HoldMember { member, hold } => team::hold(c, &member, hold),
        A::Link { task, kind, to, message, note } => work::link(c, task, kind, to, message, note),
        A::Unlink { task, link } => work::unlink(c, task, &link),
        A::Assign { task, member } => work::assign(c, task, &member),
        A::Take { task } => work::take(c, task),
        A::Stuck { task, reason } => work::stuck(c, task, &reason),
        A::Handover { task, note, tests, person } => work::handover(c, task, &note, tests, person),
        A::Report { task, candidate, results, note, defects } => {
            work::report(c, task, &candidate, results, &note, defects)
        }
        A::WaiveDefect { defect, note } => goal::waive(c, &defect, note),
        A::Land { task } => work::land(c, task),
        A::AssignEdit { edit, task } => work::assign_edit(c, &edit, task),
        A::RecreateWorkspace { task } => work::recreate(c, task),
        A::SetTaskServers { task, off } => usage::set_servers(c, task, off),

        A::AskAccess { task, action, target, why } => access::ask(c, task, &action, &target, &why),
        A::AnswerAccess { grant, revision, answer, note } => access::answer(c, &grant, revision, answer, note),
        A::RevokeAccess { grant } => access::revoke(c, &grant),
        A::GiveBackAccess { grant } => access::give_back(c, &grant),

        A::AskPerson { decision } => decide::ask(c, decision),
        A::RecordChange { task, what, why, would_ask } => decide::record(c, task, &what, &why, would_ask),
        A::AddSpecialist { name, responsibility, tools } => team::add_specialist(c, &name, &responsibility, tools),
        A::ReplaceMember { member, reason } => team::replace(c, &member, &reason),
        A::SetModel { member, model, effort, reason } => team::set_model(c, &member, &model, effort, &reason),

        A::FinishGoal { items, note } => goal::finish(c, items, &note),
        A::Remember { text, why, paths, task } => learn::remember(c, &text, &why, paths, task),
        A::ForgetLesson { lesson } => learn::forget(c, &lesson),
        A::StandupWrite { text } => standup::write(c, text),

        A::SetLimits { .. } | A::CleanUp { .. } => limits::apply(c, action),
        A::AnswerProposal { proposal, approve } => goal::answer_proposal(c, &proposal, approve),
        A::ReopenProposal { proposal } => goal::reopen_proposal(c, &proposal),
        A::AnswerSuggestion { suggestion, answer } => heal::answer(c, &suggestion, answer),
        A::PutBack { rule } => heal::put_back(c, &rule),
        A::ProposeRule { rule, name, group, text, message } => rules::propose(c, rule, &name, group, &text, message),
        A::AnswerRule { proposal, accept } => rules::answer(c, &proposal, accept),
        A::ReopenRule { proposal } => rules::reopen(c, &proposal),
        A::RewordRule { rule, text } => rules::reword(c, &rule, &text),
        A::UndoWording { rule } => rules::undo_wording(c, &rule),
        A::SetSkill { .. } | A::UpdateSkill { .. } | A::RollBackSkill { .. } | A::ChooseSkill { .. } => {
            skills::apply(c, action)
        }
        A::DesignPageAdd { .. }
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
        | A::DesignTakeBack { .. }
        | A::DesignEntryFrom { .. }
        | A::DesignHold { .. }
        | A::DesignComment { .. }
        | A::DesignReply { .. }
        | A::DesignResolve { .. }
        | A::DesignChoose { .. }
        | A::DesignMix { .. }
        | A::DesignOffer { .. }
        | A::DesignCompare { .. }
        | A::DesignAccept { .. }
        | A::DesignBuiltBySet { .. }
        | A::DesignSampleAdd { .. }
        | A::DesignEntrySave { .. }
        | A::DesignAdd { .. } => design::apply(c, action),
    }
}

/// Adds the story that builds designs, with a sub-task for each of `parts`, each after the one before it.
/// Answers their numbers. What they say comes from the designs, so they may ask for more checks than the
/// Lead would name.
pub(crate) fn add_story(c: &mut Change<'_>, story: NewTask, parts: Vec<NewTask>) -> IdeResult<(u32, Vec<u32>)> {
    let add = |c: &mut Change<'_>, task: NewTask| {
        work::add_from_design(c, task)?;
        c.task.ok_or_else(|| IdeError::internal("the new task has no number"))
    };
    let id = add(c, story)?;
    let mut made: Vec<u32> = Vec::with_capacity(parts.len());
    for part in parts {
        let after = made.last().copied().into_iter().collect();
        made.push(add(c, NewTask { parent: Some(id), after, ..part })?);
    }
    if !made.is_empty() {
        parts::divide(c, id, &made)?;
        c.task = Some(id);
        c.made = Some(id.to_string());
        c.next = Some(format!("The first sub-task of #{id} starts when its turn comes and there is room."));
    }
    Ok((id, made))
}

/// Takes a story nobody has begun off the board, with its sub-tasks.
pub(crate) fn take_story_back(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    work::set_aside(c, id, "You took it back.")
}

/// Tells whoever builds `id` something in the task's conversation. While somebody else has the task,
/// it is there for when they go on with it. The same words are not said twice before they were read.
pub(crate) fn tell_builder(c: &mut Change<'_>, id: u32, text: &str) {
    let waits = |d: &Delivery| matches!(d.state, DeliveryState::Queued | DeliveryState::ForInformation);
    let unread = |m: &Message| m.deliveries.iter().all(waits);
    let last = c.state.messages.iter().rev().find(|m| m.task == Some(id));
    if last.is_some_and(|m| m.kind == MessageKind::Change && m.text == text && unread(m)) {
        return;
    }
    let by = c.author();
    let message = talk::say(c, Some(id), MessageKind::Change, &by, text);
    let Some(task) = c.state.tasks.get(&id) else { return };
    let builds =
        |name: &&str| c.state.member(name).is_some_and(|m| m.state != MemberState::Gone && m.role != Role::Tester);
    if let Some(holder) = task.holder().filter(builds).map(str::to_owned) {
        talk::send(c, &message, &holder, Some(&holder), DeliveryState::Queued, None);
    } else if let Some(builder) = task.candidate().map(|k| k.by.as_str()).filter(builds).map(str::to_owned) {
        talk::deliver(c, &message, &builder, Some(&builder), DeliveryState::ForInformation, None);
    }
}

/// The person is here: what happened up to now is no news any more.
fn looked(c: &mut Change<'_>) {
    c.state.seen_ms = c.now_ms;
    c.state.book.seen_spend_usd = Some(c.state.usage.spend_usd.used);
}

fn pause(c: &mut Change<'_>, reason: Option<String>, by_limit: bool) -> IdeResult<()> {
    if c.state.paused {
        // The person's pause outlasts the limit's.
        c.state.book.limit_pause &= by_limit;
        c.state.paused_reason = reason.or(c.state.paused_reason.take());
        return Ok(());
    }
    c.state.paused = true;
    c.state.paused_reason = reason;
    c.state.book.limit_pause = by_limit;
    c.drop_pending(None, |k| *k == EffectKind::ResumeAll);
    c.effect(None, EffectKind::PauseAll);
    c.next = Some(format!(
        "Members at work have up to {TO_END_SECONDS} seconds to end their turn, then they are stopped. The files they \
         changed stay in their workspaces, and work goes on from the last step on record."
    ));
    Ok(())
}

fn go_on(c: &mut Change<'_>) -> IdeResult<()> {
    if !c.state.paused {
        return Ok(());
    }
    if let Some((_, why)) = limits::stop(c.state) {
        return Err(IdeError::unavailable(format!("The work can't go on yet. {why}")));
    }
    c.state.paused = false;
    c.state.paused_reason = None;
    c.state.book.limit_pause = false;
    // The time spent paused is nobody's silence.
    let until = c.now_ms + LEASE_MS;
    for task in c.state.tasks.values_mut() {
        if let Some(lease) = &mut task.lease {
            lease.until_ms = until;
        }
    }
    c.drop_pending(None, |k| *k == EffectKind::PauseAll);
    c.effect(None, EffectKind::ResumeAll);
    talk::wake_waiting(c, None);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Signs of life and saved steps

/// A member acted: its leases run on and its failures are over.
fn sign_of_life(c: &mut Change<'_>, name: &str) {
    let (now, paused) = (c.now_ms, c.state.paused);
    let Some(m) = c.state.member_mut(name) else { return };
    if m.state == MemberState::NotAnswering {
        m.state = if paused { MemberState::Paused } else { MemberState::Idle };
        m.since_ms = Some(now);
    }
    c.state.book.running.insert(name.to_owned());
    c.state.book.heard.insert(name.to_owned(), now);
    for task in c.state.tasks.values_mut() {
        if let Some(lease) = task.lease.as_mut().filter(|l| l.member == name) {
            lease.until_ms = now + LEASE_MS;
            task.failed_restarts = 0;
            task.silent_ms = None;
        }
    }
}

/// The host saw `member` at work (a tool call, an answer of its session).
pub fn renew(c: &mut Change<'_>, member: &str, activity: Option<String>) {
    sign_of_life(c, member);
    // The last call of a turn may be heard after its task was taken away.
    let over = |m: &Member| m.state == MemberState::Idle && m.role != Role::Lead;
    if let Some(m) = c.state.member_mut(member).filter(|m| !over(m))
        && activity.is_some()
    {
        m.activity = activity;
        if let Some(task) = m.task {
            c.touch(task);
        }
    }
}

/// Refuses a result of an earlier holder of the task.
pub fn check_lease(state: &State, task: u32, member: &str, generation: u32) -> IdeResult<()> {
    let lease = work::get(state, task)?.lease.as_ref();
    match lease {
        Some(l) if l.member == member && l.generation == generation => Ok(()),
        Some(l) => Err(IdeError::new(
            ide_core::error::ErrorKind::OutOfSync,
            format!("{} holds #{task} now, so this result is not taken.", state.label(&l.member)),
        )),
        None => Err(IdeError::new(ide_core::error::ErrorKind::OutOfSync, format!("Nobody works on #{task} now."))),
    }
}

/// Saves that a step begins, before it does: after a crash this one is done again.
pub fn begin_step(c: &mut Change<'_>, task: u32, text: &str, total: Option<u32>) -> IdeResult<()> {
    let now = c.now_ms;
    let record = work::get_mut(c.state, task)?;
    let number = record.step.as_ref().map_or(0, |s| s.number) + 1;
    record.step = Some(Step { number, total, text: text.into(), started_ms: now, ended_ms: None });
    if let Some(last) = record.steps.last_mut() {
        last.ended_ms.get_or_insert(now);
    }
    // After a restart the step that was cut off is done again.
    match record.steps.iter().position(|s| s.text == text) {
        Some(at) if at + 1 == record.steps.len() => record.steps[at].ended_ms = None,
        _ => record.steps.push(TaskStep {
            text: text.into(),
            started_ms: now,
            ended_ms: None,
            passed: None,
            proof: Vec::new(),
        }),
    }
    let old = record.steps.len().saturating_sub(STEPS_KEPT);
    record.steps.drain(..old);
    if let Some(holder) = record.holder().map(str::to_owned) {
        renew(c, &holder, Some(text.into()));
    }
    c.touch(task);
    Ok(())
}

/// Saves that the running step ended.
pub fn end_step(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let record = work::get_mut(c.state, task)?;
    if let Some(step) = &mut record.step {
        step.ended_ms.get_or_insert(now);
    }
    if let Some(step) = record.steps.last_mut() {
        step.ended_ms.get_or_insert(now);
    }
    if let Some(holder) = record.holder().map(str::to_owned) {
        sign_of_life(c, &holder);
    }
    c.touch(task);
    Ok(())
}

/// The host recorded a run while the holder was at its step. One that failed marks the step.
pub fn proved(c: &mut Change<'_>, task: u32, proof: Vec<Proof>, passed: Option<bool>) -> IdeResult<()> {
    let record = work::get_mut(c.state, task)?;
    let Some(step) = record.steps.last_mut() else { return Ok(()) };
    for p in proof {
        if !step.proof.iter().any(|known| known.digest == p.digest) {
            step.proof.push(p);
        }
    }
    step.passed = match (step.passed, passed) {
        (Some(false), _) | (_, Some(false)) => Some(false),
        (before, now) => now.or(before),
    };
    c.touch(task);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The flow

/// Why no new task may start that takes every step.
pub fn starts_held(state: &State) -> Option<(HoldReason, String)> {
    held_with(state, WorkSteps::default())
}

/// Why this task may not start now. One without checks needs no Lead, and one that nobody tests no room in
/// Testing.
pub(crate) fn starts_held_for(state: &State, task: &TaskRecord) -> Option<(HoldReason, String)> {
    held_with(state, task.work_steps)
}

fn held_with(state: &State, steps: WorkSteps) -> Option<(HoldReason, String)> {
    if state.paused {
        return Some((HoldReason::Paused, "The factory is paused.".into()));
    }
    if policy::starts_wait(state) {
        return Some((HoldReason::Decision, "Waits until you answer one decision.".into()));
    }
    if steps.checks && state.members.iter().any(|m| m.role == Role::Lead && m.state == MemberState::NotAnswering) {
        return Some((HoldReason::Blocked, "Ready. Starts when the Lead is back.".into()));
    }
    if team::role_waits(state, Role::Builder) {
        return Some((HoldReason::Blocked, "Ready. Starts when the Builder has a model of your account.".into()));
    }
    if steps.checks && talk::unheard(state) {
        return Some((HoldReason::Blocked, "Ready. Starts when the Lead has read what you wrote.".into()));
    }
    let waiting = state.tasks.values().filter(|t| work::wants_tester(t)).count();
    if steps.test && waiting >= state.limits.testers.max(1) as usize {
        return Some((HoldReason::Capacity, "Waits until Testing has room for what is already built.".into()));
    }
    limits::held(state)
}

/// Lets the board flow after a change. Running it again changes nothing.
pub fn settle(c: &mut Change<'_>) {
    if c.state.external == ExternalMode::Inspect {
        return;
    }
    team::take_over_defaults(c.state);
    team::sync(c);
    if c.state.paused && c.state.book.limit_pause && limits::stop(c.state).is_none() {
        let _ = go_on(c);
    }
    talk::route_waiting(c);
    on_word::merged_outside(c);
    brief::settle(c);
    parts::settle(c);
    moved::settle(c);
    repositories::settle(c);
    network::settle(c);
    quick::settle(c);
    if !c.state.paused {
        work::seat_testers(c);
        work::continue_returned(c);
        work::refill(c);
        goal::feed(c);
    }
    let held = brief::holds(c);
    work::show_holds(c);
    brief::show_holds(c, held);
    team::end_holds(c);
    talk::work_taken(c);
    team::release_idle(c);
    team::states(c);
    work::show_numbers(c);
    comments::settle(c);
    let undo = &mut c.state.book.undo;
    // Many of these may come at once, and each lasts as long as what it linked.
    let linked = |u: &Undo| matches!(u, Undo::Work { .. });
    // What is in effect in Health can be removed for as long as it is.
    let rules: BTreeSet<&String> = c.state.book.health.rules.iter().map(|r| &r.id).collect();
    while undo.values().filter(|u| !linked(u)).count() > UNDO_STEPS {
        // The oldest records lose their button, not their entry.
        let loses = |ch: &&LeadChange| undo.get(&ch.id).is_some_and(|u| !linked(u)) && !rules.contains(&ch.id);
        let Some(oldest) = c.state.changes.iter().find(loses).map(|ch| ch.id.clone()) else {
            break;
        };
        undo.remove(&oldest);
        if let Some(change) = c.state.changes.iter_mut().find(|ch| ch.id == oldest) {
            change.undoable = false;
        }
    }
    heal::watch(c);
    talk::catch_up(c);
    crate::briefing::keep(c.state, c.now_ms);
    crate::standup::keep(c.state, c.now_ms);
}

// ---------------------------------------------------------------------------------------------
// What the host found out

/// Takes in how an effect ended. `gave_up`: it failed for the last time.
pub fn outcome(c: &mut Change<'_>, effect: &Effect, outcome: EffectOutcome, gave_up: bool) -> IdeResult<()> {
    use EffectKind as K;
    use EffectOutcome as O;
    if let Some(task) = effect.task {
        c.touch(task);
    }
    // Nobody can help it but the person, who was told once for the whole team.
    let waits = match &effect.kind {
        K::StartWork { member } | K::Wake { member, .. } => team::waits_for_model(c.state, member).is_some(),
        _ => false,
    };
    if let Some(task) = effect.task.filter(|_| !waits || !matches!(outcome, O::Failed { .. })) {
        let tried = matches!(effect.kind, K::StartWork { .. } | K::Integrate { .. });
        if let O::Failed { reason } = &outcome
            && tried
        {
            let (kind, member) = match &effect.kind {
                K::StartWork { member } => (IncidentKind::NotStarted, Some(member.as_str())),
                _ => (IncidentKind::NotMerged, None),
            };
            health::note(c.state, c.now_ms, kind, task, member, reason);
        }
        match &outcome {
            O::Failed { .. } | O::Unclear { .. } if !concerns(c.state, effect) => {}
            O::Failed { reason } if tried && !gave_up && effect.attempts >= MAX_TRIES => {
                let what = if matches!(effect.kind, K::Integrate { .. }) { "Merging" } else { "Starting" };
                work::keeps_failing(c, task, what, reason);
            }
            O::Failed { .. } => {}
            _ if tried => {
                c.state.book.trouble.remove(&task);
            }
            _ => {}
        }
    }
    // What the task has left behind stops nobody who goes on with it.
    let gave_up = gave_up && concerns(c.state, effect);
    match (&effect.kind, outcome) {
        (K::StartWork { member }, O::Started { session, worktree, branch, .. }) => {
            let had = has_workspace(c.state, effect.task);
            work::started(c, effect.task, member, Some(session), worktree, branch);
            if !had
                && has_workspace(c.state, effect.task)
                && let Some(t) = effect.task.and_then(|id| c.state.tasks.get_mut(&id))
            {
                t.workspace_ms.get_or_insert(c.now_ms);
            }
        }
        (K::StartWork { member }, O::Done) => work::started(c, effect.task, member, None, None, None),
        (K::StartWork { .. }, O::Failed { .. }) if waits => team::note_waiting(c),
        (K::StartWork { member }, O::Failed { reason }) => {
            if gave_up && let Some(task) = effect.task {
                tracing::warn!(member, reason, "a member could not be started");
                let often = tried(effect, |n| format!(", {n} times in a row"));
                work::hold_and_ask(c, task, &format!("The work could not be started{often}: {reason}"));
            }
        }
        (K::Wake { member, deliveries }, O::Done | O::Started { .. }) => {
            let now = c.now_ms;
            c.state.book.running.insert(member.clone());
            for id in deliveries {
                c.state.book.woken.insert(id.clone(), now);
            }
        }
        (K::Wake { member, deliveries }, O::Failed { reason }) => {
            for id in deliveries {
                if let Some((m, d)) = talk::find(c.state, id) {
                    c.state.messages[m].deliveries[d].attempts += 1;
                }
            }
            if gave_up {
                not_answering(c, member, &reason);
            }
        }
        (K::Release { member }, O::Done) => {
            c.state.book.running.remove(member);
            if let Some(m) = c.state.member_mut(member) {
                m.activity = None;
            }
        }
        (K::Integrate { candidate }, O::Integrated { landing }) => {
            work::landed(c, required(effect)?, candidate, landing)?;
        }
        (K::Integrate { candidate }, O::Rejected { reason, proof, conflict, files, fault, failed }) => {
            let conflict = conflict.then_some(files);
            let failure = quick::Failure { fault, failed };
            work::rejected(c, required(effect)?, candidate, &reason, proof, conflict, failure)?;
        }
        (K::PrepareTry { version }, O::Prepared { folder }) => goal::prepared(c, Some(*version), Some(folder)),
        (K::PrepareTry { version }, O::Done) => goal::prepared(c, Some(*version), None),
        (K::PrepareTry { version }, O::Failed { .. }) => {
            if gave_up {
                goal::prepared(c, Some(*version), None);
            }
        }
        (K::Integrate { .. }, O::Failed { reason }) => {
            if gave_up {
                let often = tried(effect, |n| format!(" {n} times"));
                work::hold_and_ask(c, required(effect)?, &format!("Merging it failed{often}: {reason}"));
            }
        }
        (K::DescribePullRequest { candidate }, O::Described { diff }) => {
            decide::described(c, required(effect)?, candidate, diff);
        }
        (K::OpenPullRequest { .. }, O::PullRequestOpened { pull_request, note }) => {
            review::opened(c, required(effect)?, pull_request, note)?;
        }
        (K::PushUpdate { candidate }, O::Pushed { commit }) => {
            review::pushed(c, required(effect)?, candidate, commit)?;
        }
        (K::FindTicket { keys }, O::TicketFound { ticket }) => {
            review::found_ticket(c, required(effect)?, keys, ticket)?
        }
        (K::FindTicket { keys }, O::NoTicket { reason, unreachable }) => {
            review::no_ticket(c, required(effect)?, keys, &reason, unreachable);
        }
        (K::FindTicket { keys }, O::Failed { reason }) => {
            if gave_up {
                review::no_ticket(c, required(effect)?, keys, &reason, true);
            }
        }
        (K::SwitchBranch { .. }, O::Done) => work::switched_back(c, required(effect)?)?,
        (K::SwitchBranch { .. }, O::Failed { reason }) => {
            if gave_up {
                work::not_switched_back(c, required(effect)?, &reason)?;
            }
        }
        // The runner records by itself what it found; until then the task waits for a turn to end.
        (K::StartOver { .. }, O::Failed { reason }) => {
            if gave_up {
                branch::not_started_over(c, required(effect)?, &reason)?;
            }
        }
        (K::PrepareRepository { repository }, O::RepositoryReady { root, cloned, tried, .. }) => {
            repositories::ready(c, repository, root, cloned, tried)?;
        }
        (K::PrepareRepository { repository }, O::Failed { reason }) => {
            if gave_up {
                repositories::failed(c, repository, &reason)?;
            }
        }
        // Approved again, it looks for what is there first.
        (K::PrepareRepository { repository }, O::Unclear { reason }) => {
            repositories::failed(c, repository, &reason)?;
        }
        (K::ReadRepository { repository }, O::RepositoryRead { reading, links, neighbours, no_access }) => {
            network::found(c, repository, network::Found { reading: *reading, links, neighbours, no_access })?;
        }
        (K::ReadRepository { repository }, O::Failed { reason }) => {
            if gave_up {
                network::failed(c, repository, &reason);
            }
        }
        // Nothing outside changes by a reading: it can be done again at any time.
        (K::ReadRepository { repository }, O::Unclear { reason }) => network::failed(c, repository, &reason),
        // Nobody wanted it any more.
        (K::ReadRepository { repository }, _) => network::let_go(c, repository),
        (K::WriteBrief, O::Failed { reason }) => {
            if gave_up {
                brief::failed(c, required(effect)?, &reason);
            }
        }
        // The brief came before this, or there is none.
        (K::WriteBrief, _) => brief::ended(c, required(effect)?),
        (K::MakeSubTask, O::SubTaskMade { ticket }) => {
            let id = required(effect)?;
            let key = ticket.key.clone();
            parts::sub_task_made(c, id, ticket)?;
            brief::sub_task_made(c, id, &key);
        }
        (K::MakeSubTask, O::SubTaskRefused { reason } | O::Unclear { reason }) => {
            parts::sub_task_refused(c, required(effect)?, &reason)?;
        }
        // Nobody wants it any more, and there is none.
        (K::MakeSubTask, O::Done) => {
            c.state.book.sub_task_tries.remove(&required(effect)?);
        }
        (K::MakeSubTask, O::Failed { reason }) => {
            if gave_up {
                parts::sub_task_refused(c, required(effect)?, &reason)?;
            }
        }
        (K::DropSubTask { key }, O::Done) => brief::dropped(c, required(effect)?, key),
        (K::DropSubTask { .. }, O::SubTaskRefused { reason }) => brief::not_dropped(c, required(effect)?, &reason),
        (K::DropSubTask { key }, end @ (O::Failed { .. } | O::Unclear { .. })) => {
            if gave_up || matches!(end, O::Unclear { .. }) {
                let why = format!("Jira did not let {key} be deleted. Close it there.");
                brief::not_dropped(c, required(effect)?, &why);
            }
        }
        (K::OpenPullRequest { .. } | K::PushUpdate { .. }, O::Failed { reason }) => {
            // Set aside meanwhile, it was stopped on purpose.
            if gave_up && !work::get(c.state, required(effect)?)?.is_aside() {
                let what = match effect.kind {
                    K::OpenPullRequest { .. } => "Opening the pull request",
                    _ => "Pushing to the pull request",
                };
                let often = tried(effect, |n| format!(" {n} times"));
                work::hold_and_ask(c, required(effect)?, &format!("{what} failed{often}: {reason}"));
            }
        }
        (K::PrepareReview { ask }, O::ReviewPrepared { reading, checkout }) => {
            reviewing::prepared(c, required(effect)?, *reading, checkout, *ask)?;
        }
        (K::SendReview, O::ReviewSent { reading }) => reviewing::sent(c, required(effect)?, *reading)?,
        (K::DropReview, O::Workspace { workspace }) => {
            work::get_mut(c.state, required(effect)?)?.workspace = workspace;
        }
        (K::PrepareReview { .. } | K::SendReview, O::Failed { reason }) => {
            if gave_up {
                reviewing::failed(c, required(effect)?, &reason)?;
            }
        }
        (K::RestoreVersion { version }, O::Restored { commit }) => work::restored(c, *version, commit)?,
        (K::RestoreVersion { version }, O::Failed { reason }) => {
            if gave_up {
                decide::tell_person(
                    c,
                    "Going back failed",
                    &format!("Version {version} could not be restored: {reason}"),
                );
            }
        }
        (K::RecreateWorkspace, O::Workspace { workspace }) => {
            work::get_mut(c.state, required(effect)?)?.workspace = workspace;
        }
        (K::RecreateWorkspace, O::Failed { reason }) => {
            if gave_up {
                let record = work::get_mut(c.state, required(effect)?)?;
                record.workspace.state = WorkspaceState::Unavailable;
                record.workspace.note = Some(reason);
            }
        }
        (K::Recommit { move_id }, O::Failed { reason }) => {
            if gave_up {
                commits::refused(c, required(effect)?, move_id, &reason)?;
            }
        }
        (K::DropWork, O::WorkDropped { tip, saved }) => quick::dropped(c, required(effect)?, tip, saved)?,
        (K::DropWork, O::Failed { reason }) => {
            if gave_up {
                quick::not_dropped(c, required(effect)?, &reason);
            }
        }
        (K::DropWork, O::Unclear { reason }) => quick::not_dropped(c, required(effect)?, &reason),
        (K::BringWorkBack, O::Workspace { workspace }) => quick::is_back(c, required(effect)?, workspace)?,
        (K::BringWorkBack, O::Failed { reason }) => {
            if gave_up {
                quick::not_back(c, required(effect)?, &reason);
            }
        }
        (K::BringWorkBack, O::Unclear { reason }) => quick::not_back(c, required(effect)?, &reason),
        (K::CleanUp { task, .. }, O::Cleaned { receipt }) => limits::cleaned(c, *task, receipt),
        (kind, O::Unclear { reason }) => {
            let what = match kind {
                K::Integrate { candidate } => format!("merging candidate {candidate}"),
                K::RestoreVersion { version } => format!("going back to Version {version}"),
                K::OpenPullRequest { .. } => "opening the pull request".into(),
                K::PushUpdate { .. } => "adding to the pull request".into(),
                K::StartWork { .. } => "the last step".into(),
                K::Recommit { .. } => "changing the commits".into(),
                K::SwitchBranch { branch } => format!("switching its folder back to `{branch}`"),
                _ => "a step".into(),
            };
            let text =
                format!("It is not clear whether {what} happened: {reason}. Nothing is repeated until you say so.");
            match effect.task {
                Some(task) if !concerns(c.state, effect) => {
                    let text = format!("It is not clear whether {what} happened: {reason}. #{task} went on meanwhile.");
                    talk::tell_lead(c, Some(task), &text);
                }
                Some(task) => work::hold_and_ask(c, task, &text),
                None => decide::tell_person(c, "Please check", &text),
            }
        }
        // Pausing, notifying, reading sources and the like need nothing recorded here.
        _ => {}
    }
    Ok(())
}

/// An older record has the workspace of a task but not when it was made: that stays unknown.
fn has_workspace(state: &State, task: Option<u32>) -> bool {
    task.and_then(|id| state.tasks.get(&id)).is_some_and(|t| t.workspace.path.is_some())
}

/// Whether the task is still where this step of it was meant for.
fn concerns(state: &crate::state::State, effect: &Effect) -> bool {
    let Some(t) = effect.task.and_then(|t| state.tasks.get(&t)) else { return true };
    match &effect.kind {
        EffectKind::StartWork { member } => t.holder() == Some(member) && !t.is_aside(),
        EffectKind::Integrate { candidate }
        | EffectKind::OpenPullRequest { candidate }
        | EffectKind::PushUpdate { candidate } => {
            t.candidate().is_some_and(|k| k.letter == *candidate && k.state == CandidateState::Passed)
        }
        _ => true,
    }
}

fn required(effect: &Effect) -> IdeResult<u32> {
    effect.task.ok_or_else(|| IdeError::internal("the effect names no task"))
}

/// How often it was tried, for a sentence. Nothing after one try: what is refused for good is not
/// tried again.
fn tried(effect: &Effect, words: impl Fn(u32) -> String) -> String {
    if effect.attempts > 1 { words(effect.attempts) } else { String::new() }
}

/// A member could not be woken. Its requests are marked, and whoever can help is told.
fn not_answering(c: &mut Change<'_>, name: &str, why: &str) {
    let now = c.now_ms;
    let Some(m) = c.state.member_mut(name) else { return };
    if matches!(m.state, MemberState::NotAnswering | MemberState::Gone) {
        return;
    }
    m.state = MemberState::NotAnswering;
    m.since_ms = Some(now);
    m.activity = None;
    let (label, role) = (m.label.clone(), m.role);
    if role == Role::Lead {
        // Its requests stay queued in their order; nobody decides in its place.
        if team::waits_for_model(c.state, name).is_some() {
            return;
        }
        c.effect(
            None,
            EffectKind::Notify {
                title: "The Lead is not answering".into(),
                text: format!("{why}. Work that needs no decision goes on; nothing new starts."),
                decision: None,
                in_window: true,
            },
        );
        return;
    }
    let mut tasks = BTreeSet::new();
    let mut again: Vec<(String, String)> = Vec::new();
    for message in &mut c.state.messages {
        for d in &mut message.deliveries {
            if d.member.as_deref() == Some(name) && d.state == DeliveryState::Queued {
                d.state = DeliveryState::NotDelivered;
                d.at_ms = now;
                d.reason = Some(format!("{label} did not start"));
                tasks.extend(message.task);
                again.push((message.id.clone(), d.to.clone()));
            }
        }
    }
    c.tasks.extend(&tasks);
    // A request to a role goes to the next one of it.
    for (message, to) in again {
        if let Some(talk::Target::Role(_)) = talk::resolve(c.state, &to) {
            talk::deliver(c, &message, &to, None, DeliveryState::Queued, None);
        }
    }
    talk::tell_lead(
        c,
        tasks.into_iter().next(),
        &format!("{label} is not answering: {why}. Its requests wait for you."),
    );
}

/// What time brings: lost leases, requests nobody picked up, idle sessions, reached limits.
pub fn tick(c: &mut Change<'_>) {
    let now = c.now_ms;
    c.state.alive_ms = c.state.alive_ms.max(now);
    if c.state.external == ExternalMode::Inspect {
        return;
    }
    if !c.state.paused
        && let Some((_, why)) = limits::stop(c.state)
    {
        let _ = pause(c, Some(why), true);
    }
    if c.state.paused {
        // The Lead still answers the person.
        overdue(c);
        return;
    }
    let lost: Vec<(u32, String)> = c
        .state
        .tasks
        .values()
        .filter_map(|t| Some((t, t.lease.as_ref()?)))
        .filter(|(t, l)| l.until_ms <= now && !work::is_held(t))
        // Only the one being worked on can fall silent; the member's others wait for it.
        .filter(|(t, l)| c.state.member(&l.member).is_some_and(|m| m.task == Some(t.card.id)))
        .filter(|(_, l)| !team::held(c.state, &l.member) && team::waits_for_model(c.state, &l.member).is_none())
        .map(|(t, l)| (t.card.id, l.member.clone()))
        .collect();
    for (task, member) in lost {
        if !c.pending(Some(task), |k| matches!(k, EffectKind::StartWork { .. })) {
            if let Some(t) = c.state.tasks.get_mut(&task) {
                t.silent_ms = t.silent_ms.or(t.lease.as_ref().map(|l| l.until_ms - LEASE_MS));
            }
            work::start_again(c, task, &member, Some(IncidentKind::Silent));
        }
    }
    overdue(c);
    work::forgotten(c);
    goal::still(c);
    review::look_up_tickets(c);
    team::free_silent(c);
    team::let_go(c, IDLE_MS);
}

/// A member's session is gone while requests it had read are still open: they wait for it again.
/// Those of its task come along when that starts again.
pub fn lost_session(c: &mut Change<'_>, member: &str) {
    let now = c.now_ms;
    let working = c.state.member(member).and_then(|m| m.task);
    let mut again = Vec::new();
    for m in c.state.messages.iter_mut().filter(|m| working.is_none() || m.task != working) {
        for d in &mut m.deliveries {
            if d.member.as_deref() == Some(member) && d.state == DeliveryState::PickedUp {
                d.state = DeliveryState::Queued;
                d.at_ms = now;
                again.push(d.id.clone());
                c.tasks.extend(m.task);
            }
        }
    }
    for id in again {
        talk::wake(c, member, &id);
    }
}

/// A member ended its turn in order: what the factory only told it has been read. An unread mark
/// would bring all of it back at every start.
pub fn has_read(c: &mut Change<'_>, member: &str) {
    let now = c.now_ms;
    let theirs = |m: &&mut Message| m.author == "Factory" && m.kind == MessageKind::Notice;
    for m in c.state.messages.iter_mut().filter(theirs) {
        for d in &mut m.deliveries {
            if d.member.as_deref() == Some(member) && d.state == DeliveryState::PickedUp {
                d.state = DeliveryState::ForInformation;
                d.at_ms = now;
                c.tasks.extend(m.task);
            }
        }
    }
}

/// A member's agent keeps failing and is tried again: whoever waits for it can see why.
pub fn unreachable(c: &mut Change<'_>, member: &str, why: &str) {
    not_answering(c, member, why);
}

fn overdue(c: &mut Change<'_>) {
    let now = c.now_ms;
    let mut late: Vec<(usize, usize, String, String)> = Vec::new();
    let lead = talk::lead_name(c.state);
    for (m, message) in c.state.messages.iter().enumerate() {
        if c.state.paused && !talk::from_person(c.state, message) {
            continue;
        }
        for (d, delivery) in message.deliveries.iter().enumerate() {
            let (DeliveryState::Queued, Some(member)) = (delivery.state, &delivery.member) else { continue };
            if c.state.paused && lead.as_ref() != Some(member) || c.state.book.behind.contains(&delivery.id) {
                continue;
            }
            let since = c.state.book.woken.get(&delivery.id).copied().unwrap_or(delivery.at_ms).max(delivery.at_ms);
            // A busy member finishes its step first; that is no silence.
            let busy = c.state.member(member).is_some_and(|m| m.task.is_some() && m.task != message.task);
            if now - since >= PICKUP_MS && !busy && !team::held(c.state, member) {
                late.push((m, d, member.clone(), delivery.id.clone()));
            }
        }
    }
    for (m, d, member, id) in late {
        if c.pending(c.state.messages[m].task, |k| matches!(k, EffectKind::Wake { member: w, .. } if *w == member)) {
            continue;
        }
        let gone = c.state.member(&member).is_none_or(|m| m.state == MemberState::Gone);
        let silent = c.state.member(&member).is_some_and(|m| m.state == MemberState::NotAnswering);
        let delivery = &mut c.state.messages[m].deliveries[d];
        delivery.attempts += 1;
        let tries = delivery.attempts;
        if gone {
            delivery.member = None;
        } else if tries >= MAX_TRIES && !silent {
            not_answering(c, &member, "it was asked three times and did not pick up");
        } else {
            talk::wake(c, &member, &id);
        }
    }
    let queued: BTreeSet<&String> = c
        .state
        .messages
        .iter()
        .flat_map(|m| &m.deliveries)
        .filter(|d| d.state == DeliveryState::Queued)
        .map(|d| &d.id)
        .collect();
    c.state.book.woken.retain(|id, _| queued.contains(id));
    let open = |m: &&Message| m.deliveries.iter().any(|d| talk::is_open(d.state));
    let open: BTreeSet<&String> = c.state.messages.iter().filter(open).map(|m| &m.id).collect();
    c.state.book.wished.retain(|id| open.contains(id));
}

/// Runs once when the writer opens the factory: nobody's session survived, so everyone who was
/// at work goes on from the last saved step. `closed`: the factory had been closed on purpose.
pub fn resume(c: &mut Change<'_>, closed: bool) {
    let now = c.now_ms;
    let down = c.state.alive_ms;
    c.state.alive_ms = down.max(now);
    c.state.book.running.clear();
    // The page the person had is gone with the host.
    c.state.book.held.clear();
    // Nobody could be heard while it was down.
    c.state.book.heard = c.state.members.iter().map(|m| (m.name.clone(), now)).collect();
    if c.state.external == ExternalMode::Inspect {
        return;
    }
    repositories::resume(c);
    branch::resume(c);
    network::resume(c);
    comments::cut_off(c);
    review::ask_no_more(c);
    talk::work_taken(c);
    let holding: Vec<(u32, String)> = c
        .state
        .tasks
        .values()
        .filter(|t| !work::is_held(t))
        .filter_map(|t| Some((t.card.id, t.holder()?.to_owned())))
        .filter(|(id, m)| c.state.member(m).is_some_and(|m| m.task == Some(*id)))
        // Whoever waits for a model goes on when there is one.
        .filter(|(_, m)| team::waits_for_model(c.state, m).is_none())
        .collect();
    let mut report = ResumeReport {
        down_ms: down,
        up_ms: now,
        reason: if closed { "It was closed" } else { "It stopped without warning" }.into(),
        tasks: Vec::new(),
        kept: Vec::new(),
        redone: Vec::new(),
        held: Vec::new(),
    };
    for (task, member) in holding {
        let record = &c.state.tasks[&task];
        let (saved, cut_off, resumed_at, redone) = match &record.step {
            None => ("Nothing yet".to_owned(), "The start".to_owned(), "The start".to_owned(), None),
            Some(s) if s.ended_ms.is_some() => {
                (step_words(s), "Between two steps".to_owned(), format!("After {}", step_words(s).to_lowercase()), None)
            }
            Some(s) => {
                let before = if s.number > 1 { format!("Step {}", s.number - 1) } else { "Nothing yet".into() };
                (
                    before,
                    step_words(s),
                    format!("Step {}, from its start", s.number),
                    Some(format!("#{task}: {}", s.text)),
                )
            }
        };
        let line =
            ResumeLine { task, title: record.card.title.clone(), member: member.clone(), saved, cut_off, resumed_at };
        if c.state.paused {
            // It goes on with the rest when the person resumes.
            report.tasks.push(line);
            continue;
        }
        if !c.pending(Some(task), |k| matches!(k, EffectKind::StartWork { .. })) {
            // One that was closed on purpose goes on as well, and nothing went wrong.
            work::start_again(c, task, &member, (!closed).then_some(IncidentKind::Crashed));
        }
        if work::is_held(&c.state.tasks[&task]) {
            report.held.push(task);
        } else {
            report.redone.extend(redone);
            report.tasks.push(line);
        }
    }
    // A woken member may have died before it picked up.
    let waiting: Vec<(String, String)> = c
        .state
        .messages
        .iter()
        .flat_map(|m| &m.deliveries)
        .filter(|d| matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp))
        .filter_map(|d| Some((d.member.clone()?, d.id.clone())))
        // Work on a task brings its own requests along.
        .filter(|(m, _)| c.state.member(m).is_some_and(|m| m.task.is_none()))
        .collect();
    for (member, delivery) in waiting {
        let woken = c
            .open
            .iter()
            .any(|e| matches!(&e.kind, EffectKind::Wake { deliveries, .. } if deliveries.contains(&delivery)));
        if !woken {
            talk::wake(c, &member, &delivery);
        }
    }
    if report.tasks.is_empty() && report.held.is_empty() {
        return;
    }
    report.kept = vec![
        "Every message, decision and access that was given".into(),
        "The files in every workspace".into(),
        "Results of checks that had finished".into(),
    ];
    if !closed {
        let n = report.tasks.len();
        let going = match (c.state.paused, n) {
            (true, 1) => "waits until you resume",
            (true, _) => "wait until you resume",
            (false, 1) => "goes on from its last saved step",
            (false, _) => "go on from their last saved step",
        };
        let mut text = format!("The factory was down and is back. {} {going}.", view::count(n, "task", "tasks"));
        if !report.held.is_empty() {
            let held: Vec<String> = report.held.iter().map(|t| format!("#{t}")).collect();
            text.push_str(&format!(" Held after three restarts: {}.", held.join(", ")));
        }
        talk::say(c, None, MessageKind::Notice, "Factory", &text);
    }
    c.state.resumed = Some(report);
}

fn step_words(step: &Step) -> String {
    let of = step.total.map(|t| format!(" of {t}")).unwrap_or_default();
    format!("Step {}{of}: {}", step.number, step.text)
}
