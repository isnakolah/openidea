//! One factory, several repositories: places, order, versions and the branch of a task.

use super::super::repositories::{Looked, began, lands, looked};
use super::super::work;
use super::*;
use crate::limits::Elsewhere;
use crate::repositories::tests::payments;

const BRANCH: &str = "factory/work";

/// Home, and `payments` with one Builder and one Tester at a time.
fn two_repositories(builders: u32, testers: u32) -> World {
    let mut w = World::new(builders, testers);
    let there = payments(&w.state);
    w.state.repositories.push(there);
    w
}

impl World {
    fn there(&mut self, task: NewTask) -> u32 {
        self.add(NewTask { repository: Some("payments".into()), ..task })
    }

    /// Work elsewhere lands by pull request, so it says first that there is no ticket.
    fn without_ticket(&mut self, id: u32) {
        let why = "Nobody asked for it in Jira".to_owned();
        self.by("Lead", FactoryAction::NoTicket { task: id, why }).unwrap();
    }

    fn said(&self, id: u32) -> Option<(HoldReason, &str)> {
        self.task(id).card.hold.as_ref().map(|h| (h.reason, h.text.as_str()))
    }

    fn host<R>(&mut self, f: impl FnOnce(&mut Change<'_>) -> R) -> R {
        self.change(&Actor::Host, None, |c| Ok(f(c))).unwrap()
    }

    /// Built on its own branch, which the host has recorded.
    fn on_its_branch(&mut self, id: u32) {
        self.start_all();
        self.state.tasks.get_mut(&id).unwrap().workspace.branch = Some(BRANCH.into());
    }

    fn switches(&mut self) -> Option<Effect> {
        self.take(|k| matches!(k, EffectKind::SwitchBranch { .. }))
    }
}

#[test]
fn a_repository_has_its_own_places_within_those_of_the_machine() {
    let mut w = two_repositories(3, 1);
    let (a, b) = (w.there(new_task("Refund")), w.there(new_task("Receipt")));
    w.without_ticket(a);
    w.without_ticket(b);
    assert_eq!((w.is(a), w.is(b)), (TaskState::Building, TaskState::Planned));
    assert_eq!(w.said(b), Some((HoldReason::Capacity, "Waits for a Builder: 1 of 1 in payments are at work.")));

    // The one that has no room is passed over; it does not hold up those behind it.
    let home: Vec<u32> = ["Menu", "Booking", "Photos"].map(|t| w.add(new_task(t))).to_vec();
    assert_eq!(
        home.iter().map(|id| w.is(*id)).collect::<Vec<_>>(),
        [TaskState::Building, TaskState::Building, TaskState::Planned]
    );
    let full = Some((HoldReason::Capacity, "Waits for a Builder: 3 of 3 on this machine are at work."));
    assert_eq!((w.said(home[2]), w.said(b)), (full, full));
}

#[test]
fn with_one_repository_and_one_factory_a_waiting_card_says_nothing_new() {
    let mut w = World::new(1, 1);
    w.add(new_task("Menu"));
    let second = w.add(new_task("Booking"));
    assert_eq!((w.is(second), w.said(second)), (TaskState::Planned, None));
}

#[test]
fn what_other_factories_use_takes_places_too() {
    let mut w = World::new(2, 1);
    w.state.elsewhere = Elsewhere { builders: 1, ..Default::default() };
    let (a, b) = (w.add(new_task("Menu")), w.add(new_task("Booking")));
    assert_eq!((w.is(a), w.is(b)), (TaskState::Building, TaskState::Planned));
    assert_eq!(w.said(b), Some((HoldReason::Capacity, "Waits for a Builder: 2 of 2 on this machine are at work.")));
    w.state.elsewhere = Elsewhere::default();
    w.tick(1000.0);
    assert_eq!((w.is(b), w.said(b)), (TaskState::Building, None));

    // The same for Testers.
    w.start_all();
    w.state.elsewhere = Elsewhere { testers: 1, ..Default::default() };
    w.hand_over(a, &["src/a.ts"], "").unwrap();
    assert_eq!((w.is(a), w.task(a).holder()), (TaskState::Testing, None));
    w.state.elsewhere = Elsewhere::default();
    w.tick(1000.0);
    assert_eq!(w.task(a).holder(), Some("Tester-1"));
}

#[test]
fn the_same_file_in_two_repositories_is_two_files_and_order_goes_across() {
    let at = |title: &str| NewTask { may_touch: vec!["src/orders.ts".into()], ..new_task(title) };
    let mut w = two_repositories(3, 1);
    let a = w.add(at("Menu"));
    let b = w.there(at("Refund"));
    w.without_ticket(b);
    assert_eq!((w.is(a), w.is(b)), (TaskState::Building, TaskState::Building), "they don't wait for each other");
    let same = w.add(at("Booking"));
    assert_eq!(w.said(same).unwrap(), (HoldReason::Dependency, "After #1, which changes the same files."));

    let mut w = two_repositories(3, 1);
    let first = w.add(new_task("Menu"));
    let then = w.there(NewTask { after: vec![first], ..new_task("Refund") });
    w.without_ticket(then);
    assert_eq!(w.said(then).unwrap().0, HoldReason::Dependency);
    w.build(first);
    assert_eq!(w.is(then), TaskState::Building);
}

#[test]
fn nobody_starts_where_the_team_may_not_work() {
    use RepositoryWork as R;
    for (work, reason, text) in [
        (R::Asked, HoldReason::Repository, "Waits for your answer about payments."),
        (R::Preparing, HoldReason::Repository, "payments is being prepared."),
        // A new task asks, also where the work was stopped before.
        (R::Stopped, HoldReason::Repository, "Waits for your answer about payments."),
        (R::ReadOnly, HoldReason::Repository, "Waits for your answer about payments."),
    ] {
        let mut w = two_repositories(2, 1);
        w.state.repositories[0].work = work;
        let id = w.there(new_task("Refund"));
        w.without_ticket(id);
        assert_eq!((w.is(id), w.said(id)), (TaskState::Planned, Some((reason, text))), "{work:?}");
        assert!(w.by("Builder-1", FactoryAction::Take { task: id }).is_err(), "{work:?}: not by name either");
        w.state.repositories[0].work = R::Works;
        w.tick(1000.0);
        assert_eq!(w.is(id), TaskState::Building, "{work:?}");
    }
}

#[test]
fn a_new_task_is_in_a_known_repository_or_in_that_of_its_parent() {
    let mut w = two_repositories(1, 1);
    let parent = w.there(new_task("Refund"));
    let part = w.add(NewTask { parent: Some(parent), ..new_task("Receipt") });
    assert_eq!(w.task(part).repository(), Some("payments"));
    let home = w.add(NewTask { repository: Some(HOME.into()), parent: Some(parent), ..new_task("Menu") });
    assert_eq!(w.task(home).card.repository, None);
    let task = NewTask { repository: Some("notify".into()), ..new_task("Mail") };
    let refused = w.by("Lead", FactoryAction::AddTask { task }).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::NotFound);
    assert_eq!(refused.message, "The factory knows no repository notify");
}

