//! Quick tasks and the workflow of a project ([`crate::engine::quick`]).

use super::super::quick::{build_failed, build_passed, forgotten, suite_at, used};
use super::*;

const NO_TEST: WorkSteps = WorkSteps { checks: true, commits: true, test: false };
const ONLY_COMMITS: WorkSteps = WorkSteps { checks: false, commits: true, test: false };

fn quick(title: &str) -> NewTask {
    NewTask { checks: vec![], way: Some(TaskWay::Quick), ..new_task(title) }
}

fn plain(title: &str) -> NewTask {
    NewTask { checks: vec![], ..new_task(title) }
}

fn fault() -> Fault {
    Fault {
        file: Some("src/orders.ts".into()),
        line: Some(11),
        text: Some("“total” is not defined".into()),
        code: Some("return total;".into()),
    }
}

impl World {
    /// The person makes a task.
    fn wish(&mut self, task: NewTask) -> u32 {
        self.you(FactoryAction::AddTask { task }).unwrap().unwrap().parse().unwrap()
    }

    fn steps(&mut self, steps: WorkSteps) {
        self.state.delegation.steps = steps;
    }

    fn as_host<R>(&mut self, f: impl FnOnce(&mut Change<'_>) -> R) -> R {
        self.change(&Actor::Host, None, |c| Ok(f(c))).unwrap()
    }

    /// Built once and waiting for the person's Keep.
    fn ready(&mut self) -> u32 {
        let id = self.wish(quick("Blue buttons"));
        self.start_all();
        self.hand_over(id, &["src/a.ts"], "").unwrap();
        id
    }

    fn suite_fails(&mut self) {
        self.merge_fails(Some(fault()), Some((3, 312)));
    }

    fn merge_fails(&mut self, fault: Option<Fault>, failed: Option<(u32, u32)>) {
        let e = self.take(|k| matches!(k, EffectKind::Integrate { .. })).expect("nothing to integrate");
        self.end(
            &e,
            EffectOutcome::Rejected {
                reason: "The suite fails".into(),
                proof: vec![proof("suite")],
                conflict: false,
                files: vec![],
                fault,
                failed,
            },
        );
    }

    fn does_not_build(&mut self, id: u32) -> bool {
        self.as_host(|c| build_failed(c, id, fault(), proof("build"))).unwrap()
    }

    fn options(&self) -> Vec<String> {
        self.decision().options.into_iter().map(|o| o.id).collect()
    }

    fn done_dropping(&mut self) {
        let e = self.take(|k| *k == EffectKind::DropWork).expect("nothing is dropped");
        self.end(&e, EffectOutcome::WorkDropped { tip: Some("tip".into()), saved: Some("saved".into()) });
    }

    fn undo_drop(&mut self) {
        let change = self.state.changes.last().unwrap().id.clone();
        self.you(FactoryAction::UndoChange { change }).unwrap();
    }

    fn card_of(&self, id: u32) -> Option<TaskCard> {
        let all = view::snapshot(&self.state, crate::kinds::built_in().remove(0), here(), self.state.alive_ms);
        all.cards.into_iter().chain(all.set_aside).find(|c| c.id == id)
    }

    fn notices(&self, what: &str) -> usize {
        self.effects.iter().filter(|e| matches!(&e.kind, EffectKind::Notify { title, .. } if title == what)).count()
    }
}

fn workspace() -> Workspace {
    Workspace {
        state: WorkspaceState::Ready,
        path: Some(ide_core::IpcPath("/copies/back".into())),
        branch: Some("factory/1".into()),
        note: None,
        running: None,
        on: None,
    }
}

#[test]
fn a_quick_task_is_built_looked_at_and_kept() {
    let mut w = World::new(1, 1);
    assert!(w.state.delegation.auto_land);
    let id = w.ready();
    assert_eq!(w.is(id), TaskState::NeedsYou);
    let d = w.decision();
    assert_eq!((d.question.as_str(), d.proof.len()), ("Blue buttons is ready. Keep it?", 0));
    assert_eq!(d.why.as_deref(), Some("One Builder built it. Nobody has tested it."));
    assert_eq!(w.options(), ["keep", "changes", "test", "drop"]);
    let card = w.card_of(id).unwrap();
    assert_eq!((card.line.as_str(), card.waits_in), ("", Some(TaskState::Building)));
    assert_eq!(card.quick, Some(QuickCard { tokens: 0.0, cap: 150_000.0, worked_ms: 0.0, suite: None }));
    let testers = |m: &&Message| m.deliveries.iter().any(|d| d.to.starts_with("Tester"));
    assert_eq!(w.state.messages.iter().filter(testers).count(), 0);

    w.answer("keep", None).unwrap();
    assert_eq!(w.card_of(id).unwrap().line, "Running the whole suite");
    w.as_host(|c| suite_at(c, id, Some(SuiteProgress { done: 211, total: Some(312) })));
    assert_eq!(w.card_of(id).unwrap().line, "Running the whole suite: 211 of 312");
    w.as_host(|c| suite_at(c, id, Some(SuiteProgress { done: 212, total: None })));
    assert_eq!(w.card_of(id).unwrap().line, "Running the whole suite: 212 so far");
    w.land(id);
    assert_eq!(w.is(id), TaskState::Done);
    assert_eq!(w.task(id).quick.as_ref().unwrap().suite, None);
    // Nothing of it reached the Lead.
    assert_eq!(told_lead(&w, ""), 0);
}

#[test]
fn it_starts_without_the_lead_and_with_testing_full() {
    let mut w = World::new(2, 1);
    let full = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(full, &["src/a.ts"], "").unwrap();
    assert_eq!(w.is(full), TaskState::Testing);
    w.you(FactoryAction::AskLead { text: "How is it going?".into(), about: None, proof: vec![] }).unwrap();
    w.state.member_mut("Lead").unwrap().state = MemberState::NotAnswering;
    let waits = w.wish(new_task("Sign out"));
    let id = w.wish(quick("Blue buttons"));
    assert_eq!((w.is(waits), w.is(id)), (TaskState::Planned, TaskState::Building));
}

#[test]
fn what_holds_every_task_holds_a_quick_one() {
    let mut w = World::new(2, 1);
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    let place = || vec!["src/pay/**".to_owned()];
    let first = w.wish(NewTask { may_touch: place(), ..quick("Blue buttons") });
    assert_eq!(w.is(first), TaskState::Planned);
    w.you(FactoryAction::Resume).unwrap();
    assert_eq!(w.is(first), TaskState::Building);
    // It changes the same files.
    let second = w.wish(NewTask { may_touch: place(), ..quick("Green buttons") });
    assert_eq!(w.is(second), TaskState::Planned);
}

#[test]
fn its_own_questions_hold_nothing_up_and_three_others_do() {
    let mut w = World::new(4, 1);
    for title in ["One", "Two", "Three"] {
        let id = w.wish(quick(title));
        w.start_all();
        w.hand_over(id, &["src/a.ts"], "").unwrap();
        assert_eq!(w.is(id), TaskState::NeedsYou);
    }
    assert_eq!((w.state.waiting().count(), policy::holding_starts(&w.state)), (3, 0));
    let next = w.wish(quick("Four"));
    assert_eq!(w.is(next), TaskState::Building);
    for n in 0..3 {
        let mut d = decide::blank(DecisionKind::Choice, None, format!("Question {n}?"));
        d.options = vec![decide::option("a", "A", "", true), decide::option("b", "B", "", false)];
        w.as_host(|c| decide::ask_anew(c, d));
    }
    let held = w.wish(quick("Five"));
    assert_eq!(w.is(held), TaskState::Planned);
}

#[test]
fn a_task_takes_the_steps_of_the_project() {
    let mut w = World::new(1, 1);
    let full = w.wish(plain("Receipts"));
    assert_eq!((w.task(full).work_steps, w.task(full).quick.is_some()), (WorkSteps::default(), false));
    w.steps(WorkSteps::QUICK);
    // What was made before keeps its own.
    assert_eq!(w.task(full).work_steps, WorkSteps::default());
    let yours = w.wish(plain("Blue buttons"));
    let leads = w.add(plain("Green buttons"));
    for id in [yours, leads] {
        assert!(w.task(id).work_steps.is_quick() && w.task(id).quick.is_some() && w.task(id).checks.is_empty());
    }
    // `way` goes before them.
    let checked = w.add(NewTask { way: Some(TaskWay::WithChecks), ..new_task("Refunds") });
    assert_eq!((w.task(checked).work_steps, w.task(checked).checks.len()), (WorkSteps::default(), 2));
    let refused = w.by("Lead", FactoryAction::AddTask { task: new_task("Vouchers") }).unwrap_err();
    assert!(refused.message.contains("with_checks"), "{}", refused.message);
    let answer = w.add(NewTask { findings: true, ..plain("Why is it slow?") });
    assert_eq!(w.task(answer).work_steps, WorkSteps::default());
}

#[test]
fn nothing_is_quick_where_it_lands_by_pull_request() {
    let mut w = World::new(1, 1);
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    let id = w.wish(quick("Blue buttons"));
    let landing = LandingMode::PullRequest { target: None };
    let delegation = Delegation { landing, ..w.state.delegation.clone() };
    let both = Delegation { steps: WorkSteps::QUICK, ..delegation.clone() };
    assert!(w.you(FactoryAction::SetDelegation { delegation: both }).is_err());
    let unsound = WorkSteps { checks: false, commits: true, test: true };
    let unsound = Delegation { steps: unsound, ..w.state.delegation.clone() };
    assert!(w.you(FactoryAction::SetDelegation { delegation: unsound }).is_err());
    w.you(FactoryAction::SetDelegation { delegation }).unwrap();
    // What had not started takes all steps, and the Lead is asked for its checks.
    assert_eq!((w.task(id).work_steps, w.task(id).quick.is_some()), (WorkSteps::default(), false));
    assert!(!w.task(id).checks_locked);
    assert_eq!(told_lead(&w, "before you write its checks"), 1);
    assert!(w.you(FactoryAction::AddTask { task: quick("Green buttons") }).is_err());
}

#[test]
fn the_lead_leaves_a_quick_task_to_the_person() {
    let mut w = World::new(1, 1);
    let id = w.ready();
    let member = "Builder-1".to_owned();
    let revision = w.task(id).card.revision;
    let checks = TaskChange { checks: Some(vec!["It is blue".into()]), ..Default::default() };
    for action in [
        FactoryAction::EditTask { task: id, revision, change: checks },
        FactoryAction::AddCriterion { task: id, text: "It is blue".into(), message: None },
        FactoryAction::Assign { task: id, member },
        FactoryAction::Land { task: id },
    ] {
        assert_eq!(w.by("Lead", action).unwrap_err().kind, ErrorKind::PermissionDenied);
    }
    let words = TaskChange { goal: Some("Every button is blue".into()), ..Default::default() };
    let refused = w.by("Lead", FactoryAction::EditTask { task: id, revision, change: words });
    assert!(refused.unwrap_err().message.contains("has started"), "as for any other task");
}

#[test]
fn a_failed_suite_lands_nothing_until_it_is_kept_again() {
    let mut w = World::new(1, 1);
    let id = w.ready();
    w.answer("keep", None).unwrap();
    w.suite_fails();
    let d = w.decision();
    assert_eq!(d.question, "3 of 312 tests fail with it in main. What now?");
    assert_eq!((d.why.as_deref(), d.fault.clone()), (Some("Nothing has landed."), Some(fault())));
    assert_eq!(w.options(), ["changes", "test", "drop"]);
    assert_eq!(w.card_of(id).unwrap().line, "3 tests fail with it in main. Nothing landed.");
    assert_eq!((w.task(id).candidate().unwrap().state, w.state.versions.len()), (CandidateState::Returned, 0));
    let kept = w.state.decisions.iter().find(|d| d.id.starts_with("result-")).unwrap();
    assert_eq!((kept.state, kept.answer.as_deref()), (DecisionState::Withdrawn, None));
    assert_eq!(told_lead(&w, ""), 0);
    w.tick(60_000.0);
    assert!(w.take(|k| matches!(k, EffectKind::Integrate { .. })).is_none());

    w.answer("changes", Some("Keep the total")).unwrap();
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    let words = w.state.messages.iter().rfind(|m| m.text.contains("Keep the total") && !m.deliveries.is_empty());
    assert!(words.unwrap().text.contains("`src/orders.ts` line 12"), "the failure goes along");
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    assert!(w.take(|k| matches!(k, EffectKind::Integrate { .. })).is_none());
    w.answer("keep", None).unwrap();
    w.land(id);
    assert_eq!((w.is(id), w.state.versions.len()), (TaskState::Done, 1));
}

#[test]
fn a_failure_without_a_place_keeps_its_reason() {
    for fault in [None, Some(Fault::default())] {
        let mut w = World::new(1, 1);
        w.ready();
        w.answer("keep", None).unwrap();
        w.merge_fails(fault, None);
        let d = w.decision();
        assert_eq!((d.why.as_deref(), d.fault), (Some("Nothing has landed. The suite fails."), None));
    }
    let mut w = World::new(1, 1);
    let id = w.wish(quick("Blue buttons"));
    w.start_all();
    for _ in 0..2 {
        w.as_host(|c| build_failed(c, id, Fault::default(), proof("build"))).unwrap();
    }
    let d = w.decision();
    assert_eq!((d.fault, d.proof.len()), (None, 1));
}

#[test]
fn its_time_is_the_time_its_builder_worked() {
    let mut w = World::new(1, 1);
    let id = w.wish(quick("Blue buttons"));
    let turn = |started_ms: f64, ended_ms: Option<f64>| TurnUse {
        number: 1,
        started_ms,
        ended_ms,
        state: TaskState::Building,
        again: false,
        tokens: None,
        cost_usd: None,
        model_ms: 0.0,
        tool_ms: 0.0,
        wait_ms: 0.0,
        tools: vec![],
        calls: vec![],
        left_out: 0,
    };
    let by = |role: Role, turns: Vec<TurnUse>| SessionUse {
        session: format!("{role:?} {}", turns[0].started_ms),
        member: "Builder 1".into(),
        role,
        provider: "claude".into(),
        model: None,
        turns,
        context: None,
        loaded: vec![],
    };
    let mut shows = |state: TaskState, since_ms: f64, uses: Vec<SessionUse>| {
        let t = w.state.tasks.get_mut(&id).unwrap();
        (t.card.state, t.card.since_ms, t.uses) = (state, since_ms, uses);
        // As it is after a restart.
        let kept = serde_json::to_string(&w.state.tasks[&id]).unwrap();
        w.state.tasks.insert(id, serde_json::from_str(&kept).unwrap());
        w.card_of(id).unwrap().quick.unwrap().worked_ms
    };
    let first = || by(Role::Builder, vec![turn(100.0, Some(400.0))]);
    let (ready, building) = (TaskState::NeedsYou, TaskState::Building);
    // How long it waits for the person doesn't count.
    assert_eq!(shows(ready, 400.0, vec![first()]), 300.0);
    // The turn that handed it over has not ended yet.
    assert_eq!(shows(ready, 350.0, vec![by(Role::Builder, vec![turn(100.0, None)])]), 250.0);
    // The second round: what runs now is told by the card's own time.
    let second = |ended| by(Role::Builder, vec![turn(1000.0, ended)]);
    assert_eq!(shows(building, 1000.0, vec![first(), second(None)]), 300.0);
    assert_eq!(shows(ready, 1200.0, vec![first(), second(Some(1200.0))]), 500.0);
    // The app was closed in the first turn, and nobody else's turns count.
    let cut = by(Role::Builder, vec![turn(100.0, None)]);
    let lead = by(Role::Lead, vec![turn(500.0, Some(900.0))]);
    assert_eq!(shows(ready, 1200.0, vec![cut, lead, second(Some(1200.0))]), 200.0);
}

#[test]
fn it_asks_once_at_the_cap() {
    let mut w = World::new(1, 1);
    let id = w.wish(quick("Blue buttons"));
    w.start_all();
    w.as_host(|c| used(c, id, 149_000.0));
    // A lower count changes nothing.
    w.as_host(|c| used(c, id, 20_000.0));
    assert_eq!((w.is(id), w.task(id).quick.as_ref().unwrap().tokens), (TaskState::Building, 149_000.0));
    w.as_host(|c| used(c, id, 151_000.0));
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::NeedsYou, None));
    assert!(w.effects.iter().any(|e| e.kind == EffectKind::EndTurn { member: "Builder-1".into() }));
    w.as_host(|c| used(c, id, 152_000.0));
    assert_eq!(w.state.waiting().count(), 1);
    assert_eq!(w.decision().question, "It has used about 150k tokens. Go on?");
    assert_eq!(w.options(), ["goOn", "test", "drop"]);
    assert_eq!(w.card_of(id).unwrap().line, "Stopped at about 150k tokens");

    w.answer("goOn", None).unwrap();
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    assert_eq!(w.card_of(id).unwrap().quick.unwrap().cap, 300_000.0);
    w.start_all();
    w.as_host(|c| used(c, id, 299_000.0));
    assert_eq!(w.is(id), TaskState::Building);
    w.as_host(|c| used(c, id, 300_000.0));
    assert_eq!(w.decision().question, "It has used about 300k tokens. Go on?");
    assert_eq!(told_lead(&w, ""), 0);
}

