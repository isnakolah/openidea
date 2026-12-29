//! What the person handed to the team, and how they take it back while nobody has begun.
//!
//! The card is kept as it was before. Only what others said or did meanwhile (comments, moves of the
//! ticket, links) stays when it goes back.

use super::{brief, mirror, quick, repositories, start, talk, work};
use crate::change::Change;
use crate::model::*;
use crate::state::TaskRecord;
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};

/// A card as it was before the person handed it to the team.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandedOver {
    pub at_ms: f64,
    /// Without what is taken from the present record when it goes back ([`carry`]).
    pub before: Box<TaskRecord>,
}

/// The person gives a ticket or other work of their own to the team, in `repository` when they name one.
pub(super) fn hand_over(c: &mut Change<'_>, id: u32, repository: Option<&str>) -> IdeResult<()> {
    let mut before = Box::new(work::get(c.state, id)?.clone());
    if let Some(repository) = repository.filter(|_| before.is_mirror()) {
        repositories::choose(c, id, repository)?;
    }
    if before.card.own.is_some() {
        if before.card.state == TaskState::Done {
            return Err(IdeError::invalid(format!("#{id} is done already.")));
        }
        start::hand_over_own(c, id)?;
    } else {
        mirror::hand_to_team(c, id)?;
    }
    let mut task = work::get(c.state, id)?.clone();
    quick::follow(c.state, &mut task);
    if let Some(quick) = &mut task.quick {
        quick.by_person = true;
    }
    if !task.work_steps.checks {
        c.next = Some(format!("#{id} starts when its turn comes and there is room."));
    }
    c.state.tasks.insert(id, task);
    before.comments.clear();
    before.links.clear();
    before.ticket_moves.clear();
    before.uses.clear();
    // What the team has begun never goes back, so nobody needs those cards any more.
    let tasks = &c.state.tasks;
    c.state.book.handed.retain(|id, of| tasks.get(id).is_some_and(|t| !has_begun(t, &of.before)));
    c.state.book.handed.insert(id, HandedOver { at_ms: c.now_ms, before });
    if repository.is_none() {
        brief::begin(c, id);
    }
    start::ask_for_checks(c, id);
    Ok(())
}

/// Somebody has it, or something was made for it.
fn has_begun(task: &TaskRecord, before: &TaskRecord) -> bool {
    task.card.state != TaskState::Planned
        || task.lease.is_some()
        || task.step.is_some()
        || !task.candidates.is_empty()
        || task.started_ms != before.started_ms
        || task.workspace != before.workspace
        || task.workspace_ms != before.workspace_ms
}

/// Something about it was sent to Jira or its pull request since `at`, or is on its way there.
fn went_outside(task: &TaskRecord, before: &TaskRecord, at: f64) -> bool {
    let posted = |k: &TaskComment| {
        k.own && !k.text.is_empty() && k.at_ms.is_some_and(|ms| ms >= at)
            || k.replies.iter().any(|r| r.own && r.at_ms.is_some_and(|ms| ms >= at))
            || k.draft.as_ref().is_some_and(|d| d.posting_ms.is_some())
    };
    task.card.pull_request != before.card.pull_request
        || task.ticket_moves.iter().any(|m| m.by == TicketMover::Lead && m.at_ms >= at)
        || task.comments.iter().any(posted)
}

/// What happened to the card meanwhile that has nothing to do with whose it is.
fn carry(now: TaskRecord, before: TaskRecord) -> TaskRecord {
    let mut back = before;
    back.card.revision = now.card.revision + 1;
    back.card.update = now.card.update;
    back.comments = now.comments;
    back.links = now.links;
    back.ticket_moves = now.ticket_moves;
    back.uses = now.uses;
    back
}