#[test]
fn a_member_shows_the_repository_of_its_task_and_is_preferred_there() {
    let mut w = two_repositories(2, 1);
    let home = w.add(new_task("Menu"));
    let there = w.there(new_task("Refund"));
    w.without_ticket(there);
    assert_eq!((w.task(home).holder(), w.task(there).holder()), (Some("Builder-1"), Some("Builder-2")));
    assert_eq!(w.state.member("Builder-2").unwrap().repository.as_deref(), Some("payments"));
    assert_eq!(w.state.member("Builder-1").unwrap().repository, None);
    for id in [home, there] {
        w.you(FactoryAction::SetAside { task: id, reason: "Later".into() }).unwrap();
    }
    assert_eq!(w.state.member("Builder-2").unwrap().task, None);
    let next = w.there(new_task("Receipt"));
    w.without_ticket(next);
    assert_eq!(w.task(next).holder(), Some("Builder-2"), "it knows its way around there");
}

#[test]
fn versions_have_one_count_and_each_repository_its_current_one() {
    let mut w = two_repositories(2, 1);
    let home = w.add(new_task("Menu"));
    w.build(home);
    let there = w.there(NewTask { after: vec![home], ..new_task("Refund") });
    w.without_ticket(there);
    w.start_all();
    w.hand_over(there, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(there, &[]).unwrap();
    let now = w.now;
    let at = Landing { branch: "develop".into(), ..landing("theirs", now) };
    w.host(|c| work::landed(c, there, "A", at)).unwrap();
    let last = w.add(new_task("Booking"));
    w.build(last);

    let all: Vec<_> = w.state.versions.iter().map(|v| (v.number, v.repository.as_deref(), v.current)).collect();
    assert_eq!(all, [(1, None, false), (2, Some("payments"), true), (3, None, true)]);
    assert!(w.state.versions[0].needed_by.is_empty(), "what is elsewhere does not stand on it");
    assert_eq!(w.state.current_version(None).map(|v| v.number), Some(3));
    assert_eq!(w.state.current_version(Some("payments")).map(|v| v.number), Some(2));

    let restore = |version| FactoryAction::RestoreVersion { version };
    assert!(w.you(restore(2)).unwrap_err().message.contains("revert pull request"), "elsewhere Git's host does it");
    w.you(restore(1)).unwrap();
    let effect = w.take(|k| matches!(k, EffectKind::RestoreVersion { .. })).unwrap();
    w.end(&effect, EffectOutcome::Restored { commit: "back".into() });
    let current: Vec<_> = w.state.versions.iter().filter(|v| v.current).map(|v| v.number).collect();
    assert_eq!(current, [2, 4]);
}

#[test]
fn work_elsewhere_goes_out_by_pull_request_while_home_merges() {
    let mut w = two_repositories(2, 1);
    let (home, there) = (w.add(new_task("Menu")), w.there(new_task("Refund")));
    w.without_ticket(there);
    let (at_home, away) = (w.task(home), w.task(there));
    assert!(
        !review::by_pull_request(&w.state, at_home.repository())
            && review::by_pull_request(&w.state, away.repository())
    );
    let shown = view::snapshot(&w.state, crate::kinds::built_in().remove(0), here(), w.now);
    let names: Vec<_> = shown.repositories.iter().map(|r| (r.id.as_str(), r.home, r.builders_now)).collect();
    assert_eq!(names, [(HOME, true, 1), ("payments", false, 1)]);
    assert_eq!(shown.machine, MachinePlaces { builders: 2, ..Default::default() });
}

// ---------------------------------------------------------------------------------------------
// The branch of a task

#[test]
fn the_branch_of_a_task_is_recorded_once() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Menu"));
    let at = Some(ide_core::IpcPath("/work/1".into()));
    let starts = |w: &mut World, branch: &str| {
        w.host(|c| work::started(c, Some(id), "Builder-1", None, at.clone(), Some(branch.into())));
    };
    starts(&mut w, BRANCH);
    assert_eq!(w.task(id).workspace.branch.as_deref(), Some(BRANCH));
    starts(&mut w, "other");
    assert_eq!(w.task(id).workspace.branch.as_deref(), Some(BRANCH), "another one is not its branch");
}

#[test]
fn another_branch_is_noted_and_asked_about_when_something_is_committed() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Menu"));
    w.on_its_branch(id);
    w.host(|c| checked_out(c, id, "try"));
    assert_eq!(w.task(id).workspace.on.as_deref(), Some("try"));
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0), "looking around stops nobody");

    w.hand_over(id, &["src/a.ts"], "").unwrap();
    assert!(w.task(id).candidates.is_empty(), "nothing is taken");
    let d = w.decision();
    assert_eq!((w.is(id), d.kind, d.task), (TaskState::NeedsYou, DecisionKind::Choice, Some(id)));
    assert_eq!(d.question, "The folder of #1 is on `try`, its branch is `factory/work`. Which one is right?");
    let options: Vec<_> = d.options.iter().map(|o| (o.id.as_str(), o.label.as_str())).collect();
    assert_eq!(options, [("own", "Switch it back to factory/work"), ("other", "Go on with try")]);

    // Told again it is the same question; switched back by hand it has no point.
    assert!(w.host(|c| ask_which_branch(c, id, "try")));
    assert_eq!(w.state.waiting().count(), 1);
    assert_eq!(w.decision().id, d.id);
    w.host(|c| checked_out(c, id, BRANCH));
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0));
    assert_eq!(w.task(id).workspace.on, None);
}

#[test]
fn switched_back_the_work_goes_on_and_a_refusal_is_asked_with_its_reason() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Menu"));
    w.on_its_branch(id);
    assert!(w.host(|c| ask_which_branch(c, id, "try")));
    w.answer("own", None).unwrap();
    assert_eq!(w.said(id), Some((HoldReason::Blocked, "Its folder goes back to `factory/work`.")));
    let e = w.switches().unwrap();
    assert_eq!(e.kind, EffectKind::SwitchBranch { branch: BRANCH.into() });
    w.end(&e, EffectOutcome::Failed { reason: "`src/a.ts` has changes that are in no commit.".into() });
    let d = w.decision();
    assert_eq!(d.why.as_deref(), Some("It could not be switched back: `src/a.ts` has changes that are in no commit."));
    assert_eq!((w.is(id), w.task(id).workspace.on.as_deref()), (TaskState::NeedsYou, Some("try")));

    w.answer("own", None).unwrap();
    let e = w.switches().unwrap();
    w.end(&e, EffectOutcome::Done);
    assert_eq!((w.is(id), w.said(id)), (TaskState::Building, None));
    assert_eq!((w.task(id).workspace.on.as_deref(), w.task(id).workspace.branch.as_deref()), (None, Some(BRANCH)));
    assert!(w.task(id).holder().is_some(), "a Builder goes on with it");
}

#[test]
fn the_work_goes_on_with_the_other_branch_when_the_person_says_so() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Menu"));
    w.on_its_branch(id);
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.host(|c| checked_out(c, id, "try"));
    w.report(id, &[]).unwrap();
    assert!(w.take(|k| matches!(k, EffectKind::Integrate { .. })).is_none(), "nothing lands before the answer");
    assert_eq!(w.is(id), TaskState::NeedsYou);
    w.answer("other", None).unwrap();
    let task = w.task(id);
    assert_eq!((task.workspace.branch.as_deref(), &task.workspace.on), (Some("try"), &None));
    assert_eq!(task.candidate().unwrap().state, CandidateState::Returned, "what was tested is on the other branch");
    assert_eq!(w.is(id), TaskState::Building);
}