#[test]
fn going_on_far_past_the_cap_does_not_ask_again_at_once() {
    let mut w = World::new(1, 1);
    let id = w.wish(quick("Blue buttons"));
    w.start_all();
    w.as_host(|c| used(c, id, 400_000.0));
    w.answer("goOn", None).unwrap();
    assert_eq!(w.card_of(id).unwrap().quick.unwrap().cap, 550_000.0);
    w.start_all();
    w.as_host(|c| used(c, id, 401_000.0));
    assert_eq!(w.is(id), TaskState::Building);
}

#[test]
fn what_is_ready_is_not_asked_about_its_tokens() {
    let mut w = World::new(1, 1);
    let id = w.ready();
    w.as_host(|c| used(c, id, 900_000.0));
    assert_eq!((w.state.waiting().count(), w.is(id)), (1, TaskState::NeedsYou));
    assert!(w.decision().id.starts_with("result-"));
}

#[test]
fn the_second_failed_build_asks_the_person() {
    let mut w = World::new(1, 1);
    let id = w.wish(quick("Blue buttons"));
    w.start_all();
    assert!(!w.does_not_build(id));
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0));
    w.as_host(|c| build_passed(c, id));
    assert!(!w.does_not_build(id), "it built in between");
    assert!(w.does_not_build(id));
    let d = w.decision();
    assert_eq!((d.question.as_str(), d.fault, d.proof.len()), ("It does not build. Try again?", Some(fault()), 1));
    assert_eq!(w.options(), ["retry", "changes", "drop"]);
    assert_eq!(w.card_of(id).unwrap().line, "The build fails after 2 tries");
    // One more failure asks again.
    w.answer("retry", None).unwrap();
    w.start_all();
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    assert!(w.does_not_build(id));
    assert_eq!(w.state.waiting().count(), 1);
    // Other words are a new beginning.
    w.answer("changes", Some("Leave the total out")).unwrap();
    w.start_all();
    assert!(!w.does_not_build(id));
}

