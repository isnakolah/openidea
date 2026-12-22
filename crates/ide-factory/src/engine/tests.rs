use super::*;
use crate::change::{CandidateFacts, FileChange, KeptProof};
use crate::setup::default_team;
use ide_core::error::ErrorKind;
use std::collections::HashMap;
use std::sync::Arc;

/// An active project with a Lead and a number of Builders and Testers.
pub(crate) fn project(builders: u32, testers: u32) -> State {
    let mut state = State::new("p", "Bookings", "web");
    state.limits.builders = builders;
    state.limits.testers = testers;
    state.delegation.may_change = vec!["**".into()];
    state.team = default_team().into_iter().filter(|r| r.role <= Role::Tester).collect();
    for r in &mut state.team {
        r.count = match r.role {
            Role::Builder => builders,
            Role::Tester => testers,
            _ => 1,
        };
        r.tools.clear();
    }
    state.members = members_of(&state.team, &state.limits);
    state
}

pub(crate) fn lead() -> Actor {
    Actor::Member { name: "Lead".into(), role: Role::Lead }
}

pub(crate) fn member(state: &State, name: &str) -> Actor {
    Actor::Member { name: name.into(), role: state.member(name).unwrap().role }
}

pub(crate) fn new_task(title: &str) -> NewTask {
    NewTask {
        title: title.into(),
        goal: format!("{title} works"),
        size: TaskSize::Small,
        priority: TaskPriority::Normal,
        checks: vec!["It opens".into(), "It saves".into()],
        includes: vec![],
        excludes: vec![],
        may_touch: vec![],
        after: vec![],
        parent: None,
        from_message: None,
        findings: false,
    }
}

pub(crate) fn facts(commit: &str, files: &[&str]) -> CandidateFacts {
    CandidateFacts {
        commit: commit.into(),
        base: "base".into(),
        branch: "factory/work".into(),
        files: files.iter().map(|p| FileChange { path: (*p).into(), old_path: None, added: 3, removed: 1 }).collect(),
        uncommitted: vec![],
    }
}

pub(crate) fn proof(digest: &str) -> Proof {
    Proof {
        digest: digest.into(),
        kind: ProofKind::Log,
        title: "Run".into(),
        detail: None,
        moment_ms: None,
        bytes: 1.0,
        available: true,
    }
}

pub(crate) fn landing(commit: &str, at_ms: f64) -> Landing {
    Landing {
        version: 0,
        commit: commit.into(),
        branch: "main".into(),
        at_ms,
        candidate: String::new(),
        rechecked: 2,
        suite_passed: None,
        suite_total: None,
        unsteady: vec![],
        recovery_kept: true,
    }
}

/// The engine with a host that does what is asked when it is told to.
struct World {
    state: State,
    now: f64,
    effects: Vec<Effect>,
    proof: HashMap<String, KeptProof>,
    count: u32,
}

impl World {
    fn new(builders: u32, testers: u32) -> Self {
        Self { state: project(builders, testers), now: 1e12, effects: vec![], proof: HashMap::new(), count: 0 }
    }

    fn change<R>(
        &mut self,
        actor: &Actor,
        facts: Option<CandidateFacts>,
        f: impl FnOnce(&mut Change<'_>) -> IdeResult<R>,
    ) -> IdeResult<R> {
        self.now += 1000.0;
        let mut after = self.state.clone();
        let mut c = Change::new(&mut after, actor, self.now);
        c.proof = Arc::new(self.proof.clone());
        c.open.clone_from(&self.effects);
        c.facts = facts;
        let result = f(&mut c)?;
        settle(&mut c);
        let (effects, dropped) = (std::mem::take(&mut c.effects), std::mem::take(&mut c.dropped));
        self.effects.retain(|e| !dropped.contains(&e.id));
        for (task, kind) in effects {
            self.count += 1;
            self.effects.push(Effect {
                id: format!("e{}", self.count),
                kind,
                task,
                at_ms: self.now,
                attempts: 0,
                started_ms: None,
                interrupted: false,
                due_ms: 0.0,
            });
        }
        self.state = after;
        check(&self.state);
        // Settling again finds nothing to do.
        let mut again = self.state.clone();
        let host = Actor::Host;
        let mut c = Change::new(&mut again, &host, self.now);
        c.open.clone_from(&self.effects);
        settle(&mut c);
        assert!(c.effects.is_empty(), "settling again caused {:?}", c.effects);
        assert_eq!(again, self.state, "settling again changed something");
        Ok(result)
    }

    fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<Option<String>> {
        policy::check(&self.state, actor, &action)?;
        self.change(actor, None, |c| {
            apply(c, action)?;
            Ok(c.made.clone())
        })
    }

    fn by(&mut self, name: &str, action: FactoryAction) -> IdeResult<Option<String>> {
        let actor = member(&self.state, name);
        self.act(&actor, action)
    }

    fn you(&mut self, action: FactoryAction) -> IdeResult<Option<String>> {
        self.act(&Actor::Person, action)
    }

    fn add(&mut self, task: NewTask) -> u32 {
        self.by("Lead", FactoryAction::AddTask { task }).unwrap().unwrap().parse().unwrap()
    }

    fn task(&self, id: u32) -> &TaskRecord {
        &self.state.tasks[&id]
    }

    fn is(&self, id: u32) -> TaskState {
        self.task(id).card.state
    }

    fn take(&mut self, like: impl Fn(&EffectKind) -> bool) -> Option<Effect> {
        let at = self.effects.iter().position(|e| like(&e.kind))?;
        Some(self.effects.remove(at))
    }

    fn end(&mut self, effect: &Effect, outcome: EffectOutcome) {
        let gave_up = matches!(outcome, EffectOutcome::Failed { .. });
        self.change(&Actor::Host, None, |c| super::outcome(c, effect, outcome, gave_up)).unwrap();
    }

    /// The host starts everyone who is to be started and forgets the rest.
    fn start_all(&mut self) {
        while let Some(e) = self.take(|k| matches!(k, EffectKind::StartWork { .. })) {
            let EffectKind::StartWork { member } = e.kind.clone() else { unreachable!() };
            let session = format!("s-{member}");
            self.end(&e, EffectOutcome::Started { member, session, worktree: None, branch: None });
        }
        self.effects.retain(|e| matches!(e.kind, EffectKind::Integrate { .. } | EffectKind::RestoreVersion { .. }));
    }

    fn hand_over(&mut self, id: u32, files: &[&str], note: &str) -> IdeResult<()> {
        let builder = self.task(id).holder().unwrap().to_owned();
        self.count += 1;
        let facts = facts(&format!("commit{}", self.count), files);
        let actor = member(&self.state, &builder);
        let action = FactoryAction::Handover { task: id, note: note.into() };
        policy::check(&self.state, &actor, &action)?;
        self.change(&actor, Some(facts), |c| apply(c, action))
    }

    fn keep(&mut self) -> Proof {
        self.count += 1;
        self.now += 1000.0;
        let digest = format!("d{}", self.count);
        self.proof.insert(digest.clone(), KeptProof { mime: "text/plain".into(), bytes: 1.0, at_ms: self.now });
        proof(&digest)
    }

    fn report(&mut self, id: u32, failed: &[usize]) -> IdeResult<()> {
        let tester = self.task(id).holder().unwrap().to_owned();
        let run = self.keep();
        let candidate = self.task(id).candidate().unwrap().letter.clone();
        let results = self
            .task(id)
            .checks
            .iter()
            .enumerate()
            .map(|(i, k)| CheckResult {
                check: k.id.clone(),
                state: if failed.contains(&i) { CheckState::Failed } else { CheckState::Passed },
                note: failed.contains(&i).then(|| "It broke".into()),
                expected: Some("It holds".into()),
                proof: vec![run.clone()],
            })
            .collect();
        self.by(&tester, FactoryAction::Report { task: id, candidate, results, note: String::new() }).map(drop)
    }

    fn land(&mut self, id: u32) {
        let e = self.take(|k| matches!(k, EffectKind::Integrate { .. })).expect("nothing to integrate");
        assert_eq!(e.task, Some(id));
        self.count += 1;
        let landing = landing(&format!("landed{}", self.count), self.now);
        self.end(&e, EffectOutcome::Integrated { landing });
    }

    fn build(&mut self, id: u32) {
        self.start_all();
        self.hand_over(id, &["src/a.ts"], "").unwrap();
        self.start_all();
        self.report(id, &[]).unwrap();
        if self.is(id) == TaskState::Testing {
            self.land(id);
        }
        self.start_all();
    }

    fn decision(&self) -> Decision {
        self.state.waiting().next().expect("no decision waits").clone()
    }

    fn answer(&mut self, option: &str, note: Option<&str>) -> IdeResult<Option<String>> {
        let d = self.decision();
        let note = note.map(Into::into);
        self.you(FactoryAction::Decide { decision: d.id, revision: d.revision, option: option.into(), note })
    }

    fn tick(&mut self, later: f64) {
        self.now += later;
        self.change(&Actor::Host, None, |c| {
            super::tick(c);
            Ok(())
        })
        .unwrap();
    }
}

/// What holds for every record, whatever happened.
pub(crate) fn check(state: &State) {
    let mut working = BTreeSet::new();
    for m in &state.members {
        if let Some(task) = m.task {
            assert_ne!(m.state, MemberState::Gone, "{} left and still works", m.name);
            assert!(working.insert(task), "two members work on #{task}");
            assert_eq!(state.tasks[&task].holder(), Some(m.name.as_str()), "#{task} is not {}'s", m.name);
        }
    }
    for t in state.tasks.values() {
        let id = t.card.id;
        if let Some(holder) = t.holder() {
            assert!(
                matches!(t.card.state, TaskState::Building | TaskState::Testing),
                "#{id} is held in {:?}",
                t.card.state
            );
            if t.card.state == TaskState::Testing {
                assert!(t.candidates.iter().all(|c| c.by != holder), "{holder} tests its own work in #{id}");
            }
        }
        if t.card.state == TaskState::NeedsYou {
            assert!(
                t.card.hold.is_some() || state.waiting().any(|d| d.task == Some(id)),
                "#{id} waits for the person without a question"
            );
        }
        for k in t.checks.iter().filter(|k| k.state == CheckState::Passed) {
            assert!(!k.proof.is_empty() || t.finds && k.note.is_some(), "#{id}: “{}” passed without proof", k.text);
        }
        if t.started_ms.is_some() {
            assert!(t.checks_locked, "#{id} started with open checks");
        }
        for l in t.links.iter().filter(|l| !l.removed) {
            let other = &state.tasks[&l.task.unwrap()];
            assert!(other.links.iter().any(|o| o.id == l.id && o.task == Some(id)), "a link of #{id} has one end");
        }
    }
    let numbers: Vec<u32> = state.versions.iter().map(|v| v.number).collect();
    assert_eq!(numbers, (1..=numbers.len() as u32).collect::<Vec<_>>());
    assert_eq!(state.versions.iter().filter(|v| v.current).count(), usize::from(!numbers.is_empty()));
    for d in state.decisions.iter().filter(|d| d.state == DecisionState::Waiting) {
        assert!(d.options.len() >= 2, "{} can't be answered", d.question);
    }
    // Whatever the record holds can be shown.
    let host = FactoryHost {
        kind: HostKind::ThisComputer,
        name: "here".into(),
        connected: true,
        as_of_ms: 0.0,
        enforces_limits: false,
        note: None,
        uncontained: None,
    };
    let shown = view::snapshot(state, crate::kinds::built_in().remove(0), host, state.alive_ms);
    assert_eq!(shown.cards.len(), state.tasks.values().filter(|t| !t.is_aside()).count());
    let waiting = shown.decisions.iter().filter(|d| d.state == DecisionState::Waiting).count();
    assert_eq!(waiting, state.waiting().count());
    for id in state.tasks.keys() {
        view::task(state, *id).unwrap();
    }
}

fn text(task: u32, text: &str) -> FactoryAction {
    FactoryAction::Post { task: Some(task), text: text.into(), reply_to: None, proof: vec![], pin: None }
}

#[test]
fn a_task_goes_from_planned_to_a_version() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    assert_eq!(w.is(id), TaskState::Building);
    assert_eq!(w.task(id).holder(), Some("Builder-1"));
    assert!(w.effects.iter().any(|e| e.kind == EffectKind::StartWork { member: "Builder-1".into() }));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "The form is there").unwrap();
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Testing, Some("Tester-1")));
    w.start_all();
    w.report(id, &[]).unwrap();
    // Tested is not done: it lands when the merged result has passed as well.
    assert_eq!(w.is(id), TaskState::Testing);
    assert!(w.state.versions.is_empty());
    w.land(id);
    assert_eq!((w.is(id), w.task(id).card.version), (TaskState::Done, Some(1)));
    assert_eq!(w.task(id).card.people, ["Builder-1", "Tester-1"]);
    assert_eq!(w.state.waiting().count(), 0);
    assert!(w.state.messages.iter().flat_map(|m| &m.deliveries).all(|d| d.state != DeliveryState::Queued));
}