#[test]
fn a_branch_that_is_not_the_tasks_to_take_is_refused() {
    let refused = |other: &str, prepare: fn(&mut World, u32)| {
        let mut w = World::new(2, 1);
        let id = w.add(new_task("Menu"));
        w.on_its_branch(id);
        prepare(&mut w, id);
        assert!(w.host(|c| ask_which_branch(c, id, other)));
        let said = w.answer("other", None).unwrap_err().message;
        assert_eq!((w.state.waiting().count(), w.task(id).workspace.branch.as_deref()), (1, Some(BRANCH)));
        said
    };
    let back = "Switch the folder back to `factory/work`.";
    let main = refused("main", |_, _| {});
    assert_eq!(main, format!("`main` is the branch work lands on, and nobody works on it directly. {back}"));
    let taken = refused("factory/other", |w, _| {
        let second = w.add(new_task("Booking"));
        w.state.tasks.get_mut(&second).unwrap().workspace.branch = Some("factory/other".into());
    });
    assert_eq!(taken, format!("`factory/other` is the branch of #2. {back}"));
    let open = refused("try", |w, id| {
        w.state.tasks.get_mut(&id).unwrap().card.pull_request = Some(pull_request(8768, "A"));
    });
    assert_eq!(open, format!("Pull request 8768 is open from `factory/work`. {back}"));
}

#[test]
fn an_answer_in_words_is_not_the_option_of_that_name() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Menu"));
    w.on_its_branch(id);
    assert!(w.host(|c| ask_which_branch(c, id, "try")));
    w.answer("own", Some("Neither, start a new one")).unwrap();
    assert!(w.switches().is_none());
    assert_eq!(w.task(id).workspace.on.as_deref(), Some("try"), "the next commit asks again");
}

// ---------------------------------------------------------------------------------------------
// A push that is under way

#[test]
fn a_task_set_aside_while_its_push_is_under_way_is_not_pushed() {
    let mut w = by_pull_request_world();
    let id = w.add(new_task("Store the round table"));
    w.without_ticket(id);
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    w.answer("open", None).unwrap();
    assert!(may_go_out(&w.state, id, "A").is_ok());
    assert!(may_go_out(&w.state, id, "B").unwrap_err().message.contains("is not the newest one any more"));

    let e = w.take(|k| matches!(k, EffectKind::OpenPullRequest { .. })).unwrap();
    w.you(FactoryAction::SetAside { task: id, reason: "Later".into() }).unwrap();
    let why = may_go_out(&w.state, id, "A").unwrap_err().message;
    assert_eq!(why, "#1 was set aside, so nothing is pushed.");
    w.end(&e, EffectOutcome::Failed { reason: why });
    assert_eq!((w.task(id).is_aside(), w.state.waiting().count()), (true, 0), "stopped on purpose, nobody is asked");
    assert!(w.task(id).held.is_none());
}

fn by_pull_request_world() -> World {
    let mut w = World::new(1, 1);
    w.state.delegation.landing = LandingMode::PullRequest { target: None };
    w
}

// ---------------------------------------------------------------------------------------------
// The first work in a repository

/// `payments` is known and only read.
fn only_read(builders: u32) -> World {
    let mut w = two_repositories(builders, 1);
    w.state.repositories[0].work = RepositoryWork::ReadOnly;
    w.state.repositories[0].approved_ms = None;
    w
}

fn is_prepare(kind: &EffectKind) -> bool {
    matches!(kind, EffectKind::PrepareRepository { .. })
}

fn tried(command: &str) -> TriedCommand {
    TriedCommand {
        command: Some(command.into()),
        from: None,
        state: TryState::Passed,
        ms: Some(1.0),
        passed: None,
        total: None,
        failing: vec![],
        missing: None,
        note: None,
    }
}

fn is_ready() -> EffectOutcome {
    EffectOutcome::RepositoryReady {
        repository: "payments".into(),
        root: ide_core::IpcPath("/copies/payments".into()),
        cloned: true,
        tried: vec![],
    }
}

fn to(task: u32, repository: &str) -> FactoryAction {
    FactoryAction::SetTaskRepository { task, repository: repository.into() }
}

fn refuse(task: Option<u32>) -> FactoryAction {
    FactoryAction::RefuseWork { repository: "payments".into(), task }
}

fn stop() -> FactoryAction {
    FactoryAction::StopWork { repository: "payments".into() }
}

fn from_address(url: &str) -> FactoryAction {
    FactoryAction::AddRepository { source: RepositorySource::Address { url: url.into() }, name: None }
}

impl World {
    fn payments(&self) -> &RepositoryRecord {
        self.state.repository(Some("payments")).unwrap()
    }

    fn approve_with(&mut self, change: impl FnOnce(&mut Terms)) -> IdeResult<Option<String>> {
        let (mut terms, revision) = (self.payments().terms.clone(), self.payments().revision);
        change(&mut terms);
        self.you(FactoryAction::ApproveWork { repository: "payments".into(), terms, revision })
    }

    fn edit_with(&mut self, change: impl FnOnce(&mut Terms)) -> IdeResult<Option<String>> {
        let (mut terms, revision) = (self.payments().terms.clone(), self.payments().revision);
        change(&mut terms);
        self.you(FactoryAction::EditTerms { repository: "payments".into(), terms, revision, also: vec![], undo: false })
    }

    fn preparing(&self) -> usize {
        self.effects.iter().filter(|e| is_prepare(&e.kind)).count()
    }

    fn made_ready(&mut self) {
        let e = self.take(is_prepare).expect("nobody prepares it");
        self.end(&e, is_ready());
    }

    fn ticket_there(&mut self, title: &str) -> u32 {
        let id = self.there(new_task(title));
        self.without_ticket(id);
        id
    }
}

#[test]
fn two_tickets_handed_over_ask_once_and_go_on_after_one_answer() {
    let mut w = only_read(3);
    w.mirror(vec![mirrored("CRT-1", "ToDo", TaskState::Planned), mirrored("CRT-2", "ToDo", TaskState::Planned)]);
    let ids = [w.mirror_of("CRT-1"), w.mirror_of("CRT-2")];
    for task in ids {
        w.you(FactoryAction::HandToTeam { task, repository: Some("payments".into()) }).unwrap();
        // Its checks are written from the ticket meanwhile.
        let change = TaskChange { checks: Some(vec!["It refunds".into()]), ..TaskChange::default() };
        let revision = w.task(task).card.revision;
        w.by("Lead", FactoryAction::EditTask { task, revision, change }).unwrap();
    }
    let d = w.decision();
    assert_eq!((w.state.waiting().count(), d.kind, d.blocks.as_slice()), (1, DecisionKind::FirstWork, &ids[..]));
    assert_eq!(d.question, "First work in payments. Let the team work there?");
    assert_eq!((d.repository.as_deref(), d.task), (Some("payments"), Some(ids[0])));
    let options: Vec<_> = d.options.iter().map(|o| (o.id.as_str(), o.label.as_str())).collect();
    assert_eq!(options, [("approve", "Approve"), ("refuse", "Not in payments")]);
    for id in ids {
        assert_eq!(w.said(id), Some((HoldReason::Repository, "Waits for your answer about payments.")));
    }
    assert_eq!((w.payments().work, w.preparing()), (RepositoryWork::Asked, 0), "nothing is done before the answer");

    w.approve_with(|t| t.builders = 2).unwrap();
    assert_eq!((w.payments().work, w.preparing()), (RepositoryWork::Preparing, 1));
    assert_eq!(w.state.waiting().count(), 0);
    let answered = w.state.decisions.iter().find(|k| k.id == d.id).unwrap();
    assert_eq!((answered.state, answered.answer.as_deref()), (DecisionState::Answered, Some("approve")));
    assert!(ids.iter().all(|id| w.is(*id) == TaskState::Planned));
    w.made_ready();
    let there = w.payments();
    assert_eq!((there.work, there.cloned, there.root.is_some()), (RepositoryWork::Works, true, true));
    assert_eq!(ids.map(|id| w.is(id)), [TaskState::Building; 2]);

    // The next one starts without a question.
    w.edit_with(|t| t.builders = 3).unwrap();
    let next = w.ticket_there("Receipt");
    assert_eq!((w.is(next), w.state.waiting().count()), (TaskState::Building, 0));
}