#[test]
fn test_it_properly_waits_for_the_checks_of_what_is_built() {
    let mut w = World::new(1, 1);
    let id = w.ready();
    w.answer("test", None).unwrap();
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Testing, 0));
    assert_eq!((w.task(id).work_steps, w.task(id).quick.is_some()), (WorkSteps::default(), false));
    assert_eq!(w.card_of(id).unwrap().line, "Writing its checks from what is built");
    assert_eq!(told_lead(&w, "tested properly"), 1);
    w.start_all();
    assert_eq!(w.task(id).holder(), None, "no Tester before there are checks");
    let change = TaskChange { checks: Some(vec!["The buttons are blue".into()]), ..Default::default() };
    let revision = w.task(id).card.revision;
    w.by("Lead", FactoryAction::EditTask { task: id, revision, change }).unwrap();
    assert!(w.task(id).checks_locked && w.task(id).card.hold.is_none());
    w.start_all();
    assert_eq!(w.task(id).holder(), Some("Tester-1"));
    w.report(id, &[]).unwrap();
    w.land(id);
    assert_eq!(w.is(id), TaskState::Done);
}

#[test]
fn half_done_work_goes_on_once_its_checks_are_there() {
    for by_suite in [true, false] {
        let mut w = World::new(1, 1);
        let id = if by_suite {
            let id = w.ready();
            w.answer("keep", None).unwrap();
            w.suite_fails();
            id
        } else {
            let id = w.wish(quick("Blue buttons"));
            w.start_all();
            w.as_host(|c| used(c, id, 150_000.0));
            id
        };
        w.answer("test", None).unwrap();
        w.start_all();
        assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, None));
        assert_eq!(told_lead(&w, "tested properly"), 1);
        w.by("Lead", FactoryAction::AddCriterion { task: id, text: "It is blue".into(), message: None }).unwrap();
        assert_eq!(w.task(id).holder(), Some("Builder-1"));
        w.start_all();
        w.hand_over(id, &["src/a.ts"], "").unwrap();
        assert_eq!(w.is(id), TaskState::Testing);
    }
}