#[test]
fn a_landing_that_is_told_twice_makes_one_version() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
    for _ in 0..2 {
        w.end(&e, EffectOutcome::Integrated { landing: landing("same", w.now) });
    }
    assert_eq!(w.state.versions.len(), 1);
}

#[test]
fn only_recorded_proof_of_this_candidate_passes_a_check() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let early = w.keep();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let result =
        |proof: Vec<Proof>, state| CheckResult { check: "c1".into(), state, note: None, expected: None, proof };
    let report = |candidate: &str, results| FactoryAction::Report {
        task: id,
        candidate: candidate.into(),
        results,
        note: String::new(),
    };
    let fresh = w.keep();
    for (action, why) in [
        (report("A", vec![result(vec![], CheckState::Passed)]), "without a recorded run"),
        (report("A", vec![result(vec![proof("made-up")], CheckState::Passed)]), "not a file the factory recorded"),
        (report("A", vec![result(vec![early], CheckState::Passed)]), "before candidate A existed"),
        (report("B", vec![result(vec![fresh.clone()], CheckState::Passed)]), "replaced by A"),
        (report("A", vec![result(vec![], CheckState::Failed)]), "Say what went wrong"),
    ] {
        let error = w.by("Tester-1", action).unwrap_err();
        assert!(error.message.contains(why), "{}", error.message);
    }
    assert!(w.by("Builder-1", report("A", vec![result(vec![fresh], CheckState::Passed)])).is_err());
    assert!(w.task(id).checks.iter().all(|k| k.state == CheckState::NotRun));
}

#[test]
fn a_failed_check_goes_back_by_name_and_twice_to_the_lead() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[1]).unwrap();
    assert_eq!((w.is(id), w.task(id).holder(), w.task(id).card.returns), (TaskState::Building, Some("Builder-1"), 1));
    let expected: Vec<Option<&str>> = w.task(id).checks.iter().map(|k| k.expected.as_deref()).collect();
    assert_eq!(expected, [None, Some("It holds")], "only a failure differs from what was expected");
    let back = w.state.messages.iter().rev().find(|m| m.kind == MessageKind::Result).unwrap();
    assert!(back.deliveries.iter().any(|d| d.member.as_deref() == Some("Builder-1")
        && d.reason.as_deref().is_some_and(|r| r.contains("It saves") && !r.contains("It opens"))));

    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    let b = w.task(id).candidate().unwrap();
    assert_eq!((b.letter.as_str(), b.base.as_str()), ("B", "base"));
    assert!(w.task(id).checks.iter().all(|k| k.expected.is_none()));
    w.start_all();
    w.report(id, &[1]).unwrap();
    // Nobody tries a third time before the Lead has looked.
    assert_eq!(w.task(id).holder(), None);
    assert!(w.effects.iter().any(|e| matches!(&e.kind, EffectKind::Wake { member, .. } if member == "Lead")));
    assert_eq!(w.state.waiting().count(), 0);
    w.by("Lead", FactoryAction::Assign { task: id, member: "Builder-1".into() }).unwrap();
    assert_eq!(w.task(id).holder(), Some("Builder-1"));
    for _ in 0..2 {
        w.start_all();
        w.hand_over(id, &["src/a.ts"], "").unwrap();
        w.start_all();
        w.report(id, &[0]).unwrap();
    }
    assert_eq!(w.is(id), TaskState::NeedsYou);
    assert_eq!(w.decision().kind, DecisionKind::Stuck);
    w.answer("retry", None).unwrap();
    assert_eq!((w.is(id), w.task(id).attempts), (TaskState::Building, 0));
}

#[test]
fn three_waiting_decisions_stop_new_starts_and_nothing_else() {
    let mut w = World::new(1, 1);
    let first = w.add(new_task("First"));
    w.start_all();
    for i in 0..3 {
        let decision = NewDecision {
            kind: DecisionKind::Plan,
            task: None,
            question: format!("Question {i}?"),
            recommendation: None,
            why: None,
            impact: vec![],
            options: vec![],
            diff: None,
            blocks: vec![],
        };
        w.by("Lead", FactoryAction::AskPerson { decision }).unwrap();
    }
    let second = w.add(new_task("Second"));
    w.build(first);
    assert_eq!((w.is(first), w.is(second)), (TaskState::Done, TaskState::Planned));
    assert_eq!(w.task(second).card.hold.as_ref().unwrap().reason, HoldReason::Decision);
    assert!(w.task(second).card.next);
    w.answer("allow", None).unwrap();
    assert_eq!(w.is(second), TaskState::Building);
}

#[test]
fn what_the_lead_decides_is_a_record_and_never_a_question() {
    let mut w = World::new(1, 1);
    for i in 0..6 {
        w.add(new_task(&format!("Task {i}")));
    }
    w.by(
        "Lead",
        FactoryAction::RecordChange {
            task: None,
            what: "Use one form".into(),
            why: "Less to learn".into(),
            would_ask: None,
        },
    )
    .unwrap();
    assert_eq!(w.state.waiting().count(), 0);
    assert!(starts_held(&w.state).is_none());
    let choice = NewDecision {
        kind: DecisionKind::Choice,
        task: None,
        question: "Blue or green?".into(),
        recommendation: None,
        why: None,
        impact: vec![],
        options: vec![],
        diff: None,
        blocks: vec![],
    };
    assert_eq!(
        w.by("Lead", FactoryAction::AskPerson { decision: choice }).unwrap_err().kind,
        ErrorKind::PermissionDenied
    );
}