#[test]
fn the_question_itself_can_be_answered_and_names_who_waits_now() {
    let mut w = only_read(2);
    let (a, b) = (w.ticket_there("Refund"), w.ticket_there("Receipt"));
    let first = w.decision();
    w.you(FactoryAction::SetAside { task: a, reason: "Later".into() }).unwrap();
    let d = w.decision();
    assert_eq!((d.id.as_str(), d.task, d.blocks.as_slice()), (first.id.as_str(), Some(b), &[b][..]));
    assert!(w.answer("own", Some("Only on Fridays")).is_err());
    w.answer("approve", None).unwrap();
    assert_eq!(w.payments().work, RepositoryWork::Preparing);
    w.made_ready();
    assert_eq!((w.is(a), w.is(b)), (TaskState::Planned, TaskState::Building));
}

#[test]
fn the_question_goes_when_no_task_waits_and_comes_back_with_the_next() {
    let mut w = only_read(2);
    let first = w.add(new_task("Menu"));
    let id = w.there(NewTask { after: vec![first], ..new_task("Refund") });
    assert_eq!(w.state.waiting().count(), 0, "it waits for another task, so there is nothing to ask yet");
    w.build(first);
    let d = w.decision();
    assert_eq!((d.kind, d.task), (DecisionKind::FirstWork, Some(id)));
    w.you(to(id, HOME)).unwrap();
    assert_eq!((w.state.waiting().count(), w.payments().work), (0, RepositoryWork::ReadOnly));
    w.ticket_there("Receipt");
    let again = w.decision();
    assert_eq!(again.id, d.id);
    assert!(again.revision > d.revision);
}

#[test]
fn a_task_that_is_not_there_asks_for_its_repository() {
    let mut w = only_read(3);
    let (a, b) = (w.ticket_there("Refund"), w.ticket_there("Receipt"));
    w.you(refuse(Some(a))).unwrap();
    assert_eq!(w.said(a), Some((HoldReason::Repository, "Choose the repository of #1.")));
    assert_eq!((w.task(a).repository(), w.is(a)), (None, TaskState::Planned), "it does not start at home by itself");
    assert_eq!(w.decision().blocks, [b], "the other one still asks");
    assert!(w.you(refuse(Some(a))).is_err());

    w.answer("refuse", None).unwrap();
    assert_eq!((w.state.waiting().count(), w.payments().work), (0, RepositoryWork::ReadOnly));
    assert_eq!(w.said(b).unwrap().1, "Choose the repository of #2.");
    assert_eq!(w.preparing(), 0);

    // Home is a choice too, and choosing payments after all asks again.
    w.you(to(a, HOME)).unwrap();
    assert_eq!(w.is(a), TaskState::Building);
    w.you(to(b, "payments")).unwrap();
    assert_eq!(w.decision().blocks, [b]);
    w.you(refuse(None)).unwrap();
    assert_eq!((w.state.waiting().count(), w.task(b).repository()), (0, None));
}

#[test]
fn failed_preparing_asks_again_and_an_old_answer_is_refused() {
    let mut w = only_read(2);
    let id = w.ticket_there("Refund");
    let (d, read) = (w.decision(), w.payments().revision);
    w.approve_with(|t| t.build = Some("dotnet build".into())).unwrap();
    let e = w.take(is_prepare).unwrap();
    w.end(&e, EffectOutcome::Failed { reason: "Nobody could sign in.".into() });
    let there = w.payments().clone();
    assert_eq!((there.work, there.trouble.as_deref()), (RepositoryWork::Asked, Some("Nobody could sign in.")));
    assert_eq!(there.terms.build.as_deref(), Some("dotnet build"), "what the person wrote stays");
    let again = w.decision();
    assert_eq!(again.id, d.id);
    assert_eq!(again.why.as_deref(), Some("payments is not ready: Nobody could sign in."));
    assert_eq!(w.said(id).unwrap().0, HoldReason::Repository);

    let old = FactoryAction::Decide { decision: d.id, revision: d.revision, option: "approve".into(), note: None };
    assert_eq!(w.you(old).unwrap_err().kind, ErrorKind::OutOfSync);
    let old = FactoryAction::ApproveWork { repository: "payments".into(), terms: there.terms, revision: read };
    assert_eq!(w.you(old).unwrap_err().kind, ErrorKind::OutOfSync);
    assert_eq!(w.preparing(), 0);
    w.approve_with(|_| {}).unwrap();
    assert_eq!(w.payments().trouble, None);
    w.made_ready();
    assert_eq!(w.is(id), TaskState::Building);
}

#[test]
fn nobody_is_prepared_twice_and_nobody_starts_past_a_no() {
    let mut w = only_read(2);
    let id = w.ticket_there("Refund");
    w.approve_with(|_| {}).unwrap();
    assert!(w.approve_with(|_| {}).is_err() && w.edit_with(|t| t.builders = 2).is_err());
    assert!(w.you(refuse(None)).is_err() && w.you(refuse(Some(id))).is_err());
    assert_eq!(w.preparing(), 1);
    // Stopped before the host began: it does not begin.
    w.you(stop()).unwrap();
    assert_eq!((w.payments().work, w.preparing()), (RepositoryWork::Stopped, 0));

    // Stopped while the host is at it: the folder is known, and nobody starts.
    w.approve_with(|_| {}).unwrap();
    let e = w.take(is_prepare).unwrap();
    w.you(stop()).unwrap();
    w.end(&e, is_ready());
    assert_eq!((w.payments().work, w.payments().root.is_some()), (RepositoryWork::Stopped, true));
    assert_eq!(w.said(id), Some((HoldReason::Repository, "Work in payments is stopped.")));
}