#[test]
fn a_dropped_task_is_gone_and_can_come_back() {
    let mut w = World::new(1, 1);
    let id = w.ready();
    w.answer("drop", None).unwrap();
    assert!(w.card_of(id).is_none());
    assert!(w.state.changes.is_empty(), "it is said once the folder is gone");
    w.done_dropping();
    let change = w.state.changes.last().unwrap();
    assert_eq!((change.what.as_str(), change.undoable), ("Dropped #1 “Blue buttons”", true));
    assert_eq!(w.task(id).workspace.state, WorkspaceState::None);
    // Nothing else brings it back, and its name is free.
    assert!(w.you(FactoryAction::TakeBack { task: id }).is_err());
    w.tick(60_000.0);
    assert!(w.card_of(id).is_none());

    w.undo_drop();
    assert!(w.card_of(id).is_none(), "not before its folder is there");
    let e = w.take(|k| *k == EffectKind::BringWorkBack).unwrap();
    w.end(&e, EffectOutcome::Workspace { workspace: workspace() });
    assert_eq!((w.is(id), w.task(id).workspace.clone()), (TaskState::NeedsYou, workspace()));
    assert!(w.decision().id.starts_with("result-"));
    w.answer("keep", None).unwrap();
    w.land(id);
    assert_eq!(w.is(id), TaskState::Done);
}