#[test]
fn a_result_only_a_person_can_judge_waits_for_them() {
    let mut w = World::new(1, 1);
    let ids: Vec<u32> = ["Drag", "Colours", "Sound"].iter().map(|t| w.add(new_task(t))).collect();
    for id in &ids {
        w.state.tasks.get_mut(id).unwrap().person_judges = vec!["Does it feel right?".into()];
    }
    for id in &ids {
        w.build(*id);
        assert_eq!(w.is(*id), TaskState::NeedsYou);
        assert!(view::line(&w.state, w.task(*id)).contains("Does it feel right?"));
        assert_eq!(w.by("Lead", FactoryAction::Land { task: *id }).unwrap_err().kind, ErrorKind::PermissionDenied);
        match *id {
            1 => {
                w.answer("keep", None).unwrap();
                w.land(1);
                assert_eq!(w.is(1), TaskState::Done);
                w.start_all();
            }
            2 => {
                assert!(w.answer("changes", None).is_err());
                w.answer("changes", Some("Softer blue")).unwrap();
                assert_eq!((w.is(2), w.task(2).rounds.len()), (TaskState::Building, 2));
                assert_eq!(w.task(2).rounds[1].asked, ["Softer blue"]);
                w.build(2);
                w.answer("keep", None).unwrap();
                w.land(2);
                w.start_all();
            }
            _ => {
                w.answer("stop", None).unwrap();
                assert!(w.task(3).is_aside());
            }
        }
    }
}

#[test]
fn an_answer_to_an_older_question_is_refused() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Drag"));
    w.state.tasks.get_mut(&id).unwrap().person_judges = vec!["Does it feel right?".into()];
    w.build(id);
    let d = w.decision();
    let answer = FactoryAction::Decide { decision: d.id, revision: d.revision + 1, option: "keep".into(), note: None };
    assert_eq!(w.you(answer).unwrap_err().kind, ErrorKind::OutOfSync);
}

#[test]
fn order_links_and_places_decide_what_starts() {
    let mut w = World::new(2, 1);
    let a = w.add(NewTask { may_touch: vec!["src/pay/**".into()], ..new_task("A") });
    let b = w.add(NewTask { may_touch: vec!["src/pay/card.ts".into()], ..new_task("B") });
    let c = w.add(NewTask { after: vec![a], ..new_task("C") });
    let d = w.add(NewTask { checks: vec![], ..new_task("D") });
    let e = w.add(NewTask { may_touch: vec!["src/mail/**".into()], ..new_task("E") });
    let state = |w: &World| [a, b, c, d, e].map(|t| w.is(t));
    use TaskState::{Building as B, Done, Planned as P};
    assert_eq!(state(&w), [B, P, P, P, B]);
    let why = |w: &World, t: u32| w.task(t).card.hold.as_ref().map(|h| h.text.clone()).unwrap_or_default();
    assert_eq!(why(&w, b), "After #1, which changes the same files.");
    assert_eq!(why(&w, c), "Once #1 is done.");
    assert_eq!(why(&w, d), "Its checks are not written yet.");
    let around = FactoryAction::Link { task: a, kind: LinkKind::DependsOn, to: c, message: None, note: None };
    assert_eq!(w.by("Lead", around).unwrap_err().kind, ErrorKind::InvalidInput);
    w.by("Lead", FactoryAction::OrderPlanned { tasks: vec![c, b, d] }).unwrap();
    w.start_all();
    w.hand_over(a, &["src/pay/x.ts"], "").unwrap();
    w.start_all();
    w.report(a, &[]).unwrap();
    w.land(a);
    assert_eq!(state(&w), [Done, P, B, P, B]);
}

#[test]
fn a_silent_member_is_started_again_three_times_and_then_the_person_is_asked() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    for restart in 1..=3 {
        w.tick(LEASE_MS + 1.0);
        assert_eq!(w.task(id).failed_restarts, restart);
        w.start_all();
    }
    w.tick(LEASE_MS + 1.0);
    assert_eq!(w.is(id), TaskState::NeedsYou);
    assert_eq!(w.task(id).card.hold.as_ref().unwrap().reason, HoldReason::FailedRestarts);
    assert_eq!(w.decision().kind, DecisionKind::Stuck);
    w.answer("retry", None).unwrap();
    assert_eq!((w.is(id), w.task(id).failed_restarts), (TaskState::Building, 0));
    // A sign of life starts the count again.
    w.start_all();
    w.tick(LEASE_MS + 1.0);
    w.start_all();
    w.by("Builder-1", text(id, "Still here")).unwrap();
    assert_eq!(w.task(id).failed_restarts, 0);
}

#[test]
fn a_late_result_of_a_replaced_member_is_refused() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let old = member(&w.state, "Builder-1");
    let generation = w.task(id).lease.as_ref().unwrap().generation;
    w.by("Lead", FactoryAction::ReplaceMember { member: "Builder-1".into(), reason: "It is stuck".into() }).unwrap();
    assert_eq!(w.task(id).holder(), Some("Builder-2"));
    assert_eq!(w.state.member("Builder-1").unwrap().replaced_by.as_deref(), Some("Builder-2"));
    assert!(w.act(&old, FactoryAction::Handover { task: id, note: String::new() }).is_err());
    assert!(check_lease(&w.state, id, "Builder-1", generation).is_err());
    let request = w.state.messages.iter().flat_map(|m| &m.deliveries).rev().find(|d| d.to == "Builder-1").unwrap();
    assert_eq!(request.member.as_deref(), Some("Builder-2"));
}

#[test]
fn access_is_given_for_one_piece_of_work_and_ends_with_it() {
    let mut w = World::new(1, 1);
    w.state.delegation.may_change = vec!["src/**".into()];
    w.state.delegation.by_request = vec!["config/**".into()];
    w.state.delegation.protected = vec!["src/pay/rules/**".into()];
    let id = w.add(NewTask { may_touch: vec!["src/form/**".into()], ..new_task("Form") });
    w.start_all();
    let ask = |target: &str| FactoryAction::AskAccess {
        task: id,
        action: "Edit".into(),
        target: target.into(),
        why: "The form needs it".into(),
    };
    // Outside what was agreed: the candidate is refused before anybody tests it.
    assert_eq!(w.hand_over(id, &["config/app.toml"], "").unwrap_err().kind, ErrorKind::PermissionDenied);
    let grant = w.by("Builder-1", ask("config/**")).unwrap().unwrap();
    assert_eq!(w.by("Builder-1", ask("config/**")).unwrap().unwrap(), grant, "asked twice, kept once");
    let answer = |answer, note: Option<&str>, revision| FactoryAction::AnswerAccess {
        grant: grant.clone(),
        revision,
        answer,
        note: note.map(Into::into),
    };
    assert!(w.by("Lead", answer(GrantAnswer::ApproveOnce, None, 7)).is_err());
    assert!(w.by("Lead", answer(GrantAnswer::Narrow, Some("src/other.ts no"), 1)).is_err());
    w.by("Lead", answer(GrantAnswer::Narrow, Some("config/app.toml only this one"), 1)).unwrap();
    assert_eq!(w.state.grants[0].target, "config/app.toml");
    w.hand_over(id, &["config/app.toml", "src/form/a.ts"], "").unwrap();
    assert_eq!(w.state.grants[0].state, GrantState::Used);
    assert_eq!(w.state.grants[0].used.as_deref(), Some("1 file, +3 −1"));
    assert_eq!(w.state.waiting().count(), 0);

    // Protected goes to the person whatever the Lead thinks, and the work goes on meanwhile.
    w.start_all();
    w.report(id, &[0]).unwrap();
    w.start_all();
    w.by("Builder-1", ask("src/pay/rules/hold.ts")).unwrap();
    assert_eq!(w.decision().kind, DecisionKind::Protected);
    assert_eq!(w.is(id), TaskState::Building);
    w.answer("allow", None).unwrap();
    assert!(matches!(policy::may_write(&w.state, "Builder-1", id, "src/pay/rules/hold.ts"), policy::Access::Grant(_)));
    assert!(matches!(policy::may_write(&w.state, "Builder-1", id, "config/app.toml"), policy::Access::Refused(_)));
}

#[test]
fn a_mention_of_a_role_goes_to_one_and_a_name_is_waited_for() {
    let mut w = World::new(1, 2);
    let a = w.add(new_task("A"));
    w.start_all();
    w.hand_over(a, &["src/a.ts"], "@Tester-2 please").unwrap();
    assert_eq!(w.task(a).holder(), Some("Tester-2"));
    let b = w.add(new_task("B"));
    w.start_all();
    w.hand_over(b, &["src/b.ts"], "@Tester-2 this too").unwrap();
    assert_eq!(w.task(b).holder(), None, "somebody asked by name is waited for");
    w.start_all();
    w.report(a, &[]).unwrap();
    assert_eq!(w.task(b).holder(), Some("Tester-2"));
    let c = w.add(new_task("C"));
    w.start_all();
    w.hand_over(c, &["src/c.ts"], "").unwrap();
    assert_eq!(w.task(c).holder(), Some("Tester-1"));

    w.by("Lead", text(a, "@Builder-1 what is left? cc @Tester-1")).unwrap();
    let asked = w.state.messages.iter().rev().find(|m| m.author == "Lead").unwrap();
    assert_eq!(
        asked.deliveries.iter().map(|d| d.state).collect::<Vec<_>>(),
        [DeliveryState::Queued, DeliveryState::ForInformation]
    );
    let (message, delivery) = (asked.id.clone(), asked.deliveries[0].id.clone());
    w.by("Builder-1", FactoryAction::PickUp { delivery }).unwrap();
    let reply = FactoryAction::Post {
        task: Some(a),
        text: "Nothing".into(),
        reply_to: Some(message.clone()),
        proof: vec![],
        pin: None,
    };
    w.by("Builder-1", reply).unwrap();
    assert_eq!(w.state.message(&message).unwrap().deliveries[0].state, DeliveryState::Answered);
}