#[test]
fn another_repository_is_refused_once_the_work_has_begun() {
    let mut w = two_repositories(3, 1);
    let id = w.ticket_there("Refund");
    assert_eq!(w.is(id), TaskState::Building);
    let refused = w.you(to(id, HOME)).unwrap_err().message;
    assert_eq!(refused, "The work on #1 has begun, so it stays in payments.");
    w.you(FactoryAction::SetAside { task: id, reason: "Later".into() }).unwrap();
    assert!(w.you(to(id, HOME)).is_err(), "also when it is set aside meanwhile");

    let done = w.add(new_task("Menu"));
    w.build(done);
    assert_eq!(w.you(to(done, "payments")).unwrap_err().message, format!("#{done} is done."));
    let open = w.there(NewTask { after: vec![id], ..new_task("Receipt") });
    assert_eq!(w.you(to(open, "notify")).unwrap_err().message, "The factory knows no repository notify");
    assert!(w.by("Builder-1", to(open, HOME)).is_err(), "not a Builder's to choose");
}

#[test]
fn the_lead_places_a_task_and_it_can_be_taken_back() {
    let mut w = two_repositories(2, 1);
    let first = w.add(new_task("Menu"));
    let id = w.add(NewTask { after: vec![first], ..new_task("Refund") });
    w.by("Lead", to(id, "payments")).unwrap();
    assert_eq!(w.task(id).repository(), Some("payments"));
    let change = w.state.changes.last().unwrap().clone();
    assert_eq!((change.what.as_str(), change.task, change.undoable), ("Placed #2 in payments", Some(id), true));
    w.you(FactoryAction::UndoChange { change: change.id }).unwrap();
    assert_eq!(w.task(id).repository(), None);

    // Not over what the person chose since.
    w.by("Lead", to(id, "payments")).unwrap();
    let change = w.state.changes.last().unwrap().id.clone();
    w.you(to(id, HOME)).unwrap();
    assert_eq!(w.you(FactoryAction::UndoChange { change }).unwrap_err().kind, ErrorKind::OutOfSync);
}

#[test]
fn stopped_work_comes_to_its_end_and_nothing_new_starts() {
    let mut w = two_repositories(3, 1);
    let (a, b) = (w.ticket_there("Refund"), w.ticket_there("Receipt"));
    assert_eq!((w.is(a), w.is(b)), (TaskState::Building, TaskState::Planned));
    w.you(stop()).unwrap();
    assert_eq!((w.is(a), w.task(a).holder()), (TaskState::Building, Some("Builder-1")));
    assert_eq!(w.said(b), Some((HoldReason::Repository, "Work in payments is stopped.")));
    assert_eq!(w.state.waiting().count(), 0, "who stops the work is not asked whether to go on");
    w.start_all();
    w.hand_over(a, &["src/a.ts"], "").unwrap();
    assert_eq!((w.is(a), w.task(a).holder()), (TaskState::Testing, Some("Tester-1")));
    let revision = w.payments().revision;
    w.you(stop()).unwrap();
    assert_eq!(w.payments().revision, revision, "stopped twice is stopped once");

    // What is under way may still be told how many work there.
    w.edit_with(|t| t.builders = 2).unwrap();
    let c = w.ticket_there("Voucher");
    assert_eq!(w.decision().blocks, [b, c], "a new task asks, for all that wait");
    w.approve_with(|t| t.builders = 3).unwrap();
    w.made_ready();
    assert_eq!((w.is(b), w.is(c)), (TaskState::Building, TaskState::Building));
}

#[test]
fn after_a_restart_in_any_step_it_is_prepared_once() {
    let asked = || {
        let mut w = only_read(2);
        let id = w.ticket_there("Refund");
        (w, id)
    };
    let again = |w: &mut World| w.host(|c| resume(c, false));

    let (mut w, id) = asked();
    let d = w.decision();
    again(&mut w);
    assert_eq!((w.decision().id, w.decision().revision, w.preparing()), (d.id, d.revision, 0), "it asks as before");

    // Agreed, and the host has not begun.
    w.approve_with(|_| {}).unwrap();
    again(&mut w);
    assert_eq!(w.preparing(), 1);

    // Cut off in the middle: the same one goes on.
    let e = w.effects.iter_mut().find(|e| is_prepare(&e.kind)).unwrap();
    (e.attempts, e.interrupted) = (1, true);
    again(&mut w);
    assert_eq!(w.preparing(), 1);

    // The effect is gone, and its end was never written down.
    w.take(is_prepare).unwrap();
    again(&mut w);
    assert_eq!((w.preparing(), w.is(id)), (1, TaskState::Planned));

    // Unclear how it ended: the person is asked, with the reason.
    let e = w.take(is_prepare).unwrap();
    w.end(&e, EffectOutcome::Unclear { reason: "It was cut off".into() });
    assert_eq!((w.payments().work, w.payments().trouble.as_deref()), (RepositoryWork::Asked, Some("It was cut off")));

    w.approve_with(|_| {}).unwrap();
    w.made_ready();
    again(&mut w);
    assert_eq!((w.preparing(), w.payments().work), (0, RepositoryWork::Works));
}