#[test]
fn a_drop_that_fails_changes_nothing() {
    let mut w = World::new(1, 1);
    let id = w.wish(quick("Blue buttons"));
    w.start_all();
    w.as_host(|c| used(c, id, 150_000.0));
    let asked = w.decision().id;
    w.answer("drop", None).unwrap();
    let e = w.take(|k| *k == EffectKind::DropWork).unwrap();
    w.end(&e, EffectOutcome::Failed { reason: "The folder is in use".into() });
    assert_eq!((w.is(id), w.decision().id), (TaskState::NeedsYou, asked));
    assert_eq!((w.notices("Blue buttons is not dropped."), w.state.changes.len()), (1, 0));
    assert!(w.card_of(id).is_some());
}

#[test]
fn an_undo_that_fails_can_be_tried_again_until_the_cleanup() {
    let mut w = World::new(1, 1);
    let id = w.ready();
    w.answer("drop", None).unwrap();
    w.done_dropping();
    w.undo_drop();
    let e = w.take(|k| *k == EffectKind::BringWorkBack).unwrap();
    w.end(&e, EffectOutcome::Failed { reason: "The disk is full".into() });
    assert!(w.card_of(id).is_none());
    assert_eq!(w.notices("Blue buttons could not be brought back."), 1);
    let change = w.state.changes.last().unwrap();
    assert!(change.undoable && !change.undone);
    w.undo_drop();
    assert!(w.take(|k| *k == EffectKind::BringWorkBack).is_some());

    let id = {
        w = World::new(1, 1);
        w.ready()
    };
    w.answer("drop", None).unwrap();
    w.done_dropping();
    w.as_host(|c| forgotten(c, &[id]));
    let change = w.state.changes.last().unwrap().clone();
    assert!(!change.undoable);
    assert!(w.you(FactoryAction::UndoChange { change: change.id }).is_err());
}