#[test]
fn two_members_stop_waking_each_other() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("First"));
    w.start_all();
    let woken = |w: &World| w.state.messages.last().unwrap().deliveries[0].state == DeliveryState::Queued;
    for n in 0..10 {
        let (by, to) = if n % 2 == 0 { ("Tester-1", "Builder-1") } else { ("Builder-1", "Tester-1") };
        w.by(by, text(id, &format!("@{to} Thanks, noted."))).unwrap();
        assert_eq!(woken(&w), n < 6, "message {n}");
    }
    w.by("Lead", text(id, "@Tester-1 The basket is what counts.")).unwrap();
    assert!(woken(&w));
    w.by("Tester-1", text(id, "@Builder-1 Is the basket kept after a reload?")).unwrap();
    assert!(woken(&w), "somebody else joined, so it is a new talk");
}

#[test]
fn a_task_with_a_question_to_the_person_is_not_set_aside_by_the_lead() {
    let mut w = World::new(1, 1);
    let id = w.add(NewTask { may_touch: vec!["src/**".into()], ..new_task("First") });
    w.start_all();
    w.by("Lead", FactoryAction::Stuck { task: id, reason: "Two prices, and only you know which.".into() }).unwrap();
    assert_eq!(w.state.waiting().count(), 1);
    let aside = || FactoryAction::SetAside { task: id, reason: "It waits".into() };
    assert!(w.by("Lead", aside()).unwrap_err().message.contains("open question"));
    assert_eq!(w.state.waiting().count(), 1);
    w.you(aside()).unwrap();
    assert_eq!(w.state.waiting().count(), 0);
}

#[test]
fn a_remark_in_a_path_is_not_part_of_the_access() {
    let mut w = World::new(1, 1);
    let id = w.add(NewTask { may_touch: vec!["src/**".into()], ..new_task("First") });
    w.start_all();
    let ask = |target: &str| FactoryAction::AskAccess {
        task: id,
        action: "Edit".into(),
        target: target.into(),
        why: "The check needs it.".into(),
    };
    w.by("Builder-1", ask("test/tmp/ (a scratch copy, deleted after the run)")).unwrap();
    let g = w.state.grants.last().unwrap();
    assert_eq!(
        (g.target.as_str(), g.why.as_str()),
        ("test/tmp/", "The check needs it. (a scratch copy, deleted after the run)")
    );
    w.by("Builder-1", ask("test/Photos (1)")).unwrap();
    assert_eq!(w.state.grants.last().unwrap().target, "test/Photos (1)");
}

#[test]
fn the_lead_is_undone_step_by_step() {
    let mut w = World::new(1, 1);
    w.add(new_task("First"));
    let id = w.add(new_task("Second"));
    let third = w.add(new_task("Third"));
    let last = |w: &World| w.state.changes.last().unwrap().id.clone();
    w.you(text(1, "Something else is missing")).unwrap();
    let first = w.state.messages.last().unwrap().id.clone();
    let revision = w.task(id).card.revision;
    let change = TaskChange { title: Some("Better".into()), after: Some(vec![third]), ..TaskChange::default() };
    w.by("Lead", FactoryAction::EditTask { task: id, revision, change }).unwrap();
    assert_eq!(w.task(id).card.after, [third]);
    let edit = last(&w);
    let row = w.state.changes.last().unwrap();
    assert_eq!(row.before.as_deref(), Some("Second · Small · 2 checks\nAfter: –"));
    assert_eq!(row.after.as_deref(), Some("Better · Small · 2 checks\nAfter: #3"));
    w.you(FactoryAction::UndoChange { change: edit.clone() }).unwrap();
    w.you(FactoryAction::UndoChange { change: edit }).unwrap();
    assert_eq!((w.task(id).card.title.as_str(), w.task(id).card.after.len()), ("Second", 0));

    w.by("Lead", FactoryAction::OrderPlanned { tasks: vec![third, id] }).unwrap();
    assert!(w.task(third).card.order < w.task(id).card.order);
    let order = last(&w);
    w.you(FactoryAction::UndoChange { change: order }).unwrap();
    assert!(w.task(third).card.order > w.task(id).card.order);

    let usual = w.state.member("Builder-1").unwrap().model.clone();
    w.by(
        "Lead",
        FactoryAction::SetModel {
            member: "Builder-1".into(),
            model: "strong".into(),
            effort: None,
            reason: "Hard".into(),
        },
    )
    .unwrap();
    assert_eq!(w.state.member("Builder-1").unwrap().usual_model, usual);
    let model = last(&w);
    w.you(FactoryAction::UndoChange { change: model }).unwrap();
    assert_eq!(w.state.member("Builder-1").unwrap().model, usual);

    let fourth = w.add(NewTask { from_message: Some(first.clone()), ..new_task("Fourth") });
    let said = w.state.messages.iter().rev().find(|m| m.change.is_some()).unwrap();
    assert_eq!((said.task, &said.links[..]), (Some(1), &[fourth][..]), "said where it came up");
    let added = last(&w);
    w.you(FactoryAction::UndoChange { change: added }).unwrap();
    assert!(w.task(fourth).is_aside());
}

#[test]
fn a_stronger_model_lasts_as_long_as_its_task() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Hard"));
    let usual = w.state.member("Builder-1").unwrap().model.clone();
    w.by(
        "Lead",
        FactoryAction::SetModel {
            member: "Builder-1".into(),
            model: "strong".into(),
            effort: None,
            reason: "Hard".into(),
        },
    )
    .unwrap();
    assert_eq!(w.task(id).card.model.as_deref(), Some("strong"));
    w.build(id);
    assert_eq!(w.state.member("Builder-1").unwrap().model, usual);
}

#[test]
fn a_tester_thinks_harder_about_a_hard_test() {
    let mut w = World::new(2, 1);
    let of = |w: &World, name: &str| {
        let m = w.state.member(name).unwrap();
        (m.model.clone().unwrap(), m.effort.clone().unwrap_or_default())
    };
    assert_eq!(of(&w, "Lead"), ("claude-opus-5-6".into(), "high".into()));
    assert_eq!(of(&w, "Builder-1"), ("claude-opus-5-6".into(), "low".into()));

    let small = w.add(new_task("Small"));
    w.start_all();
    w.hand_over(small, &["src/a.ts"], "").unwrap();
    assert_eq!(w.task(small).holder(), Some("Tester-1"));
    assert_eq!(of(&w, "Tester-1"), ("claude-sonnet-5-6".into(), "medium".into()));
    w.start_all();
    w.report(small, &[0]).unwrap();
    w.start_all();
    w.hand_over(small, &["src/a.ts"], "").unwrap();
    assert_eq!(of(&w, "Tester-1").1, "high", "it came back once");
    w.start_all();
    w.report(small, &[]).unwrap();
    w.land(small);
    w.start_all();
    assert_eq!(of(&w, "Tester-1").1, "medium");

    let large = w.add(NewTask { size: TaskSize::Large, ..new_task("Large") });
    w.start_all();
    w.hand_over(large, &["src/b.ts"], "").unwrap();
    assert_eq!(of(&w, "Tester-1").1, "high");
    // Another effort than the usual one was somebody's choice.
    w.state.team.iter_mut().find(|r| r.role == Role::Tester).unwrap().effort = Some("low".into());
    w.tick(1.0);
    assert_eq!(of(&w, "Tester-1").1, "low");
}

#[test]
fn a_factory_from_before_takes_over_the_new_models_once() {
    let mut w = World::new(1, 1);
    let first = |w: &mut World| {
        for (role, model) in crate::setup::FIRST_MODELS {
            let r = w.state.team.iter_mut().find(|r| r.role == role).unwrap();
            (r.model, r.effort) = (Some(model.into()), None);
        }
    };
    first(&mut w);
    w.state.team[1].model = Some("claude-opus-5-5".into());
    w.state.book.team_edition = 0;
    w.tick(1.0);
    let models: Vec<_> = w.state.team.iter().map(|r| (r.model.clone().unwrap(), r.effort.clone())).collect();
    assert_eq!(models[0], ("claude-opus-5-6".into(), Some("high".into())));
    assert_eq!(models[1], ("claude-opus-5-5".into(), None), "the person picked this one");
    assert_eq!(models[2], ("claude-sonnet-5-6".into(), Some("medium".into())));
    // Picked again later, it stays.
    first(&mut w);
    w.tick(1.0);
    assert_eq!(w.state.team[0].model.as_deref(), Some("claude-fable-5-2"));
}