#[test]
fn an_agreement_that_makes_no_sense_is_refused() {
    let mut w = only_read(2);
    w.ticket_there("Refund");
    type Refusal = (fn(&mut Terms), &'static str);
    let refusals: [Refusal; 6] = [
        (|t| t.branch = " ".into(), "Say which branch the work in payments starts from."),
        (|t| t.branch = "--force".into(), "`--force` is not the name of a branch."),
        (|t| t.branch = "a b".into(), "`a b` is not the name of a branch."),
        (|t| t.builders = 0, "At least one Builder works in payments. Stop the work there instead."),
        (|t| t.builders = 3, "This machine has 2 Builders at most. Change that in the limits first."),
        (|t| t.testers = 2, "This machine has 1 Tester at most. Change that in the limits first."),
    ];
    for (change, why) in refusals {
        assert_eq!(w.approve_with(change).unwrap_err().message, why);
    }
    let terms = w.payments().terms.clone();
    let approve = |id: &str| FactoryAction::ApproveWork { repository: id.into(), terms: terms.clone(), revision: 1 };
    assert!(w.you(approve(HOME)).is_err());
    assert_eq!(w.you(approve("notify")).unwrap_err().kind, ErrorKind::NotFound);
    assert_eq!((w.payments().work, w.preparing()), (RepositoryWork::Asked, 0));

    // It always lands by pull request, whatever was sent.
    w.approve_with(|t| t.landing = LandingMode::Merge).unwrap();
    assert_eq!(w.payments().terms.landing, LandingMode::PullRequest { target: Some("develop".into()) });
    w.made_ready();
    assert!(w.approve_with(|_| {}).is_err() && w.you(refuse(None)).is_err());
}

#[test]
fn terms_change_together_or_not_at_all() {
    let mut w = two_repositories(3, 2);
    let other = RepositoryRecord { id: "notify".into(), name: "notify".into(), remote: None, ..payments(&w.state) };
    w.state.repositories.push(other);
    let terms = |builders| Terms { builders, ..w.payments().terms.clone() };
    let both = |there, revision| FactoryAction::EditTerms {
        repository: "payments".into(),
        terms: terms(there),
        revision: 1,
        also: vec![TermsChange { repository: "notify".into(), terms: terms(2), revision }],
        undo: false,
    };
    let (stale, whole) = (both(2, 7), both(2, 1));
    let counts = |w: &World| w.state.repositories.iter().map(|r| (r.terms.builders, r.revision)).collect::<Vec<_>>();
    assert_eq!(w.you(stale).unwrap_err().kind, ErrorKind::OutOfSync);
    assert_eq!(counts(&w), [(1, 1), (1, 1)], "the first one is not changed either");
    w.you(whole).unwrap();
    assert_eq!(counts(&w), [(2, 2), (2, 2)]);
    assert_eq!(w.state.messages.last().unwrap().text, "Changed how the team works in payments and notify.");

    // The machine has fewer now. The count from before stays, a higher one is refused.
    w.state.limits.builders = 1;
    w.edit_with(|t| t.testers = 2).unwrap();
    assert!(w.edit_with(|t| t.builders = 3).is_err());
    w.edit_with(|t| t.builders = 1).unwrap();

    // The branch stays while somebody works from it.
    w.ticket_there("Refund");
    let refused = w.edit_with(|t| t.branch = "main".into()).unwrap_err().message;
    assert!(refused.contains("is worked on from `develop`"), "{refused}");
}

#[test]
fn a_repository_is_added_once_and_without_its_password() {
    let mut w = World::new(1, 1);
    let id = w.you(from_address("https://noor:t0ken@git.example.com/acme/payments.git")).unwrap().unwrap();
    let there = w.payments().clone();
    assert_eq!((id.as_str(), there.name.as_str(), there.work), ("payments", "payments", RepositoryWork::ReadOnly));
    assert_eq!(there.remote.as_deref(), Some("https://git.example.com/acme/payments.git"));
    assert_eq!(w.you(from_address("git@git.example.com:acme/payments")).unwrap(), Some(id));
    assert_eq!((w.state.repositories.len(), w.state.waiting().count(), w.preparing()), (1, 0, 0));
    for url in ["", "payments", "--upload-pack=x", "ext::sh -c x"] {
        assert!(w.you(from_address(url)).is_err(), "{url}");
    }
    let folder = |path: &str| FactoryAction::AddRepository {
        source: RepositorySource::Folder { path: ide_core::IpcPath(path.into()) },
        name: Some(" Notify ".into()),
    };
    assert!(w.you(folder("code/notify")).is_err());
    assert_eq!(w.you(folder("/code/notify")).unwrap().as_deref(), Some("notify"));
    assert_eq!(w.you(folder("/code/notify")).unwrap().as_deref(), Some("notify"));
    assert_eq!(w.state.repositories[1].name, "Notify");
}

#[test]
fn what_the_host_finds_fills_in_the_terms_until_the_person_agreed() {
    let mut w = World::new(2, 1);
    w.you(from_address("https://git.example.com/acme/payments")).unwrap();
    let found = |branch: &str| Looked {
        branch: Some(branch.into()),
        build: Some("npm run build".into()),
        tests: Some("npm test".into()),
        reviewers: vec!["Noor".into()],
        tried: vec![tried("npm test"), tried("make")],
        ..Looked::default()
    };
    w.host(|c| looked(c, "payments", found("develop"))).unwrap();
    let there = w.payments().clone();
    assert_eq!((there.terms.branch.as_str(), there.terms.tests.as_deref()), ("develop", Some("npm test")));
    assert_eq!(there.terms.landing, LandingMode::PullRequest { target: Some("develop".into()) });
    assert_eq!((there.reviewers.len(), there.tried.len(), there.revision), (1, 1, 2));
    w.host(|c| looked(c, "payments", found("develop"))).unwrap();
    assert_eq!(w.payments().revision, 2, "the same again is no change");

    // It can only be read when finished work can't land there.
    let no_landing = Looked { landing: nowhere("Nobody is signed in."), ..found("develop") };
    w.host(|c| looked(c, "payments", no_landing)).unwrap();
    let refused = w.approve_with(|_| {}).unwrap_err().message;
    assert_eq!(refused, "The team can't work in payments: Nobody is signed in.");
    w.host(|c| looked(c, "payments", Looked { landing: on_azure(), ..found("develop") })).unwrap();
    assert_eq!(w.payments().trouble, None);

    w.approve_with(|t| t.tests = Some("npm run quick".into())).unwrap();
    assert!(w.payments().tried.is_empty(), "nobody tried that command");
    w.made_ready();
    w.host(|c| looked(c, "payments", found("main"))).unwrap();
    let terms = &w.payments().terms;
    assert_eq!((terms.branch.as_str(), terms.tests.as_deref()), ("develop", Some("npm run quick")));
}

#[test]
fn a_folder_of_a_known_repository_is_that_repository() {
    let mut w = only_read(2);
    let path = ide_core::IpcPath("/code/my-payments".into());
    let source = RepositorySource::Folder { path: path.clone() };
    let id = w.you(FactoryAction::AddRepository { source, name: None }).unwrap().unwrap();
    assert_eq!(id, "my-payments");
    let task = w.add(NewTask { repository: Some(id.clone()), ..new_task("Refund") });
    let remote = Some("git@ssh.dev.azure.com:v3/acme/shop/payments".to_owned());
    let known = w.host(|c| looked(c, &id, Looked { remote, root: Some(path.clone()), ..Looked::default() })).unwrap();
    assert_eq!((known.as_str(), w.state.repositories.len()), ("payments", 1));
    assert_eq!((w.payments().root.as_ref(), w.task(task).repository()), (Some(&path), Some("payments")));
    let d = w.decision();
    assert_eq!((w.state.waiting().count(), d.repository.as_deref()), (1, Some("payments")));
}

#[test]
fn a_factory_from_before_opens_and_home_alone_is_as_it_was() {
    let mut w = World::new(1, 1);
    let a = w.add(new_task("Menu"));
    assert_eq!((w.is(a), w.state.waiting().count(), w.preparing()), (TaskState::Building, 0, 0));
    let mut stored = serde_json::to_value(&w.state).unwrap();
    let book = stored["book"].as_object_mut().unwrap();
    for new in ["stoppedIn", "landing", "preparing", "unplaced", "openChecks", "preparedFor", "lowered"] {
        assert!(book.remove(new).is_some(), "{new}");
    }
    assert_eq!(serde_json::from_value::<State>(stored).unwrap(), w.state);
    let old = serde_json::json!({ "type": "handToTeam", "task": 1 });
    let action: FactoryAction = serde_json::from_value(old).unwrap();
    assert_eq!(action, FactoryAction::HandToTeam { task: 1, repository: None });
    for action in [
        FactoryAction::StopWork { repository: HOME.into() },
        FactoryAction::RefuseWork { repository: HOME.into(), task: None },
    ] {
        assert!(w.you(action).is_err());
    }
}

// ---------------------------------------------------------------------------------------------
// Back to a task without a repository

fn unplace(task: u32) -> FactoryAction {
    FactoryAction::UnplaceTask { task }
}

/// A task the person ruled payments out for, while the team works there or not.
fn ruled_out(work: RepositoryWork) -> (World, u32) {
    let mut w = only_read(2);
    let id = w.ticket_there("Refund");
    w.you(refuse(Some(id))).unwrap();
    w.state.repositories[0].work = work;
    (w, id)
}

/// What of the task the person sees, and what decides how it goes on.
fn as_it_is(w: &World, id: u32) -> impl PartialEq + std::fmt::Debug + use<> {
    let t = w.task(id);
    let hold = t.card.hold.as_ref().map(|h| (h.reason, h.text.clone()));
    let holder = t.holder().map(str::to_owned);
    (t.card.state, hold, holder, t.card.repository.clone(), t.started_ms, t.checks_locked, t.rounds.len())
}

#[test]
fn a_chosen_repository_can_be_open_again_until_somebody_is_started() {
    for (work, chosen) in
        [(RepositoryWork::ReadOnly, HOME), (RepositoryWork::Works, "payments"), (RepositoryWork::ReadOnly, "payments")]
    {
        let (mut w, id) = ruled_out(work);
        let before = as_it_is(&w, id);
        assert_eq!(w.said(id), Some((HoldReason::Repository, "Choose the repository of #1.")));
        // As often as the person likes.
        for _ in 0..2 {
            w.you(to(id, chosen)).unwrap();
            assert_ne!(as_it_is(&w, id), before, "{chosen}");
            w.you(unplace(id)).unwrap();
            assert_eq!(as_it_is(&w, id), before, "{chosen}");
            assert!(w.state.members.iter().all(|m| m.task != Some(id)), "{chosen}: nobody has it");
            assert!(!w.effects.iter().any(|e| matches!(e.kind, EffectKind::StartWork { .. })), "{chosen}");
            assert!(!w.state.ledger.reservations.contains_key(&id) && w.state.waiting().count() == 0, "{chosen}");
        }
        let revision = w.state.messages.len();
        w.you(unplace(id)).unwrap();
        assert_eq!(w.state.messages.len(), revision, "again is no change");
        // And that can be taken back too.
        w.you(to(id, HOME)).unwrap();
        w.start_all();
        assert_eq!(w.is(id), TaskState::Building);
        let refused = w.you(unplace(id)).unwrap_err().message;
        assert_eq!(refused, "The work on #1 has begun, so it stays in Bookings.");
    }
}

#[test]
fn a_repository_prepared_only_for_the_task_is_called_off() {
    let (mut w, id) = ruled_out(RepositoryWork::ReadOnly);
    let before = as_it_is(&w, id);
    w.you(to(id, "payments")).unwrap();
    w.approve_with(|_| {}).unwrap();
    assert_eq!(w.preparing(), 1);
    w.you(unplace(id)).unwrap();
    assert_eq!((w.preparing(), w.payments().work), (0, RepositoryWork::ReadOnly));
    assert_eq!((as_it_is(&w, id), w.state.waiting().count()), (before, 0));

    // The host was at it already: what it made is kept, and the team does not work there by it.
    w.you(to(id, "payments")).unwrap();
    w.approve_with(|_| {}).unwrap();
    let e = w.take(is_prepare).unwrap();
    w.you(unplace(id)).unwrap();
    w.end(&e, is_ready());
    assert_eq!((w.payments().work, w.payments().root.is_some()), (RepositoryWork::ReadOnly, true));
    w.you(to(id, "payments")).unwrap();
    assert_eq!(w.decision().kind, DecisionKind::FirstWork, "it asks again");
}

#[test]
fn a_repository_others_wait_for_or_agreed_to_before_goes_on_being_prepared() {
    let mut w = only_read(2);
    let (a, b) = (w.ticket_there("Refund"), w.ticket_there("Receipt"));
    w.approve_with(|_| {}).unwrap();
    w.you(unplace(a)).unwrap();
    assert_eq!((w.preparing(), w.payments().work), (1, RepositoryWork::Preparing));
    w.made_ready();
    assert_eq!((w.is(b), w.said(a).unwrap().0), (TaskState::Building, HoldReason::Repository));

    // Agreed to before any task was there.
    let mut w = only_read(2);
    w.approve_with(|_| {}).unwrap();
    let id = w.ticket_there("Refund");
    w.you(unplace(id)).unwrap();
    assert_eq!((w.preparing(), w.payments().work), (1, RepositoryWork::Preparing));
}

#[test]
fn what_has_begun_or_is_not_the_teams_keeps_its_repository() {
    let mut w = two_repositories(2, 1);
    let id = w.ticket_there("Refund");
    // Handed to the host, which is at it: a session may be there already.
    let e = w.effects.iter_mut().find(|e| matches!(e.kind, EffectKind::StartWork { .. })).unwrap();
    (e.started_ms, e.attempts) = (Some(1.0), 1);
    let begun = "The work on #1 has begun, so it stays in payments.";
    assert_eq!(w.you(unplace(id)).unwrap_err().message, begun);
    // Nor when it was tried and is to be tried again.
    w.effects.iter_mut().for_each(|e| e.started_ms = None);
    assert_eq!(w.you(unplace(id)).unwrap_err().message, begun);

    let done = w.add(new_task("Menu"));
    w.build(done);
    assert_eq!(w.you(unplace(done)).unwrap_err().message, format!("#{done} is done."));
    w.mirror(vec![mirrored("CRT-1", "ToDo", TaskState::Planned)]);
    let theirs = w.mirror_of("CRT-1");
    assert!(w.you(unplace(theirs)).unwrap_err().message.contains("when you hand it over"));
    assert!(w.you(unplace(99)).is_err());
    let open = w.there(NewTask { after: vec![id], ..new_task("Receipt") });
    assert!(w.by("Lead", unplace(open)).is_err(), "the person's alone");
    w.state.tasks.get_mut(&open).unwrap().left_patch = Some("patch".into());
    assert!(w.you(unplace(open)).unwrap_err().message.contains("goes on from work that is in payments"));
    w.state.tasks.get_mut(&open).unwrap().left_patch = None;
    w.state.tasks.get_mut(&open).unwrap().trial = true;
    assert!(w.you(unplace(open)).unwrap_err().message.contains("tries the whole product"));

    let sent = serde_json::json!({ "type": "unplaceTask", "task": 1 });
    assert_eq!(serde_json::to_value(unplace(1)).unwrap(), sent);
}

// ---------------------------------------------------------------------------------------------
// Counts above the machine's number

#[test]
fn a_lowered_count_comes_back_only_by_taking_it_back() {
    let mut w = two_repositories(2, 1);
    w.state.repositories[0].terms.builders = 4;
    let edit = |w: &World, builders, undo| FactoryAction::EditTerms {
        repository: "payments".into(),
        terms: Terms { builders, ..w.payments().terms.clone() },
        revision: w.payments().revision,
        also: vec![],
        undo,
    };
    let early = edit(&w, 5, true);
    assert!(w.you(early).is_err(), "it never was that many");
    for builders in [3, 1] {
        let lower = edit(&w, builders, false);
        w.you(lower).unwrap();
    }
    for fresh in [3, 4] {
        let again = edit(&w, fresh, false);
        assert!(w.you(again).unwrap_err().message.starts_with("This machine has 2 Builders at most."));
    }
    for back in [3, 4] {
        let undo = edit(&w, back, true);
        w.you(undo).unwrap();
        assert_eq!(w.payments().terms.builders, back);
    }
}

#[test]
fn a_refusal_names_the_repository_when_several_are_changed() {
    let mut w = two_repositories(2, 1);
    let other = RepositoryRecord { id: "notify".into(), name: "notify".into(), remote: None, ..payments(&w.state) };
    w.state.repositories.push(other);
    let terms = |builders| Terms { builders, ..w.payments().terms.clone() };
    let both = FactoryAction::EditTerms {
        repository: "payments".into(),
        terms: terms(2),
        revision: 1,
        also: vec![TermsChange { repository: "notify".into(), terms: terms(3), revision: 1 }],
        undo: false,
    };
    assert_eq!(
        w.you(both).unwrap_err().message,
        "This machine has 2 Builders at most, and notify would get 3. Change that in the limits first."
    );
    assert_eq!(w.payments().terms.builders, 1, "none is changed");
}

// ---------------------------------------------------------------------------------------------
// Whether work can land there, and how far the host is

fn nowhere(why: &str) -> RepositoryLanding {
    RepositoryLanding::Nowhere { why: why.into() }
}

fn on_azure() -> RepositoryLanding {
    RepositoryLanding::PullRequest { provider: "azureDevOps".into() }
}

fn trying(command: &str) -> PrepareStep {
    PrepareStep::Trying { command: command.into() }
}

impl World {
    /// `payments` as the window shows it.
    fn shown(&self) -> RepositorySummary {
        let all = view::snapshot(&self.state, crate::kinds::built_in().remove(0), here(), self.now).repositories;
        all.into_iter().find(|r| r.id == "payments").unwrap()
    }

    fn begins(&mut self, step: PrepareStep) -> bool {
        self.host(|c| began(c, "payments", step)).unwrap()
    }

    fn states(&self) -> Vec<(String, TryState)> {
        self.shown().tried.into_iter().map(|t| (t.command.unwrap(), t.state)).collect()
    }
}

#[test]
fn the_newest_look_says_whether_work_can_land_there() {
    let mut w = only_read(2);
    let id = w.ticket_there("Refund");
    assert_eq!(w.shown().landing, RepositoryLanding::Unknown);
    let look = |w: &mut World, landing| w.host(|c| lands(c, "payments", None, landing)).unwrap();
    let revision = w.payments().revision;
    look(&mut w, on_azure());
    assert_eq!((w.shown().landing, w.payments().revision), (on_azure(), revision), "nothing to read again");

    let read = w.decision();
    look(&mut w, nowhere("It is not on Azure DevOps."));
    assert_eq!(w.shown().landing, nowhere("It is not on Azure DevOps."));
    assert_eq!(w.shown().trouble.as_deref(), Some("It is not on Azure DevOps."));
    assert!(w.decision().revision > read.revision);
    assert!(w.approve_with(|_| {}).unwrap_err().message.contains("It is not on Azure DevOps."));
    look(&mut w, RepositoryLanding::Unknown);
    assert_eq!(w.shown().landing, nowhere("It is not on Azure DevOps."), "a look that does not say it changes nothing");

    look(&mut w, on_azure());
    assert_eq!((w.shown().landing, w.shown().trouble), (on_azure(), None));
    assert_eq!(w.decision().why.as_deref(), Some("Asked once. After this, work there starts by itself."));

    // Found only while it is prepared, whatever words the end of it has.
    w.approve_with(|_| {}).unwrap();
    look(&mut w, nowhere("It is not on Azure DevOps."));
    let e = w.take(is_prepare).unwrap();
    w.end(&e, EffectOutcome::Failed { reason: "payments has no remote.".into() });
    assert_eq!(w.shown().trouble.as_deref(), Some("payments has no remote."));
    look(&mut w, on_azure());
    assert_eq!(w.shown().trouble, None);

    // A trouble of another kind stays.
    w.approve_with(|_| {}).unwrap();
    let e = w.take(is_prepare).unwrap();
    w.end(&e, EffectOutcome::Failed { reason: "It does not build.".into() });
    look(&mut w, on_azure());
    assert_eq!(w.shown().trouble.as_deref(), Some("It does not build."));
    w.approve_with(|_| {}).unwrap();
    w.made_ready();
    assert_eq!(w.is(id), TaskState::Building);
}

#[test]
fn the_way_to_land_is_written_plainly_and_home_has_its_own() {
    let json = |landing: RepositoryLanding| serde_json::to_value(landing).unwrap();
    assert_eq!(json(RepositoryLanding::Unknown), serde_json::json!({ "type": "unknown" }));
    assert_eq!(json(on_azure()), serde_json::json!({ "type": "pullRequest", "provider": "azureDevOps" }));
    assert_eq!(json(nowhere("No.")), serde_json::json!({ "type": "nowhere", "why": "No." }));
    let step = |step: PrepareStep| serde_json::to_value(step).unwrap();
    assert_eq!(step(PrepareStep::Cloning), serde_json::json!({ "type": "cloning" }));
    assert_eq!(step(PrepareStep::Fetching), serde_json::json!({ "type": "fetching" }));
    assert_eq!(step(trying("make")), serde_json::json!({ "type": "trying", "command": "make" }));

    let w = two_repositories(1, 1);
    let shown = view::snapshot(&w.state, crate::kinds::built_in().remove(0), here(), w.now);
    assert_eq!((&shown.repositories[0].landing, &shown.repositories[0].step), (&RepositoryLanding::Merge, &None));
}

#[test]
fn each_step_of_the_preparation_is_shown_as_it_begins() {
    let mut w = only_read(2);
    w.ticket_there("Refund");
    assert!(!w.begins(PrepareStep::Cloning), "nobody agreed to it yet");
    assert_eq!(w.shown().step, None);
    w.approve_with(|t| (t.build, t.tests) = (Some("make".into()), Some("make test".into()))).unwrap();
    assert_eq!(w.shown().step, None, "the host has not begun");
    let revision = w.payments().revision;
    for step in [PrepareStep::Cloning, PrepareStep::Fetching] {
        assert!(w.begins(step.clone()));
        assert_eq!((w.shown().step, w.states()), (Some(step), vec![]));
    }
    assert!(w.begins(trying("make")));
    assert_eq!((w.shown().step, w.states()), (Some(trying("make")), vec![("make".into(), TryState::Trying)]));
    assert_eq!(w.payments().revision, revision, "nothing the person agreed to has changed");

    // Its result comes, and the next one begins.
    w.host(|c| looked(c, "payments", Looked { tried: vec![tried("make")], ..Looked::default() })).unwrap();
    assert!(w.begins(trying("make test")));
    let both = vec![("make".into(), TryState::Passed), ("make test".into(), TryState::Trying)];
    assert_eq!(w.states(), both);
    w.made_ready();
    // The end told nothing of the second.
    assert_eq!((w.shown().step, w.states()[1].1), (None, TryState::NotTried));
    assert!(!w.begins(PrepareStep::Fetching));
}

#[test]
fn nothing_is_tried_any_more_once_the_preparation_is_over() {
    let ends: [fn(&mut World, u32); 4] = [
        |w, _| {
            let e = w.take(is_prepare).unwrap();
            w.end(&e, EffectOutcome::Failed { reason: "No network".into() });
        },
        |w, _| {
            w.you(stop()).unwrap();
        },
        |w, id| {
            w.you(unplace(id)).unwrap();
        },
        // The host tells it again when it goes on.
        |w, _| w.host(|c| resume(c, false)),
    ];
    for (n, end) in ends.into_iter().enumerate() {
        let mut w = only_read(2);
        let id = w.ticket_there("Refund");
        w.approve_with(|t| t.build = Some("make".into())).unwrap();
        assert!(w.begins(trying("make")));
        end(&mut w, id);
        assert_eq!((w.shown().step, w.states()), (None, vec![("make".into(), TryState::NotTried)]), "end {n}");
    }
}