#[test]
fn each_mix_of_steps_ends_with_the_person_or_a_tester() {
    for steps in [WorkSteps::default(), NO_TEST, ONLY_COMMITS, WorkSteps::QUICK] {
        let mut w = World::new(1, 1);
        w.steps(steps);
        let id = w.wish(plain("Blue buttons"));
        assert_eq!(told_lead(&w, "before you write its checks"), usize::from(steps.checks), "{steps:?}");
        if steps.checks {
            assert_eq!(w.is(id), TaskState::Planned);
            w.by("Lead", FactoryAction::AddCriterion { task: id, text: "It is blue".into(), message: None }).unwrap();
        }
        assert_eq!(w.is(id), TaskState::Building, "{steps:?}");
        w.start_all();
        w.hand_over(id, &["src/a.ts"], "").unwrap();
        if steps.test {
            assert_eq!(w.is(id), TaskState::Testing);
            continue;
        }
        assert_eq!(w.is(id), TaskState::NeedsYou, "{steps:?}");
        if !steps.is_quick() {
            assert_eq!(w.decision().why.as_deref(), Some("Nobody has tested it."));
            assert_eq!(w.options(), ["keep", "changes", "stop"]);
        }
        w.answer("keep", None).unwrap();
        w.land(id);
        assert_eq!(w.is(id), TaskState::Done);
    }
}