#[test]
fn a_pause_holds_everything_and_goes_on_where_it_was() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let next = w.add(new_task("Next"));
    w.start_all();
    w.you(FactoryAction::Pause { reason: Some("Lunch".into()) }).unwrap();
    assert!(w.take(|k| *k == EffectKind::PauseAll).is_some());
    // A step that was ending when the pause came is still taken.
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    assert_eq!((w.is(id), w.task(id).holder(), w.is(next)), (TaskState::Testing, None, TaskState::Planned));
    w.tick(LEASE_MS * 5.0);
    // An idle session may end; nobody starts.
    assert!(w.effects.iter().all(|e| matches!(e.kind, EffectKind::Release { .. })), "{:?}", w.effects);
    w.you(FactoryAction::Resume).unwrap();
    assert_eq!((w.task(id).holder(), w.is(next)), (Some("Tester-1"), TaskState::Building));
}

#[test]
fn comments_start_a_round_and_untouched_checks_need_no_second_run() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.build(id);
    let pin = Pin {
        surface: "/".into(),
        x: 0.5,
        y: 0.5,
        target: None,
        version: Some(1),
        moment_ms: None,
        still: None,
        state: PinState::Open,
    };
    let pins = vec![PinDraft { text: "Bigger".into(), pin: pin.clone() }, PinDraft { text: "Left".into(), pin }];
    w.you(FactoryAction::SendPins { task: id, pins }).unwrap();
    assert_eq!((w.is(id), w.task(id).rounds.len()), (TaskState::Building, 2));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "Made it bigger").unwrap();
    w.start_all();
    let run = w.keep();
    let results = vec![
        CheckResult { check: "c1".into(), state: CheckState::Passed, note: None, expected: None, proof: vec![run] },
        CheckResult {
            check: "c2".into(),
            state: CheckState::NotRun,
            note: Some("Only a size changed".into()),
            expected: None,
            proof: vec![],
        },
    ];
    w.by("Tester-1", FactoryAction::Report { task: id, candidate: "B".into(), results, note: String::new() }).unwrap();
    assert!(w.task(id).rounds[1].quick);
    assert_eq!(w.task(id).checks[1].candidate.as_deref(), Some("A"), "it says what it was run on");
    w.land(id);
    assert_eq!((w.is(id), w.state.versions.len()), (TaskState::Done, 2));
    assert!(w.state.messages.iter().filter_map(|m| m.pin.as_ref()).all(|p| p.state == PinState::Resolved));

    w.you(FactoryAction::RestoreVersion { version: 1 }).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::RestoreVersion { .. })).unwrap();
    for _ in 0..2 {
        w.end(&e, EffectOutcome::Restored { commit: "back".into() });
    }
    assert_eq!(w.state.versions.last().map(|v| (v.number, v.restores, v.current)), Some((3, Some(1), true)));
}

#[test]
fn a_merged_result_that_fails_goes_back() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
    w.end(&e, EffectOutcome::Rejected { reason: "The suite fails: login".into(), proof: vec![] });
    assert_eq!((w.is(id), w.state.versions.len()), (TaskState::Building, 0));
    assert!(w.task(id).card.line.contains("The suite fails"));
}

#[test]
fn a_check_nobody_can_run_here_is_not_passed_and_not_failed() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let run = w.keep();
    let results = vec![
        CheckResult { check: "c1".into(), state: CheckState::Passed, note: None, expected: None, proof: vec![run] },
        CheckResult {
            check: "c2".into(),
            state: CheckState::NoRunner,
            note: Some("No phone".into()),
            expected: None,
            proof: vec![],
        },
    ];
    w.by("Tester-1", FactoryAction::Report { task: id, candidate: "A".into(), results, note: String::new() }).unwrap();
    assert_eq!((w.is(id), w.task(id).card.returns), (TaskState::Testing, 0));
    assert_eq!(w.task(id).card.hold.as_ref().unwrap().reason, HoldReason::MissingRunner);
    assert!(w.by("Lead", FactoryAction::Land { task: id }).is_err());
}

#[test]
fn a_member_that_never_picks_up_is_reported_and_its_work_goes_to_another() {
    let mut w = World::new(1, 2);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.by("Builder-1", text(id, "@Tester have a look at the plan?")).unwrap();
    for _ in 0..4 {
        w.effects.clear();
        w.by("Builder-1", text(id, "Working")).unwrap();
        w.tick(PICKUP_MS + 1.0);
    }
    assert_eq!(w.state.member("Tester-1").unwrap().state, MemberState::NotAnswering);
    let request = w.state.messages.iter().find(|m| m.text.contains("the plan?")).unwrap();
    assert_eq!(
        request.deliveries.iter().map(|d| (d.member.as_deref(), d.state)).collect::<Vec<_>>(),
        [(Some("Tester-1"), DeliveryState::NotDelivered), (Some("Tester-2"), DeliveryState::Queued)]
    );
}

#[test]
fn every_candidate_has_its_own_letter_and_agreement_files_are_nobodys() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let error = w.hand_over(id, &[".openidea/factory/checks.lock"], "").unwrap_err();
    assert_eq!(error.kind, ErrorKind::PermissionDenied);
    // The Lead may ask for more proof at any time, and never for less.
    let more = FactoryAction::AddCriterion { task: id, text: "It survives a reload".into(), message: None };
    assert!(w.by("Builder-1", more.clone()).is_err());
    w.by("Lead", more).unwrap();
    assert_eq!(w.task(id).checks.len(), 3);
    let change = TaskChange { checks: Some(vec!["It opens".into()]), ..Default::default() };
    let easier = FactoryAction::EditTask { task: id, revision: w.task(id).card.revision, change };
    assert_eq!(w.by("Lead", easier).unwrap_err().kind, ErrorKind::PermissionDenied);
}

#[test]
fn an_edit_by_hand_belongs_to_a_task() {
    let mut w = World::new(1, 1);
    let id = w.add(NewTask { may_touch: vec!["src/form/**".into()], ..new_task("Form") });
    let edit = |id: &str, worktree: &str| ManualEdit {
        id: id.into(),
        files: vec!["src/form/a.ts".into()],
        added: 1,
        removed: 0,
        at_ms: 0.0,
        worktree: std::path::PathBuf::from(worktree).into(),
        task: None,
        suggestion: None,
    };
    let found = |w: &mut World, e: ManualEdit| {
        w.change(&Actor::Host, None, |c| {
            manual_edit(c, e);
            Ok(())
        })
        .unwrap();
    };
    found(&mut w, edit("one", "/main"));
    found(&mut w, edit("one", "/main"));
    assert_eq!((w.state.edits.len(), w.state.edits[0].task, w.state.edits[0].suggestion), (1, None, Some(id)));
    w.you(FactoryAction::AssignEdit { edit: "one".into(), task: Some(id) }).unwrap();
    assert_eq!(w.state.edits[0].task, Some(id));
    w.state.tasks.get_mut(&id).unwrap().workspace.path = Some(std::path::PathBuf::from("/work").into());
    found(&mut w, edit("two", "/work"));
    assert_eq!(w.state.edits[1].task, Some(id));
}

#[test]
fn only_the_person_edits_the_plan_and_only_the_newest() {
    let mut w = World::new(1, 1);
    w.state.plan.revision = 1;
    w.state.plan.text = "# Bookings\n\nBook a table.\n\n## Goal\n\nBook\n\n## Notes\n\nMine\n".into();
    let change = PlanChange { outcome: Some("Book and pay".into()), ..PlanChange::default() };
    let edit = |revision| FactoryAction::SetPlan { revision, change: change.clone() };
    assert_eq!(w.by("Lead", edit(1)).unwrap_err().kind, ErrorKind::PermissionDenied);
    w.effects.clear();
    w.you(edit(1)).unwrap();
    assert_eq!(w.you(edit(1)).unwrap_err().kind, ErrorKind::OutOfSync);
    let plan = &w.state.plan;
    assert_eq!((plan.revision, plan.outcome.as_str()), (2, "Book and pay"));
    assert_eq!(plan.text, "# Bookings\n\nBook a table.\n\n## Goal\n\nBook and pay\n\n## Notes\n\nMine");
    // The Lead hears of it.
    assert!(w.effects.iter().any(|e| matches!(&e.kind, EffectKind::Wake { member, .. } if member == "Lead")));
    w.you(edit(2)).unwrap();
    assert_eq!(w.state.plan.revision, 2, "nothing changed");
}

#[test]
fn the_plan_shows_what_was_decided_about_cards_that_are_ahead() {
    let mut w = World::new(1, 1);
    let first = w.add(new_task("First"));
    let second = w.add(new_task("Second"));
    let host = || FactoryHost {
        kind: HostKind::ThisComputer,
        name: "here".into(),
        connected: true,
        as_of_ms: 0.0,
        enforces_limits: false,
        note: None,
        uncontained: None,
    };
    let shown = |w: &World| {
        let s = view::snapshot(&w.state, crate::kinds::built_in().remove(0), host(), w.now);
        s.plan.changes.iter().filter_map(|ch| Some((ch.task?, ch.after.clone()?))).collect::<Vec<_>>()
    };
    assert_eq!(
        shown(&w),
        [(first, "First · Small · 2 checks".to_owned()), (second, "Second · Small · 2 checks".to_owned())]
    );
    w.build(first);
    assert_eq!(shown(&w).iter().map(|c| c.0).collect::<Vec<_>>(), [second]);
}