/// The person takes back what they handed over. The card is theirs again, as it was.
pub(super) fn take_from_team(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let task = work::get(c.state, id)?;
    let handed = c.state.book.handed.get(&id).cloned();
    let HandedOver { at_ms, before } =
        handed.ok_or_else(|| IdeError::invalid(format!("Nothing shows how #{id} was before the team had it.")))?;
    // Whether the team may work in its repository is asked for all of them, and nothing is made by it, nor
    // by its brief.
    let of_it = |d: &&Decision| d.task == Some(id) && !matches!(d.kind, DecisionKind::FirstWork | DecisionKind::Brief);
    let asked = c.state.decisions.iter().filter(of_it).any(|d| d.asked_ms >= at_ms);
    if asked || has_begun(task, &before) || went_outside(task, &before, at_ms) {
        return Err(IdeError::unavailable(format!("The team has begun #{id}. Use Set Aside to stop it.")));
    }
    let back = carry(task.clone(), *before);
    c.state.tasks.insert(id, back);
    c.state.book.handed.remove(&id);
    c.state.book.unplaced.remove(&id);
    // Nobody looks for its ticket now, and what the Lead changed on it is gone with it.
    c.drop_pending(Some(id), |_| true);
    for change in c.state.changes.iter_mut().filter(|k| k.task == Some(id) && k.at_ms >= at_ms) {
        // Work linked to the ticket belongs to the ticket, whoever has it.
        if matches!(c.state.book.undo.get(&change.id), Some(super::Undo::Work { .. })) {
            continue;
        }
        c.state.book.undo.remove(&change.id);
        c.state.book.unexplained.remove(&change.id);
        change.undoable = false;
    }
    let message = talk::say(c, Some(id), MessageKind::Notice, "Factory", "Taken back from the team");
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    c.task = Some(id);
    c.touch(id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::mirror::MirroredTicket;
    use crate::engine::tests::{lead, member, project};
    use crate::engine::{Book, apply, settle};
    use crate::policy;
    use crate::state::{Actor, State};

    struct Board {
        state: State,
        now: f64,
    }

    impl Board {
        /// #1 is a Jira ticket of the person's.
        fn with_a_ticket() -> Self {
            let mut b = Self { state: project(1, 1), now: 1e12 };
            b.read("To Do");
            b
        }

        /// #1 is a branch of the person's.
        fn with_a_branch(checks: Vec<TaskCheck>) -> Self {
            let mut state = project(1, 1);
            let mut task = TaskRecord::new(1, "Card deposits", 0.0);
            task.card.state = TaskState::Building;
            task.checks = checks;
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
            state.next_task = 2;
            let mut b = Self { state, now: 1e12 };
            b.change(&Actor::Host, |_| Ok(())).unwrap();
            b
        }

        fn change(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) -> IdeResult<()> {
            self.now += 1000.0;
            let mut after = self.state.clone();
            let mut c = Change::new(&mut after, actor, self.now);
            f(&mut c)?;
            settle(&mut c);
            self.state = after;
            Ok(())
        }

        fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<()> {
            policy::check(&self.state, actor, &action)?;
            self.change(actor, |c| apply(c, action))
        }

        fn hand(&mut self) {
            self.act(&Actor::Person, FactoryAction::HandToTeam { task: 1, repository: None }).unwrap();
            assert!(!self.state.tasks[&1].is_mirror());
        }

        fn take(&mut self) -> IdeResult<()> {
            self.act(&Actor::Person, FactoryAction::TakeFromTeam { task: 1 })
        }

        fn refused(&mut self) {
            let before = self.state.clone();
            assert_eq!(self.take().unwrap_err().message, "The team has begun #1. Use Set Aside to stop it.");
            assert_eq!(self.state, before);
        }

        fn read(&mut self, status: &str) {
            let ticket = MirroredTicket {
                title: "Refund report for shops".into(),
                url: "https://jira.example.org/browse/ORD-820".into(),
                state: TaskState::Planned,
                mirror: Mirror {
                    kind: MirrorKind::Assigned,
                    key: "ORD-820".into(),
                    status: status.into(),
                    category: None,
                    issue_type: Some("Story".into()),
                    assignee: Some("Ida Holm".into()),
                    updated: None,
                    pull_requests: vec![],
                    comments: None,
                    gone: false,
                    parent: None,
                },
                last_comment: None,
            };
            self.change(&Actor::Host, |c| mirror::sync(c, vec![ticket])).unwrap();
        }

        /// The task as it is stored, but for the count of its changes.
        fn stored(&self) -> serde_json::Value {
            let mut task = self.state.tasks[&1].clone();
            task.card.revision = 0;
            serde_json::to_value(task).unwrap()
        }
    }

    fn a_check() -> TaskCheck {
        serde_json::from_value(serde_json::json!({
            "id": "k1", "text": "A deposit is taken", "state": "notRun", "proof": [], "fromComment": false
        }))
        .unwrap()
    }

    #[test]
    fn what_was_handed_over_comes_back_as_it_was() {
        for mut b in [Board::with_a_ticket(), Board::with_a_branch(vec![])] {
            let before = b.stored();
            b.hand();
            // The record is read again meanwhile, and the Lead words the goal.
            b.state = serde_json::from_str(&serde_json::to_string(&b.state).unwrap()).unwrap();
            let revision = b.state.tasks[&1].card.revision;
            let change = TaskChange { goal: Some("Something else".into()), ..TaskChange::default() };
            b.act(&lead(), FactoryAction::EditTask { task: 1, revision, change }).unwrap();
            b.take().unwrap();
            assert_eq!(b.stored(), before);
            assert!(b.state.tasks[&1].card.revision > revision, "a client sees that it changed");
            assert!(b.state.book.handed.is_empty());
            let last = b.state.messages.iter().rfind(|m| m.task == Some(1)).unwrap();
            assert_eq!(last.text, "Taken back from the team");
            let mut of_the_lead = b.state.changes.iter().filter(|k| k.task == Some(1));
            assert!(of_the_lead.all(|k| !k.undoable), "an old Undo does not reach the person's card");
            assert!(b.take().is_err(), "it is theirs already");
            b.hand();
            b.take().unwrap();
            assert_eq!(b.stored(), before);
        }
    }

    #[test]
    fn a_ticket_that_is_back_follows_jira_again() {
        let mut b = Board::with_a_ticket();
        b.hand();
        b.take().unwrap();
        let before = b.stored();
        b.read("To Do");
        assert_eq!((b.stored(), b.state.tasks.len()), (before, 1));
        b.read("Testing");
        assert_eq!(b.state.tasks[&1].card.mirror.as_ref().unwrap().status, "Testing");
    }

    #[test]
    fn once_somebody_has_it_only_set_aside_is_left() {
        let mut b = Board::with_a_branch(vec![a_check()]);
        b.hand();
        assert!(b.state.tasks[&1].lease.is_some(), "its checks were ready, so it went to the Builder at once");
        b.refused();
        b.act(&Actor::Person, FactoryAction::SetAside { task: 1, reason: String::new() }).unwrap();
        assert!(b.state.tasks[&1].is_aside());
    }

    #[test]
    fn what_was_asked_made_or_sent_keeps_it_with_the_team() {
        let made: [fn(&mut State, f64); 4] = [
            |s, _| s.tasks.get_mut(&1).unwrap().workspace.branch = Some("fix/ORD-820".into()),
            |s, now| {
                s.tasks.get_mut(&1).unwrap().ticket_moves.push(TicketMove {
                    from: Some("To Do".into()),
                    to: "In Progress".into(),
                    by: TicketMover::Lead,
                    who: None,
                    at_ms: now,
                });
            },
            |s, now| {
                s.decisions.push(Decision {
                    id: "d1".into(),
                    kind: DecisionKind::Stuck,
                    task: Some(1),
                    question: "Which shops?".into(),
                    recommendation: None,
                    why: None,
                    impact: vec![],
                    options: vec![],
                    proof: vec![],
                    diff: None,
                    blocks: vec![],
                    by: "Lead".into(),
                    asked_ms: now,
                    state: DecisionState::Withdrawn,
                    answer: None,
                    answered_ms: None,
                    revision: 1,
                    repository: None,
                    fault: None,
                });
            },
            |s, now| {
                let sent = serde_json::json!({
                    "id": "jira:20", "source": "jira", "author": "You", "atMs": now, "text": "We take it on.",
                    "replies": [], "own": true, "liked": false, "namesYou": false, "state": "posted",
                    "done": false, "requests": []
                });
                s.tasks.get_mut(&1).unwrap().comments.push(serde_json::from_value(sent).unwrap());
            },
        ];
        for make in made {
            let mut b = Board::with_a_ticket();
            b.hand();
            let now = b.now + 1.0;
            make(&mut b.state, now);
            b.refused();
        }
    }

    #[test]
    fn only_the_person_takes_it_back() {
        let mut b = Board::with_a_ticket();
        b.hand();
        let builder = member(&b.state, "Builder-1");
        for actor in [lead(), builder, Actor::Host] {
            assert!(b.act(&actor, FactoryAction::TakeFromTeam { task: 1 }).is_err());
        }
        b.take().unwrap();
    }

    #[test]
    fn a_hand_over_of_the_version_before_is_not_taken_back_by_halves() {
        let mut b = Board::with_a_ticket();
        b.hand();
        let mut old = serde_json::to_value(&b.state.book).unwrap();
        old.as_object_mut().unwrap().remove("handed").unwrap();
        b.state.book = serde_json::from_value::<Book>(old).unwrap();
        let before = b.state.clone();
        assert_eq!(b.take().unwrap_err().message, "Nothing shows how #1 was before the team had it.");
        assert_eq!(b.state, before);
    }
}