#[test]
fn an_older_record_stays_as_it_was() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let mut record = serde_json::to_value(&w.state).unwrap();
    record["delegation"].as_object_mut().unwrap().remove("steps");
    record["limits"].as_object_mut().unwrap().remove("quickTokens");
    let task = record["tasks"][id.to_string()].as_object_mut().unwrap();
    task.remove("workSteps");
    task.remove("quick");
    let read: State = serde_json::from_value(record).unwrap();
    assert_eq!(read, w.state);
}

#[test]
fn the_lead_plans_on_after_its_own_quick_tasks_and_not_after_the_persons() {
    for (by_person, chooses, asked) in [(false, false, 2), (true, false, 1), (false, true, 1)] {
        let mut w = planned(1, &["Booking", "Paying"]);
        w.tick(1.0);
        let read = |w: &mut World| {
            for d in w.state.messages.iter_mut().flat_map(|m| &mut m.deliveries) {
                d.state = DeliveryState::ForInformation;
            }
        };
        assert_eq!(told_lead(&w, "Nothing is planned or being built"), 1);
        read(&mut w);
        let id = if by_person { w.wish(quick("Booking")) } else { w.add(quick("Booking")) };
        if chooses {
            w.state.book.person_chooses = Some(Default::default());
        }
        w.start_all();
        w.hand_over(id, &["src/a.ts"], "").unwrap();
        w.answer("keep", None).unwrap();
        read(&mut w);
        w.land(id);
        assert_eq!(w.is(id), TaskState::Done);
        assert_eq!(told_lead(&w, "Nothing is planned or being built"), asked, "{by_person} {chooses}");
    }
}

#[test]
fn a_quick_task_of_the_person_stops_the_closing_of_the_goal() {
    let mut w = planned(1, &["Booking"]);
    w.tick(1.0);
    w.state.book.closing = Some(Default::default());
    w.wish(quick("Blue buttons"));
    // The Lead is asked for the goal again once it has landed.
    assert!(w.state.book.closing.is_none() && w.state.book.fed.is_none());
}