#[test]
fn earlier_updates_are_kept_when_they_said_something_else() {
    let mut w = World::new(1, 1);
    let earlier = |w: &World| crate::briefing::earlier(&w.state);
    w.add(new_task("First"));
    let kept = earlier(&w).len();
    // Small news within half an hour replaces nothing; a moved card counts at once.
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    assert_eq!(earlier(&w).len(), kept);
    w.tick(31.0 * 60_000.0);
    assert_eq!(earlier(&w).len(), kept + 1);
    w.tick(31.0 * 60_000.0);
    assert_eq!(earlier(&w).len(), kept + 1, "no news, however old");
    w.you(FactoryAction::Resume).unwrap();
    for i in 0..8 {
        w.start_all();
        let id = w.state.tasks.values().find(|t| t.card.state == TaskState::Building).unwrap().card.id;
        w.build(id);
        w.add(new_task(&format!("Task {i}")));
    }
    let all = earlier(&w);
    assert_eq!(all.len(), 12);
    assert!(all.windows(2).all(|p| p[0].at_ms > p[1].at_ms), "newest first");
}

#[test]
fn an_edited_message_keeps_what_it_said() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.you(text(id, "@Builder-1 make it red")).unwrap();
    let message = w.state.messages.iter().rev().find(|m| m.author == "You").unwrap().id.clone();
    let edit = |text: &str| FactoryAction::EditMessage { message: message.clone(), text: text.into() };
    assert!(w.by("Builder-1", edit("make it blue")).is_err(), "nobody rewrites somebody else's words");
    w.you(edit("@Builder-1 make it blue")).unwrap();
    let m = w.state.message(&message).unwrap();
    assert_eq!(
        (m.text.as_str(), &m.earlier[..]),
        ("@Builder-1 make it blue", &["@Builder-1 make it red".to_owned()][..])
    );
    assert!(m.edited_ms.is_some());
}

#[test]
fn a_request_is_passed_on_or_blocked_with_a_reason() {
    let mut w = World::new(2, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let ask = |w: &mut World| {
        w.you(text(id, "@Builder-1 which font?")).unwrap();
        w.state.messages.iter().rev().find(|m| m.author == "You").unwrap().deliveries[0].id.clone()
    };
    let delivery = ask(&mut w);
    let on = FactoryAction::PassOn { delivery: delivery.clone(), to: "Builder-2".into(), reason: "It drew it".into() };
    assert!(w.by("Tester-1", on.clone()).is_err(), "only who has it passes it on");
    w.by("Builder-1", on).unwrap();
    let all = |w: &World| {
        let m = w.state.messages.iter().rev().find(|m| m.author == "You").unwrap();
        m.deliveries.iter().map(|d| (d.member.clone().unwrap_or_default(), d.state)).collect::<Vec<_>>()
    };
    assert_eq!(
        all(&w),
        [("Builder-1".to_owned(), DeliveryState::PassedOn), ("Builder-2".to_owned(), DeliveryState::Queued)]
    );
    let delivery = ask(&mut w);
    w.by("Builder-1", FactoryAction::BlockDelivery { delivery, reason: "No design yet".into() }).unwrap();
    assert_eq!(all(&w), [("Builder-1".to_owned(), DeliveryState::Blocked)]);
}

#[test]
fn the_person_talks_with_the_lead_alone() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.you(text(id, "Can it remember me?")).unwrap();
    let asked = w.state.messages.last().unwrap().clone();
    let to: Vec<_> = asked.deliveries.iter().map(|d| d.member.as_deref()).collect();
    assert_eq!(to, [Some("Lead")], "words on a task reach the Lead without naming it");
    let reply = |text: &str| FactoryAction::Post {
        task: Some(id),
        text: text.into(),
        reply_to: Some(asked.id.clone()),
        proof: vec![],
        pin: None,
    };
    w.by("Lead", reply("Yes, for a month.")).unwrap();
    assert_eq!(w.state.messages.last().unwrap().kind, MessageKind::Told);

    let tell = |text: &str| FactoryAction::Tell { task: Some(id), text: text.into(), proof: vec![] };
    let wakes = w.effects.len();
    w.by("Builder-1", tell("You can sign in now, @Lead.")).unwrap();
    let said = w.state.messages.last().unwrap().clone();
    assert_eq!(
        (said.author.as_str(), said.kind, said.text.as_str(), said.deliveries.len()),
        ("Lead", MessageKind::Told, "You can sign in now, Lead.", 0),
        "whoever writes it, the Lead says it"
    );
    w.by("Builder-1", tell("You can sign in now, Lead.")).unwrap();
    assert_eq!(w.state.messages.last().unwrap().id, said.id, "the same news is told once");
    assert_eq!(w.effects.len(), wakes, "and it wakes nobody");
    assert!(w.you(tell("Hello")).is_err());
}

#[test]
fn an_answer_in_ones_own_words_starts_the_next_round() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Drag"));
    w.state.tasks.get_mut(&id).unwrap().person_judges = vec!["Does it feel right?".into()];
    w.build(id);
    assert!(w.answer("own", None).is_err(), "it needs the words");
    w.answer("own", Some("Heavier, like a real table")).unwrap();
    assert_eq!(w.is(id), TaskState::Building);
    assert_eq!(w.state.messages.iter().rev().find(|m| m.author == "You").unwrap().text, "Heavier, like a real table");
}

/// A small generator, so that a failing sequence can be run again by its seed.
pub(crate) struct Dice(pub u64);

impl Dice {
    pub(crate) fn roll(&mut self, sides: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % sides.max(1) as u64) as usize
    }

    pub(crate) fn pick<'a, T>(&mut self, of: &'a [T]) -> Option<&'a T> {
        if of.is_empty() { None } else { of.get(self.roll(of.len())) }
    }
}

/// Anything anybody could ask next, sensible or not.
pub(crate) fn anything(state: &State, dice: &mut Dice) -> (Actor, FactoryAction) {
    use FactoryAction as A;
    let tasks: Vec<u32> = state.tasks.keys().copied().chain([99]).collect();
    let task = *dice.pick(&tasks).unwrap();
    let names: Vec<String> = state.members.iter().map(|m| m.name.clone()).collect();
    let name = dice.pick(&names).unwrap().clone();
    let deliveries: Vec<(String, String)> = state
        .messages
        .iter()
        .flat_map(|m| &m.deliveries)
        .filter_map(|d| Some((d.member.clone()?, d.id.clone())))
        .collect();
    let (person, lead, someone) = (Actor::Person, lead(), member(state, &name));
    match dice.roll(24) {
        0..=3 => {
            let after = if dice.roll(3) == 0 { vec![task] } else { vec![] };
            let checks = if dice.roll(6) == 0 { vec![] } else { vec!["It opens".into(), "It saves".into()] };
            (lead, A::AddTask { task: NewTask { after, checks, ..new_task(&format!("Task {}", dice.roll(1000))) } })
        }
        4 => (lead, A::Assign { task, member: name }),
        5 => (person, A::SetAside { task, reason: "Later".into() }),
        6 => (lead, A::TakeBack { task }),
        7 => (someone, A::Take { task }),
        8 => (someone, A::Stuck { task, reason: "No idea".into() }),
        9 => (person, A::Pause { reason: None }),
        10 => (person, A::Resume),
        11 => (lead, A::ReplaceMember { member: name, reason: "Slow".into() }),
        12 => {
            let to = *dice.pick(&tasks).unwrap();
            let kind =
                *dice.pick(&[LinkKind::DependsOn, LinkKind::Blocks, LinkKind::Parent, LinkKind::Related]).unwrap();
            (lead, A::Link { task, kind, to, message: None, note: None })
        }
        13 | 14 => match dice.pick(&deliveries) {
            Some((who, id)) if state.member(who).is_some() => (member(state, who), A::PickUp { delivery: id.clone() }),
            _ => (person, A::DismissRecap),
        },
        15 | 16 => match state.waiting().next() {
            Some(d) => {
                let option = dice.pick(&d.options).unwrap().id.clone();
                (
                    person,
                    A::Decide { decision: d.id.clone(), revision: d.revision, option, note: Some("Please".into()) },
                )
            }
            None => (person, A::Post { task: None, text: "Hello".into(), reply_to: None, proof: vec![], pin: None }),
        },
        17 => match dice.pick(&state.changes) {
            Some(ch) => (person, A::UndoChange { change: ch.id.clone() }),
            None => (person, A::DismissResumed),
        },
        18 => (lead, A::Land { task }),
        19 => {
            let pin = Pin {
                surface: "/".into(),
                x: 0.1,
                y: 0.1,
                target: None,
                version: None,
                moment_ms: None,
                still: None,
                state: PinState::Open,
            };
            (person, A::SendPins { task, pins: vec![PinDraft { text: "Nicer".into(), pin }] })
        }
        20 => (
            someone,
            A::AskAccess { task, action: "Edit".into(), target: "config/a.toml".into(), why: "Need it".into() },
        ),
        21 => match dice.pick(&state.grants) {
            Some(g) => {
                let answer = *dice
                    .pick(&[GrantAnswer::ApproveOnce, GrantAnswer::ApproveUntilHandoff, GrantAnswer::Escalate])
                    .unwrap();
                (lead, A::AnswerAccess { grant: g.id.clone(), revision: g.revision, answer, note: None })
            }
            None => (lead, A::RecordChange { task: None, what: "This".into(), why: "That".into(), would_ask: None }),
        },
        22 => {
            let revision = state.tasks.get(&task).map_or(1, |t| t.card.revision);
            let change = TaskChange { goal: Some("Other".into()), after: Some(vec![]), ..TaskChange::default() };
            (lead, A::EditTask { task, revision, change })
        }
        _ => (
            someone,
            A::Post {
                task: state.tasks.contains_key(&task).then_some(task),
                text: format!("@{name} @Tester see"),
                reply_to: None,
                proof: vec![],
                pin: None,
            },
        ),
    }
}

/// Whatever is asked in whatever order: every rule of [`check`] holds after every step, and the
/// board never stops moving for good.
#[test]
fn any_sequence_keeps_the_rules() {
    for seed in 1..=60u64 {
        let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        let mut w = World::new(1 + (seed % 3) as u32, 1 + (seed % 2) as u32);
        w.state.delegation.by_request = vec!["config/**".into()];
        for _ in 0..120 {
            let held: Vec<u32> = w.state.tasks.values().filter(|t| t.lease.is_some()).map(|t| t.card.id).collect();
            match dice.roll(5) {
                0 | 1 => {
                    let (actor, action) = anything(&w.state, &mut dice);
                    let _ = w.act(&actor, action);
                }
                2 => {
                    if let Some(id) = dice.pick(&held).copied() {
                        if w.is(id) == TaskState::Building {
                            let _ = w.hand_over(id, &["src/a.ts"], "");
                        } else {
                            let failed: &[usize] = if dice.roll(3) == 0 { &[1] } else { &[] };
                            let _ = w.report(id, failed);
                        }
                    }
                }
                3 => {
                    if !w.effects.is_empty() {
                        let e = w.effects.remove(dice.roll(w.effects.len()));
                        w.count += 1;
                        let outcome = match (&e.kind, dice.roll(8)) {
                            (_, 0) => EffectOutcome::Failed { reason: "No".into() },
                            (EffectKind::StartWork { member }, _) => EffectOutcome::Started {
                                member: member.clone(),
                                session: "s".into(),
                                worktree: None,
                                branch: None,
                            },
                            (EffectKind::Integrate { .. }, 1) => {
                                EffectOutcome::Rejected { reason: "Suite".into(), proof: vec![] }
                            }
                            (EffectKind::Integrate { .. }, _) => {
                                EffectOutcome::Integrated { landing: landing(&format!("l{}", w.count), w.now) }
                            }
                            (EffectKind::RestoreVersion { .. }, _) => {
                                EffectOutcome::Restored { commit: format!("r{}", w.count) }
                            }
                            _ => EffectOutcome::Done,
                        };
                        w.end(&e, outcome);
                    }
                }
                _ => w.tick([1000.0, PICKUP_MS, LEASE_MS][dice.roll(3)]),
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Going on without the person

/// An approved plan, so that the factory has something to go for.
fn planned(builders: u32, scope: &[&str]) -> World {
    let mut w = World::new(builders, 1);
    w.state.plan.outcome = "People book a table".into();
    w.state.plan.in_scope = scope.iter().map(|s| (*s).to_owned()).collect();
    w.state.plan.approved_ms = Some(1.0);
    w.state.plan.revision = 1;
    w
}

fn told_lead(w: &World, what: &str) -> usize {
    let to_lead = |m: &&Message| m.deliveries.iter().any(|d| d.member.as_deref() == Some("Lead"));
    w.state.messages.iter().filter(to_lead).filter(|m| m.text.contains(what)).count()
}

fn round_trip(w: &mut World, id: u32, failed: &[usize]) {
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "Tried it another way").unwrap();
    w.start_all();
    w.report(id, failed).unwrap();
}

#[test]
fn what_passes_alone_and_fails_merged_counts_as_an_attempt() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    for attempt in 1..=2 {
        round_trip(&mut w, id, &[]);
        let e = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
        w.end(&e, EffectOutcome::Rejected { reason: "the tests fail with it".into(), proof: vec![] });
        assert_eq!(w.task(id).attempts, attempt);
    }
    // Without the count it would go round for ever.
    assert_eq!(w.task(id).card.hold.as_ref().unwrap().reason, HoldReason::Blocked);
    assert_eq!(told_lead(&w, "Two attempts"), 1);
}

#[test]
fn the_leads_advice_lets_the_work_go_on() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    round_trip(&mut w, id, &[0]);
    round_trip(&mut w, id, &[0]);
    assert!(w.task(id).lease.is_none() && w.task(id).card.hold.is_some());
    // A question to somebody else is no advice.
    w.by("Lead", text(id, "@Tester what did you see?")).unwrap();
    assert!(w.task(id).card.hold.is_some());
    let asked = w.state.messages.iter().rev().find(|m| m.text.contains("Two attempts")).unwrap().id.clone();
    let advice = FactoryAction::Post {
        task: Some(id),
        text: "Use the form library instead".into(),
        reply_to: Some(asked),
        proof: vec![],
        pin: None,
    };
    w.by("Lead", advice).unwrap();
    assert_eq!((w.task(id).holder(), &w.task(id).card.hold), (Some("Builder-1"), &None));
    let said = w.state.messages.iter().find(|m| m.text.contains("form library")).unwrap();
    assert_eq!(said.deliveries.iter().filter(|d| d.member.as_deref() == Some("Builder-1")).count(), 1);
    assert!(w.effects.iter().any(|e| matches!(e.kind, EffectKind::StartWork { .. })));
}

#[test]
fn the_lead_can_name_who_goes_on() {
    let mut w = World::new(2, 1);
    let id = w.add(new_task("Sign in"));
    round_trip(&mut w, id, &[0]);
    round_trip(&mut w, id, &[0]);
    w.by("Lead", text(id, "@Builder-2 please take this one and start from the failing case")).unwrap();
    assert_eq!((w.task(id).holder(), &w.task(id).card.hold), (Some("Builder-2"), &None));
}

#[test]
fn an_answer_that_came_back_teaches_nothing_about_code() {
    let mut w = World::new(1, 1);
    let id = w.add(NewTask { findings: true, ..new_task("Which library?") });
    for (note, failed) in [("The first one", &[0][..]), ("The second one", &[][..])] {
        w.start_all();
        w.hand_over(id, &[], note).unwrap();
        w.start_all();
        w.report(id, failed).unwrap();
    }
    assert_eq!((w.is(id), w.state.book.lessons.len()), (TaskState::Done, 0));
}

#[test]
fn a_first_look_back_begins_with_the_work() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.build(id);
    let retro = crate::retro::make(&w.state, 0.0, w.now).unwrap();
    assert_eq!(retro.from_ms, w.task(id).created_ms);
}

#[test]
fn help_that_does_not_help_ends_with_the_person() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let stuck = || FactoryAction::Stuck { task: id, reason: "The test hangs.".into() };
    for _ in 0..3 {
        w.by("Builder-1", stuck()).unwrap();
        assert_eq!(w.state.waiting().count(), 0, "the Lead manages the team");
        w.by("Lead", text(id, "@Builder-1 Try again.")).unwrap();
        w.start_all();
    }
    w.by("Builder-1", stuck()).unwrap();
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::NeedsYou, None));
    let d = w.decision();
    assert_eq!(d.kind, DecisionKind::Stuck);
    assert!(d.why.unwrap().contains("after the Lead helped 3 times: The test hangs"));
}

#[test]
fn who_finds_the_way_alone_is_tested_like_any_other() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.by("Builder-1", FactoryAction::Stuck { task: id, reason: "How?".into() }).unwrap();
    w.hand_over(id, &["src/a.ts"], "Found it").unwrap();
    w.start_all();
    assert_eq!((w.task(id).holder(), &w.task(id).card.hold), (Some("Tester-1"), &None));
}

#[test]
fn work_that_comes_forward_may_get_stuck_again() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    for _ in 0..3 {
        w.by("Builder-1", FactoryAction::Stuck { task: id, reason: "How?".into() }).unwrap();
        w.by("Lead", text(id, "@Builder-1 Like this.")).unwrap();
        w.start_all();
    }
    assert_eq!(w.task(id).card.hold, None, "the Lead's word lets it go on");
    round_trip(&mut w, id, &[0]);
    w.start_all();
    w.by("Builder-1", FactoryAction::Stuck { task: id, reason: "And this?".into() }).unwrap();
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0));
}

#[test]
fn a_held_task_is_not_forgotten() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.by("Builder-1", FactoryAction::Stuck { task: id, reason: "The API is gone".into() }).unwrap();
    let hour = 60.0 * 60_000.0;
    w.tick(hour);
    w.tick(hour);
    assert_eq!(told_lead(&w, "still waits for you"), 2);
    assert_eq!(w.state.waiting().count(), 0);
    w.tick(hour);
    assert_eq!(w.is(id), TaskState::NeedsYou);
    assert!(w.decision().why.unwrap().contains("The API is gone"));
    // The Lead can still settle it, and then nobody has to answer.
    w.state.limits.builders = 2;
    w.by("Lead", FactoryAction::Assign { task: id, member: "Builder-1".into() }).unwrap();
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0));
}

#[test]
fn the_lead_is_asked_for_more_before_the_board_runs_dry() {
    let mut w = planned(1, &["Booking", "Paying"]);
    w.tick(1.0);
    assert_eq!(told_lead(&w, "Planned is empty"), 1);
    w.tick(PICKUP_MS / 2.0);
    assert_eq!(told_lead(&w, "Planned is empty"), 1, "the same board is brought up once");
    let first = w.add(new_task("Booking"));
    let second = w.add(new_task("Paying"));
    w.build(first);
    // The second has started and nothing is behind it.
    assert_eq!(w.is(second), TaskState::Building);
    w.by("Lead", FactoryAction::Post { task: None, text: "Noted".into(), reply_to: None, proof: vec![], pin: None })
        .unwrap();
    let hour = 60.0 * 60_000.0;
    for d in w.state.messages.iter_mut().flat_map(|m| &mut m.deliveries) {
        d.state = DeliveryState::ForInformation;
    }
    w.tick(1.0);
    assert_eq!(told_lead(&w, "one task is done"), 1);
    w.build(second);
    for d in w.state.messages.iter_mut().flat_map(|m| &mut m.deliveries) {
        d.state = DeliveryState::ForInformation;
    }
    for _ in 0..8 {
        w.tick(hour);
        for d in w.state.messages.iter_mut().flat_map(|m| &mut m.deliveries) {
            d.state = DeliveryState::ForInformation;
        }
    }
    // Then the person hears of it, once, instead of silence.
    assert_eq!(told_lead(&w, "Nothing is planned or being built"), 2);
    assert_eq!(w.state.messages.iter().filter(|m| m.text.contains("the Lead added nothing")).count(), 1);
}

#[test]
fn the_goal_is_met_only_when_the_record_shows_it() {
    let mut w = planned(1, &["Booking"]);
    let id = w.add(new_task("Booking"));
    let finish = |tasks: &[u32]| FactoryAction::FinishGoal {
        items: vec![GoalItem { text: "booking".into(), tasks: tasks.to_vec(), note: None }],
        note: "Done".into(),
    };
    let refused = |w: &mut World, action, why: &str| {
        let e = w.by("Lead", action).unwrap_err();
        assert!(e.message.contains(why), "{}", e.message);
    };
    refused(&mut w, finish(&[id]), "still open");
    w.build(id);
    refused(&mut w, FactoryAction::FinishGoal { items: vec![], note: String::new() }, "Booking");
    refused(&mut w, finish(&[]), "names no task");
    refused(&mut w, finish(&[99]), "no task #99");
    refused(&mut w, finish(&[id]), "tried the whole product");
    assert!(w.by("Builder-1", finish(&[id])).is_err());

    // The whole is tried by a task that changes nothing.
    let whole = w.add(NewTask { findings: true, ..new_task("Try all of it") });
    w.start_all();
    assert!(w.hand_over(whole, &["src/a.ts"], "Fixed something").unwrap_err().message.contains("asks for an answer"));
    assert!(w.hand_over(whole, &[], "").is_err());
    w.hand_over(whole, &[], "Booked a table from the start page to the mail.").unwrap();
    w.start_all();
    w.report(whole, &[]).unwrap();
    assert_eq!((w.is(whole), w.task(whole).card.version, w.state.versions.len()), (TaskState::Done, None, 1));
    assert_eq!(w.task(whole).findings.as_deref(), Some("Booked a table from the start page to the mail."));
    w.by("Lead", finish(&[id])).unwrap();
    assert_eq!(w.state.plan.met.as_ref().unwrap().version, Some(1));
    assert!(
        w.effects.iter().any(|e| matches!(&e.kind, EffectKind::Notify { title, .. } if title == "The goal is met"))
    );
    // Nothing more is asked for, until the person wants something else.
    let before = w.state.messages.len();
    w.tick(24.0 * 60.0 * 60_000.0);
    assert_eq!(w.state.messages.len(), before);
    let change = PlanChange { in_scope: Some(vec!["Booking".into(), "Paying".into()]), ..Default::default() };
    w.you(FactoryAction::SetPlan { revision: 1, change }).unwrap();
    assert!(w.state.plan.met.is_none());
}

#[test]
fn an_answer_needs_a_reason_where_nothing_can_be_run() {
    let mut w = World::new(1, 1);
    let id = w.add(NewTask { findings: true, checks: vec!["It names two sources".into()], ..new_task("Compare") });
    w.start_all();
    w.hand_over(id, &[], "Use SQLite: see the two measurements.").unwrap();
    w.start_all();
    let report = |note: Option<&str>| FactoryAction::Report {
        task: id,
        candidate: "A".into(),
        results: vec![CheckResult {
            check: "c1".into(),
            state: CheckState::Passed,
            note: note.map(Into::into),
            expected: None,
            proof: vec![],
        }],
        note: String::new(),
    };
    assert!(w.by("Tester-1", report(None)).is_err());
    // The invariants of the harness ask for proof of every pass; here the judgement stands for it.
    w.by("Tester-1", report(Some("Both are linked and say it"))).unwrap();
    assert_eq!(w.is(id), TaskState::Done);
}

#[test]
fn what_sent_work_back_is_told_to_the_next_one() {
    let mut w = World::new(1, 1);
    let here = |title: &str, at: &str| NewTask { may_touch: vec![at.into()], ..new_task(title) };
    let first = w.add(here("Form", "src/form/**"));
    round_trip_in(&mut w, first, &[1]);
    round_trip_in(&mut w, first, &[]);
    w.land(first);
    let lesson = w.state.book.lessons.last().unwrap().clone();
    assert!(lesson.text.contains("It saves") && lesson.text.contains("Tried it another way"), "{}", lesson.text);
    let near = w.add(here("Form errors", "src/form/errors/**"));
    w.start_all();
    assert_eq!(learn::told(&w.state, near).count(), 1);
    round_trip_in(&mut w, near, &[]);
    w.land(near);
    let far = w.add(here("Mail", "src/mail/**"));
    w.start_all();
    assert_eq!(learn::told(&w.state, far).count(), 0);

    let words = |text: &str| FactoryAction::Remember {
        text: text.into(),
        why: "It cost an hour".into(),
        paths: vec![],
        task: None,
    };
    assert!(w.by("Builder-1", words("Seed the database first")).is_err());
    let made = w.by("Lead", words("Seed the database first")).unwrap().unwrap();
    assert_eq!(w.by("Lead", words("Seed the database first")).unwrap().unwrap(), made, "kept once");
    w.you(FactoryAction::ForgetLesson { lesson: made.clone() }).unwrap();
    assert!(w.state.book.lessons.iter().find(|l| l.id == made).unwrap().retired);
}

fn round_trip_in(w: &mut World, id: u32, failed: &[usize]) {
    w.start_all();
    let at = w.task(id).may_touch[0].replace("**", "a.ts");
    w.hand_over(id, &[at.as_str()], "Tried it another way").unwrap();
    w.start_all();
    w.report(id, failed).unwrap();
}

#[test]
fn a_lost_session_gets_its_requests_again_and_read_notices_stay_read() {
    let mut w = World::new(1, 1);
    w.you(FactoryAction::Post { task: None, text: "How far?".into(), reply_to: None, proof: vec![], pin: None })
        .unwrap();
    let asked = w.state.messages.last().unwrap().deliveries[0].id.clone();
    w.by("Lead", FactoryAction::PickUp { delivery: asked.clone() }).unwrap();
    w.effects.clear();
    // Picked up and then silent: time alone does not bring it back.
    w.tick(10.0 * PICKUP_MS);
    assert!(w.effects.is_empty());
    w.change(&Actor::Host, None, |c| {
        lost_session(c, "Lead");
        Ok(())
    })
    .unwrap();
    assert!(
        w.effects.iter().any(
            |e| matches!(&e.kind, EffectKind::Wake { deliveries, .. } if deliveries == std::slice::from_ref(&asked))
        )
    );
}

#[test]
fn a_look_back_reaches_the_lead_and_sees_what_testers_sent_back() {
    let mut w = World::new(1, 1);
    for r in w.state.team.iter_mut().filter(|r| r.role == Role::Builder) {
        r.effort = Some("medium".into());
    }
    for i in 0..10 {
        let id = w.add(new_task(&format!("Task {i}")));
        round_trip(&mut w, id, if i % 2 == 0 { &[0] } else { &[] });
        if i % 2 == 0 {
            round_trip(&mut w, id, &[]);
        }
        w.land(id);
    }
    let retro = w.state.retros.last().expect("one at the tenth");
    assert_eq!((retro.asked_by.as_str(), retro.returns.len()), ("Factory", 5));
    let effort = retro.proposals.iter().find(|p| p.title.contains("effort")).expect("half of them came back").clone();
    assert_eq!(told_lead(&w, "A look back"), 1);
    w.by("Lead", FactoryAction::AnswerProposal { proposal: effort.id.clone(), approve: true }).unwrap();
    assert!(w.state.changes.iter().any(|c| c.id == effort.id && c.undoable));
    assert!(w.by("Builder-1", FactoryAction::AnswerProposal { proposal: effort.id, approve: true }).is_err());
}
