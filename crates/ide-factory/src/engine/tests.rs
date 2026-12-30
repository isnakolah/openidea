use super::*;
use crate::change::{CandidateFacts, FileChange, KeptProof};
use crate::setup::default_team;
use crate::state::{ReviewComment, ReviewUpdate};
use ide_core::error::ErrorKind;
use std::collections::HashMap;
use std::sync::Arc;

mod branch;
mod kind;
mod on_word;
mod quick;
mod repositories;
mod stories;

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
        person_judges: vec![],
        fixes: vec![],
        repository: None,
        way: None,
    }
}

pub(crate) fn facts(commit: &str, files: &[&str]) -> CandidateFacts {
    CandidateFacts {
        commit: commit.into(),
        base: "base".into(),
        branch: "factory/work".into(),
        files: files.iter().map(|p| FileChange { path: (*p).into(), old_path: None, added: 3, removed: 1 }).collect(),
        uncommitted: vec![],
        tree: String::new(),
        contents: BTreeMap::new(),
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
        unchecked: vec![],
        recovery_kept: true,
        built: false,
    }
}

/// The engine with a host that does what is asked when it is told to.
struct World {
    state: State,
    now: f64,
    effects: Vec<Effect>,
    proof: HashMap<String, KeptProof>,
    count: u32,
    /// The ticket the host read for the next change.
    ticket: Option<Ticket>,
}

impl World {
    fn new(builders: u32, testers: u32) -> Self {
        Self {
            state: project(builders, testers),
            now: 1e12,
            effects: vec![],
            proof: HashMap::new(),
            count: 0,
            ticket: None,
        }
    }

    fn change<R>(
        &mut self,
        actor: &Actor,
        facts: Option<CandidateFacts>,
        f: impl FnOnce(&mut Change<'_>) -> IdeResult<R>,
    ) -> IdeResult<R> {
        self.now += 1000.0;
        let mut after = self.state.clone();
        let kinds = crate::kinds::built_in();
        let mut c = Change::new(&mut after, actor, self.now);
        c.kinds = &kinds;
        c.proof = Arc::new(self.proof.clone());
        c.open.clone_from(&self.effects);
        c.facts = facts;
        c.ticket = self.ticket.take();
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
        self.effects.retain(|e| {
            matches!(
                e.kind,
                EffectKind::Integrate { .. }
                    | EffectKind::RestoreVersion { .. }
                    | EffectKind::DescribePullRequest { .. }
                    | EffectKind::OpenPullRequest { .. }
                    | EffectKind::PushUpdate { .. }
                    | EffectKind::CleanUp { .. }
                    | EffectKind::PrepareTry { .. }
                    | EffectKind::DropWork
                    | EffectKind::BringWorkBack
            )
        });
    }

    fn hand_over(&mut self, id: u32, files: &[&str], note: &str) -> IdeResult<()> {
        let builder = self.task(id).holder().unwrap().to_owned();
        self.count += 1;
        let facts = facts(&format!("commit{}", self.count), files);
        let actor = member(&self.state, &builder);
        let action = FactoryAction::Handover { task: id, note: note.into(), tests: vec![], person: None };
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
                cause: None,
            })
            .collect();
        self.by(&tester, FactoryAction::Report { task: id, candidate, results, note: String::new(), defects: vec![] })
            .map(drop)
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

    /// The task in which the factory has the whole product tried.
    fn trial(&self) -> u32 {
        let mut all = self.state.tasks.values().filter(|t| t.trial && t.card.state != TaskState::Done);
        all.next().expect("nothing is tried").card.id
    }

    /// The host puts the version where the person can start it.
    fn prepared(&mut self) {
        let e = self.take(|k| matches!(k, EffectKind::PrepareTry { .. })).expect("nothing to prepare");
        self.end(&e, EffectOutcome::Prepared { folder: ide_core::IpcPath("/copies/try".into()) });
    }

    fn reports(&mut self, id: u32, results: Vec<CheckResult>, defects: Vec<NewDefect>) -> IdeResult<()> {
        let tester = self.task(id).holder().unwrap().to_owned();
        let candidate = self.task(id).candidate().unwrap().letter.clone();
        let action = FactoryAction::Report { task: id, candidate, results, note: String::new(), defects };
        self.by(&tester, action).map(drop)
    }

    /// Every check with the same end.
    fn all(&mut self, id: u32, state: CheckState, cause: Option<FailureCause>) -> Vec<CheckResult> {
        let run = self.keep();
        let one = |k: &TaskCheck| CheckResult {
            check: k.id.clone(),
            state,
            note: (state != CheckState::Passed).then(|| "The port was in use".into()),
            expected: None,
            proof: vec![run.clone()],
            cause,
        };
        self.task(id).checks.iter().map(one).collect()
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
        // A ticket is blocked in Jira, whoever asked there.
        if t.card.state == TaskState::NeedsYou && !t.is_mirror() {
            assert!(
                t.card.hold.is_some() || state.waiting().any(|d| d.task == Some(id)),
                "#{id} waits for the person without a question"
            );
        }
        for k in t.checks.iter().filter(|k| k.state == CheckState::Passed) {
            // The comparison proves the line of a design.
            let compared = crate::design::builds(state, id) && k.note.is_some();
            let shown = !k.proof.is_empty() || compared || t.finds && k.note.is_some();
            assert!(shown, "#{id}: “{}” passed without proof", k.text);
        }
        if t.started_ms.is_some() {
            // Of one the person wanted tested properly they are still being written.
            assert!(t.checks_locked || t.checks.is_empty(), "#{id} started with open checks");
        }
        for l in t.links.iter().filter(|l| !l.removed) {
            let other = &state.tasks[&l.task.unwrap()];
            assert!(other.links.iter().any(|o| o.id == l.id && o.task == Some(id)), "a link of #{id} has one end");
        }
    }
    let numbers: Vec<u32> = state.versions.iter().map(|v| v.number).collect();
    assert!(numbers.windows(2).all(|w| w[0] < w[1]), "versions out of order: {numbers:?}");
    // A number claimed for a commit that is not recorded yet is the only gap there may be.
    let mut taken: Vec<u32> = numbers.iter().copied().chain(state.book.claimed.keys().copied()).collect();
    taken.sort_unstable();
    assert_eq!(taken, (1..=taken.len() as u32).collect::<Vec<_>>());
    for at in state.versions.iter().map(|v| &v.repository).collect::<BTreeSet<_>>() {
        let there = || state.versions.iter().filter(|v| v.repository == *at);
        let newest = there().map(|v| v.number).max();
        assert_eq!(there().filter(|v| v.current).map(|v| v.number).collect::<Vec<_>>(), Vec::from_iter(newest));
    }
    for d in state.decisions.iter().filter(|d| d.state == DecisionState::Waiting) {
        assert!(d.options.len() >= 2, "{} can't be answered", d.question);
    }
    // Whatever the record holds can be shown.
    let shown = view::snapshot(state, crate::kinds::built_in().remove(0), here(), state.alive_ms);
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
    let result = |proof: Vec<Proof>, state| CheckResult {
        check: "c1".into(),
        state,
        note: None,
        expected: None,
        proof,
        cause: None,
    };
    let report = |candidate: &str, results| FactoryAction::Report {
        task: id,
        candidate: candidate.into(),
        results,
        note: String::new(),
        defects: vec![],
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
fn the_person_has_checks_run_again() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Drag"));
    let again = |checks: &[&str]| FactoryAction::RunChecks {
        task: id,
        checks: checks.iter().map(|k| (*k).to_owned()).collect(),
    };
    assert!(w.you(again(&[])).is_err(), "nothing is built yet");
    w.state.tasks.get_mut(&id).unwrap().person_judges = vec!["Does it feel right?".into()];
    w.build(id);
    assert_eq!(w.is(id), TaskState::NeedsYou);
    let first = &w.task(id).checks[0];
    assert_eq!((first.by.as_deref(), first.at_ms.is_some()), (Some("Tester-1"), true));
    assert!(w.you(again(&["c9"])).is_err());
    assert!(w.by("Lead", again(&[])).is_err());

    w.you(again(&["c1"])).unwrap();
    assert_eq!(w.state.waiting().count(), 0, "the question is taken back");
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Testing, Some("Tester-1")));
    let states: Vec<CheckState> = w.task(id).checks.iter().map(|k| k.state).collect();
    assert_eq!(states, [CheckState::NotRun, CheckState::Passed]);
    assert!(w.task(id).checks[0].by.is_none() && w.task(id).checks[0].proof.is_empty());
    // Whoever tests it is told, and nobody else is brought in.
    w.start_all();
    w.you(again(&[])).unwrap();
    assert_eq!(w.task(id).holder(), Some("Tester-1"));
    assert!(w.task(id).checks.iter().all(|k| k.state == CheckState::NotRun));
    w.report(id, &[]).unwrap();
    assert_eq!(w.is(id), TaskState::NeedsYou);
    assert_eq!(w.state.waiting().count(), 1, "it is asked again");
}

#[test]
fn what_is_being_put_right_is_not_run_again() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Drag"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let mut results = w.all(id, CheckState::Failed, Some(FailureCause::Product));
    results[1].state = CheckState::Passed;
    w.reports(id, results, vec![]).unwrap();
    assert_eq!(w.is(id), TaskState::Building);
    let check = &w.task(id).checks[0];
    assert_eq!((check.cause, check.by.as_deref()), (Some(FailureCause::Product), Some("Tester-1")));
    assert_eq!(w.task(id).checks[1].cause, None);
    let error = w.you(FactoryAction::RunChecks { task: id, checks: vec![] }).unwrap_err();
    assert!(error.message.contains("put right"), "{}", error.message);
}

#[test]
fn a_check_recorded_by_an_earlier_build_is_read() {
    let old = r#"{"id":"c1","text":"It opens","state":"passed","note":null,"expected":null,"candidate":"A","proof":[],"fromComment":false}"#;
    let check: TaskCheck = serde_json::from_str(old).unwrap();
    assert_eq!((check.cause, check.by, check.at_ms), (None, None, None));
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
fn the_lead_is_told_once_of_a_card_the_person_made_without_checks() {
    let mut w = World::new(1, 1);
    let bare = NewTask { checks: vec![], ..new_task("Gift cards") };
    let id: u32 = w.you(FactoryAction::AddTask { task: bare }).unwrap().unwrap().parse().unwrap();
    assert_eq!(w.task(id).card.hold.as_ref().unwrap().text, "Its checks are not written yet.");
    assert_eq!(told_lead(&w, &format!("#{id} “Gift cards”")), 1);
    assert_eq!(told_lead(&w, "add no other one"), 0, "the Lead still plans here");
    assert!(w.effects.iter().any(|e| matches!(&e.kind, EffectKind::Wake { member, .. } if member == "Lead")));
    // What has its checks, and what the Lead made, needs no word.
    w.you(FactoryAction::AddTask { task: new_task("Opening hours") }).unwrap();
    w.add(NewTask { checks: vec![], ..new_task("Receipts") });
    assert_eq!(told_lead(&w, "before you write its checks"), 1);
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
fn a_silent_member_is_seen_and_starts_again_when_the_person_says_so() {
    let mut w = World::new(2, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let silence = |w: &World| view::task(&w.state, id).unwrap().silence;
    assert_eq!(silence(&w), None);
    let heard = w.task(id).lease.as_ref().unwrap().until_ms - LEASE_MS;
    w.tick(LEASE_MS + 1.0);
    let found = silence(&w).unwrap();
    assert_eq!((found.member.as_str(), found.since_ms, found.restarts), ("Builder-1", heard, 1));
    w.start_all();

    w.you(FactoryAction::Restart { task: id }).unwrap();
    assert_eq!(silence(&w), None);
    let kinds: Vec<&EffectKind> = w.effects.iter().filter(|e| e.task == Some(id)).map(|e| &e.kind).collect();
    let member = || "Builder-1".to_owned();
    // The turn that hangs ends before the new one begins.
    assert_eq!(kinds, [&EffectKind::EndTurn { member: member() }, &EffectKind::StartWork { member: member() }]);
    w.you(FactoryAction::Restart { task: id }).unwrap();
    assert_eq!(w.effects.iter().filter(|e| e.task == Some(id)).count(), 2, "once is enough");
    assert_eq!(w.task(id).failed_restarts, 0);

    // Somebody else takes it over instead.
    w.start_all();
    w.tick(LEASE_MS + 1.0);
    w.you(FactoryAction::Assign { task: id, member: "Builder".into() }).unwrap();
    assert_eq!((w.task(id).holder(), silence(&w)), (Some("Builder-2"), None));
}

#[test]
fn starting_a_held_task_again_takes_the_question_back() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    for _ in 0..4 {
        w.tick(LEASE_MS + 1.0);
        w.start_all();
    }
    assert_eq!((w.is(id), w.decision().kind), (TaskState::NeedsYou, DecisionKind::Stuck));
    w.you(FactoryAction::Restart { task: id }).unwrap();
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0));
    w.you(FactoryAction::SetAside { task: id, reason: "Later".into() }).unwrap();
    assert_eq!(w.you(FactoryAction::Restart { task: id }).unwrap_err().kind, ErrorKind::InvalidInput);
}

impl World {
    /// Built and passed, and what landed meanwhile changed the same lines.
    fn conflicts(&mut self, id: u32) {
        self.start_all();
        self.hand_over(id, &["src/a.ts"], "").unwrap();
        self.start_all();
        self.report(id, &[]).unwrap();
        let e = self.take(|k| matches!(k, EffectKind::Integrate { .. })).expect("nothing to integrate");
        let (reason, proof, files) = ("it conflicts".to_owned(), vec![proof("diff")], vec!["src/a.ts".to_owned()]);
        self.end(&e, EffectOutcome::Rejected { reason, proof, conflict: true, files, fault: None, failed: None });
    }
}

#[test]
fn a_merge_nobody_can_make_alone_is_the_persons_question_after_the_builder_tried() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    for _ in 0..2 {
        w.conflicts(id);
        assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0), "the Builder joins it first");
        let conflict = view::task(&w.state, id).unwrap().conflict.unwrap();
        assert_eq!((conflict.branch.as_str(), conflict.files.len(), conflict.with_person), ("main", 1, false));
        assert_eq!(conflict.proof.unwrap().digest, "diff");
    }
    w.conflicts(id);
    let d = w.decision();
    assert!(d.id.starts_with("merge-") && d.kind == DecisionKind::Stuck, "{d:?}");
    assert_eq!((w.is(id), w.task(id).holder(), w.task(id).attempts), (TaskState::NeedsYou, None, 0));
    assert!(w.task(id).conflict.as_ref().unwrap().with_person);

    w.answer("open", None).unwrap();
    w.answer("merged", None).unwrap();
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    assert!(w.state.messages.iter().any(|m| m.text.contains("The person brought main and #1 together")));
    w.build(id);
    assert_eq!((w.is(id), w.task(id).conflict.is_none()), (TaskState::Done, true));
}

#[test]
fn the_person_can_take_a_merge_over_and_give_it_back() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    assert_eq!(w.you(FactoryAction::TakeMerge { task: id }).unwrap_err().kind, ErrorKind::InvalidInput);
    w.conflicts(id);
    w.start_all();
    assert!(w.by("Lead", FactoryAction::TakeMerge { task: id }).is_err(), "it is the person's to take");
    for _ in 0..2 {
        w.you(FactoryAction::TakeMerge { task: id }).unwrap();
        assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::NeedsYou, 1));
        w.answer("builder", Some("Keep what is on main")).unwrap();
        assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0));
        assert!(w.state.messages.iter().any(|m| m.text.contains("The person says: Keep what is on main")));
        w.start_all();
    }
}

#[test]
fn the_question_who_gives_way_in_a_merge_offers_both_sides_and_waits_while_the_merge_is_open() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let offered = |w: &World| w.decision().options.iter().map(|o| o.label.clone()).collect::<Vec<_>>();
    for (chosen, said) in [("takeBranch", "keep what main has"), ("takeTask", "keep what #1 has")] {
        w.conflicts(id);
        while w.state.waiting().count() == 0 {
            w.conflicts(id);
        }
        assert_eq!(w.decision().question, "Main changed the same lines. Which ones stay?");
        assert_eq!(offered(&w), ["Open the Merge", "Take Main", "Take the Task's"]);
        // Opening it decides nothing: the same question waits for the person to say that it is done.
        let asked = w.decision();
        w.answer("open", None).unwrap();
        assert_eq!((w.decision().id, w.decision().revision > asked.revision), (asked.id, true));
        assert_eq!(offered(&w), ["I Merged It", "Open the Merge", "Let the Builder Do It"]);
        assert_eq!(w.is(id), TaskState::NeedsYou);
        w.answer("builder", None).unwrap();

        while w.state.waiting().count() == 0 {
            w.conflicts(id);
        }
        w.answer(chosen, None).unwrap();
        assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Building, 0));
        assert!(w.state.messages.iter().any(|m| m.text.contains(said)), "{chosen}");
    }
}

#[test]
fn a_task_stored_before_merges_and_silence_were_kept_still_loads() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let mut stored = serde_json::to_value(w.task(id)).unwrap();
    for field in ["conflict", "silentMs"] {
        assert!(stored.as_object_mut().unwrap().remove(field).is_some(), "{field}");
    }
    let back: TaskRecord = serde_json::from_value(stored).unwrap();
    assert_eq!(&back, w.task(id));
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
    assert!(
        w.act(&old, FactoryAction::Handover { task: id, note: String::new(), tests: vec![], person: None }).is_err()
    );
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
    let model = |role: Role| {
        let r = w.state.team.iter().find(|r| r.role == role).unwrap();
        (r.model.as_deref().unwrap(), r.effort.as_deref())
    };
    assert_eq!(model(Role::Lead), ("claude-opus-5-6", Some("high")));
    assert_eq!(model(Role::Builder), ("claude-opus-5-5", None), "the person picked this one");
    assert_eq!(model(Role::Tester), ("claude-sonnet-5-6", Some("medium")));
    // Picked again later, it stays.
    first(&mut w);
    w.tick(1.0);
    assert_eq!(w.state.team[0].model.as_deref(), Some("claude-fable-5-2"));
}

#[test]
fn a_reviewer_from_the_first_two_editions_gets_the_strongest_model_once() {
    let reviewer = |w: &World| {
        let r = w.state.team.iter().find(|r| r.role == Role::Reviewer).unwrap();
        (r.model.clone().unwrap(), r.effort.clone(), r.fallback.clone())
    };
    // The usual world has no Reviewer.
    let world = || {
        let mut w = World::new(1, 1);
        w.state.team = default_team();
        w.state.members = members_of(&w.state.team, &w.state.limits);
        w
    };
    let before = |w: &mut World, model: &str| {
        let r = w.state.team.iter_mut().find(|r| r.role == Role::Reviewer).unwrap();
        (r.model, r.effort) = (Some(model.into()), None);
    };
    for edition in [0, 1] {
        let mut w = world();
        let (_, model) = crate::setup::SECOND_MODELS[0];
        before(&mut w, model);
        let lead = w.state.team[0].clone();
        w.state.book.team_edition = edition;
        w.tick(1.0);
        let strongest = ("claude-fable-5-2".to_owned(), Some("high".to_owned()));
        assert_eq!((reviewer(&w).0, reviewer(&w).1), strongest, "from edition {edition}");
        assert_eq!(reviewer(&w).2, ["claude-opus-5-6", "claude-sonnet-5-6"]);
        if edition == 1 {
            assert_eq!(w.state.team[0].model, lead.model, "the first edition's step is not taken again");
        }
        // Picked again later, it stays.
        before(&mut w, model);
        w.tick(1.0);
        assert_eq!(reviewer(&w).0, model);
    }

    let mut w = world();
    before(&mut w, "claude-opus-5-6");
    w.state.book.team_edition = 1;
    w.tick(1.0);
    assert_eq!(reviewer(&w).0, "claude-opus-5-6", "the person picked this one");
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
fn a_member_held_by_the_person_stops_and_goes_on_when_handed_back() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let hold = |hold| FactoryAction::HoldMember { member: "Tester-1".into(), hold };
    let is = |w: &World| w.state.member("Tester-1").unwrap().state;
    assert!(w.by("Lead", hold(true)).is_err(), "only the person takes it");
    w.you(hold(true)).unwrap();
    assert_eq!((is(&w), w.task(id).holder()), (MemberState::Paused, Some("Tester-1")));
    let asked = w.take(|k| *k == EffectKind::HoldMember { member: "Tester-1".into() }).unwrap();
    w.end(&asked, EffectOutcome::Done);
    // Asking twice changes nothing.
    w.you(hold(true)).unwrap();
    assert!(w.take(|k| matches!(k, EffectKind::HoldMember { .. })).is_none());
    // Its silence is no fault, and nobody wakes it.
    w.you(text(id, "@Tester try it on a small screen")).unwrap();
    w.tick(LEASE_MS * 3.0);
    let about_it = |e: &Effect| match &e.kind {
        EffectKind::Wake { member, .. } | EffectKind::StartWork { member } => member == "Tester-1",
        _ => false,
    };
    assert!(!w.effects.iter().any(about_it), "{:?}", w.effects);
    assert_eq!((w.task(id).failed_restarts, is(&w)), (0, MemberState::Paused));

    w.you(hold(false)).unwrap();
    assert_eq!(is(&w), MemberState::Working);
    assert!(w.take(|k| *k == EffectKind::FreeMember { member: "Tester-1".into() }).is_some());
    assert!(w.effects.iter().any(about_it), "what was asked meanwhile waits for nobody");
    w.report(id, &[]).unwrap();
    assert_eq!(w.task(id).holder(), None);
}

#[test]
fn a_hold_ends_with_its_task_and_with_the_host() {
    let mut w = World::new(1, 1);
    let hold = || FactoryAction::HoldMember { member: "Builder-1".into(), hold: true };
    assert!(w.you(hold()).is_err(), "it works on nothing");
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.you(hold()).unwrap();
    w.you(FactoryAction::SetAside { task: id, reason: "Later".into() }).unwrap();
    assert!(w.state.book.held.is_empty());
    let next = w.add(new_task("Next"));
    w.start_all();
    assert_eq!(w.task(next).holder(), Some("Builder-1"));
    w.you(hold()).unwrap();
    w.change(&Actor::Host, None, |c| {
        super::resume(c, true);
        Ok(())
    })
    .unwrap();
    assert!(w.state.book.held.is_empty());
    assert_eq!(w.state.member("Builder-1").unwrap().state, MemberState::Working);
}

#[test]
fn the_last_steps_are_kept_with_what_was_recorded_in_them() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let step = |w: &mut World, text: &str| {
        w.change(&Actor::Host, None, |c| {
            end_step(c, id)?;
            begin_step(c, id, text, None)
        })
        .unwrap();
    };
    let ran = |w: &mut World, digest: &str, passed| {
        w.change(&Actor::Host, None, |c| proved(c, id, vec![proof(digest)], passed)).unwrap();
    };
    for n in 0..STEPS_KEPT + 2 {
        step(&mut w, &format!("Step {n}"));
    }
    ran(&mut w, "a", Some(true));
    ran(&mut w, "a", None);
    ran(&mut w, "b", Some(false));
    ran(&mut w, "c", Some(true));
    let steps = view::task(&w.state, id).unwrap().steps;
    assert_eq!((steps.len(), steps[0].text.as_str()), (STEPS_KEPT, "Step 2"));
    assert!(steps[..STEPS_KEPT - 1].iter().all(|s| s.ended_ms.is_some() && s.passed.is_none()));
    let last = steps.last().unwrap();
    let digests: Vec<&str> = last.proof.iter().map(|p| p.digest.as_str()).collect();
    assert_eq!((last.ended_ms, last.passed, digests), (None, Some(false), vec!["a", "b", "c"]));
    // The next one who has the task starts its own list.
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    assert!(w.task(id).steps.is_empty());
}

#[test]
fn a_record_from_before_holds_and_kept_steps_still_loads() {
    let mut w = World::new(1, 1);
    w.add(new_task("Sign in"));
    let mut old = serde_json::to_value(&w.state).unwrap();
    old["book"].as_object_mut().unwrap().remove("held").unwrap();
    let mut task = serde_json::to_value(w.task(1)).unwrap();
    task.as_object_mut().unwrap().remove("steps").unwrap();
    let book: Book = serde_json::from_value(old["book"].take()).unwrap();
    assert_eq!(book, w.state.book);
    assert_eq!(serde_json::from_value::<TaskRecord>(task).unwrap(), w.state.tasks[&1]);
}

#[test]
fn a_record_of_format_1_loads_and_what_is_new_has_its_default() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Refuse orders after closing"));
    let without = |value: &mut serde_json::Value, fields: &[&str]| {
        for field in fields {
            assert!(value.as_object_mut().unwrap().remove(*field).is_some(), "{field}");
        }
    };
    let mut old = serde_json::to_value(&w.state).unwrap();
    without(&mut old, &["startedMs", "outward"]);
    without(&mut old["delegation"], &["commit", "ownFiles"]);
    let task = &mut old["tasks"][id.to_string()];
    let new = [
        "overview",
        "sheet",
        "movesWanted",
        "notSecret",
        "sheetDecided",
        "workspaceMs",
        "ticketMoves",
        "startCommit",
        "leftPatch",
    ];
    without(task, &new);
    without(&mut task["card"], &["own"]);
    let back: State = serde_json::from_value(old).unwrap();
    assert_eq!(back, w.state);

    assert_eq!((back.started_ms, back.outward), (None, None));
    assert_eq!((back.delegation.commit, back.delegation.own_files), (CommitRules::default(), OwnFiles::InHistory));
    let task = &back.tasks[&id];
    assert_eq!((&task.overview, &task.sheet, &task.card.own), (&None, &None, &None));
    assert!(task.moves_wanted.is_empty() && task.not_secret.is_empty() && task.sheet_decided.is_empty());
    assert!(task.ticket_moves.is_empty());
    assert_eq!((task.workspace_ms, &task.start_commit, &task.left_patch), (None, &None, &None));
}

#[test]
fn what_an_earlier_version_wrote_is_read_with_defaults() {
    fn read<T: serde::de::DeserializeOwned>(old: &str) -> T {
        serde_json::from_str(old).unwrap()
    }
    let handed: Delegation = read(
        r#"{"goal":"Orders","mayChange":["src/**"],"byRequest":[],"protected":[],"alwaysAsk":[],"autoLand":true,
            "branch":"main","leadMayAddTasks":true,"leadMayAddSpecialists":true}"#,
    );
    assert_eq!((handed.own_files, handed.landing), (OwnFiles::InHistory, LandingMode::Merge));
    let rules = handed.commit;
    assert_eq!(rules.never, [".openidea/**", ".env*", "*.pem", "*.key", "test-results/**", "tmp/**"]);
    assert_eq!(
        (rules.larger_than_kb, rules.group, rules.message, rules.last_line),
        (1024, CommitGroup::Concern, CommitMessageStyle::History, CommitLastLine::Nothing)
    );

    let found: FoundTask = read(
        r#"{"id":"branch:card-deposits","title":"Card deposits","size":"medium","priority":"normal","state":"started",
            "origin":"A branch","who":"","sources":[],"commits":[],"checks":[],"partial":false,"accepted":true}"#,
    );
    assert_eq!(
        (found.whose, found.column, found.order, found.number),
        (FoundWhose::You, TaskState::Planned, None, None)
    );
    assert!(found.work.is_none() && found.drafted.is_empty() && found.evidence.is_empty());

    let about: TalkAbout = read(r##"{"label":"#52","task":52,"ticket":null,"file":null,"quote":null}"##);
    assert_eq!((about.place, about.of), (None, None));
    let pr: PullRequest = read(
        r#"{"provider":"azureDevOps","id":8768,"url":null,"title":"Late orders","source":"fix/late","target":"main",
            "state":"open","approvals":1,"rejections":0,"checks":"build running","threads":0,"candidate":"A",
            "pushed":"c","mergeCommit":null,"openedMs":1,"checkedMs":null}"#,
    );
    assert_eq!((pr.required, pr.build, pr.build_url), (None, None, None));
    let part: UsagePart = read(
        r#"{"place":"main","name":"orders","task":null,"member":null,"role":null,"cpuCores":1,"memoryGb":2,"diskGb":null}"#,
    );
    assert_eq!((part.agents_cpu, part.agents_memory_gb), (None, None));
    let waits: WaitingStart = read(
        r#"{"kind":"build","task":52,"member":"Builder-1","what":"dotnet build","reason":"memory","text":"Waits","sinceMs":1}"#,
    );
    assert_eq!((waits.id, waits.yours, waits.config, waits.place), (None, false, None, None));
    let rule: HealthRule = read(
        r#"{"id":"r","source":"lesson","about":null,"title":"Test each edge","by":"You","atMs":1,"tasks":[],
            "before":{"hits":0,"of":0,"ms":null},"since":{"hits":0,"of":0,"ms":null}}"#,
    );
    assert!(rule.name.is_none() && rule.group.is_none() && rule.text.is_none() && rule.earlier.is_empty());
    let model: RetroModel =
        read(r#"{"work":"Small","model":"claude-sonnet-5-6","tasks":[52],"sentBack":0,"costUsd":null}"#);
    assert_eq!((model.size, model.at_least_usd), (None, None));
    assert_eq!(read::<RetroTime>(r#"{"what":"Building","ms":5}"#).span, None);
}

#[test]
fn when_a_workspace_was_made_is_noted_once() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let e = w.take(|k| matches!(k, EffectKind::StartWork { .. })).unwrap();
    let EffectKind::StartWork { member } = e.kind.clone() else { unreachable!() };
    let started = |worktree: Option<&str>| EffectOutcome::Started {
        member: member.clone(),
        session: "s".into(),
        worktree: worktree.map(|at| ide_core::IpcPath(at.into())),
        branch: None,
    };
    w.end(&e, started(None));
    assert_eq!(w.task(id).workspace_ms, None, "there is none yet");
    w.end(&e, started(Some("/copies/1")));
    let made = Some(w.now);
    assert_eq!(w.task(id).workspace_ms, made);
    w.end(&e, started(Some("/copies/1")));
    assert_eq!(view::task(&w.state, id).unwrap().workspace_ms, made, "it is the same one");
    // A record from before has the workspace, and nobody knows since when.
    w.state.tasks.get_mut(&id).unwrap().workspace_ms = None;
    w.end(&e, started(Some("/copies/1")));
    assert_eq!(w.task(id).workspace_ms, None);
}

#[test]
fn a_start_can_be_undone_until_something_is_finished_or_leaves_the_project() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let undoable = |state: &State| {
        let shown = view::snapshot(state, crate::kinds::built_in().remove(0), here(), state.alive_ms);
        assert_eq!(shown.started_ms, state.started_ms);
        shown.start_can_be_undone
    };
    assert!(!undoable(&w.state), "a record from before does not say what left the project");
    w.state.started_ms = Some(w.now);
    assert!(undoable(&w.state));
    let mut told = w.state.clone();
    told.outward = Some("A pull request was opened for ORD-733".into());
    assert!(!undoable(&told));
    w.build(id);
    assert_eq!(w.is(id), TaskState::Done);
    assert!(!undoable(&w.state));
}

#[test]
fn the_page_of_a_task_has_its_sheet_and_the_moves_of_its_ticket() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Refuse orders after closing"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    let before = view::task(&w.state, id).unwrap();
    super::scenarios::with_sheet(&mut w.state, id);
    let moved = TicketMove {
        from: Some("To Do".into()),
        to: "In Progress".into(),
        by: TicketMover::You,
        who: None,
        at_ms: w.now,
    };
    w.state.tasks.get_mut(&id).unwrap().ticket_moves.push(moved.clone());
    let after = view::task(&w.state, id).unwrap();
    assert!(before.ticket_moves.is_empty());
    assert_eq!(after.ticket_moves, [moved]);
    let sheet = after.sheet.unwrap();
    assert_eq!((sheet.candidate.as_deref(), sheet.commits.len(), sheet.left.len()), (Some("A"), 1, 3));
}

#[test]
fn a_step_that_failed_says_how_often_only_when_it_was_tried_again() {
    let candidate = || "A".to_owned();
    for (kind, once, often) in [
        (
            EffectKind::StartWork { member: "Builder-1".into() },
            "The work could not be started: It holds a secret",
            "The work could not be started, 3 times in a row: It holds a secret",
        ),
        (
            EffectKind::Integrate { candidate: candidate() },
            "Merging it failed: It holds a secret",
            "Merging it failed 3 times: It holds a secret",
        ),
        (
            EffectKind::OpenPullRequest { candidate: candidate() },
            "Opening the pull request failed: It holds a secret",
            "Opening the pull request failed 3 times: It holds a secret",
        ),
        (
            EffectKind::PushUpdate { candidate: candidate() },
            "Pushing to the pull request failed: It holds a secret",
            "Pushing to the pull request failed 3 times: It holds a secret",
        ),
    ] {
        for (attempts, said) in [(1, once), (3, often)] {
            let mut w = World::new(1, 1);
            let id = w.add(new_task("Sign in"));
            let mut step = w.take(|k| matches!(k, EffectKind::StartWork { .. })).unwrap();
            // A merge or a pull request concerns the task only while its candidate has passed.
            if !matches!(kind, EffectKind::StartWork { .. }) {
                w.end(&step, EffectOutcome::Done);
                w.hand_over(id, &["src/a.ts"], "").unwrap();
                w.start_all();
                w.report(id, &[]).unwrap();
                step = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
            }
            let failed = Effect { kind: kind.clone(), attempts, ..step };
            w.end(&failed, EffectOutcome::Failed { reason: "It holds a secret".into() });
            assert_eq!(w.is(id), TaskState::NeedsYou);
            assert_eq!(w.task(id).card.hold.as_ref().unwrap().text, said);
            assert_eq!(w.state.waiting().next().unwrap().why.as_deref(), Some(said));
        }
    }
}

#[test]
fn only_the_person_has_old_saved_files_removed_and_only_when_they_say_so() {
    let mut w = World::new(1, 1);
    let mut cleanup = |by: Option<&str>, action: FactoryAction| {
        w.effects.clear();
        match by {
            Some(name) => w.by(name, action),
            None => w.you(action),
        }
        .map(|_| w.take(|k| matches!(k, EffectKind::CleanUp { .. })).unwrap().kind)
    };
    let with = |old_saved| FactoryAction::CleanUp { old_saved };
    let kind = |old_saved| EffectKind::CleanUp { task: None, old_saved, by_person: true };
    assert_eq!(cleanup(None, with(true)).unwrap(), kind(true));
    assert_eq!(cleanup(None, with(false)).unwrap(), kind(false));
    assert_eq!(cleanup(Some("Lead"), with(true)).unwrap_err().kind, ErrorKind::PermissionDenied);
    // Folders that moved tasks left behind go only on the person's word, too.
    let by_lead = EffectKind::CleanUp { task: None, old_saved: false, by_person: false };
    assert_eq!(cleanup(Some("Lead"), with(false)).unwrap(), by_lead);

    // An older window, and a cleanup that was stored before there was the choice.
    let asked: FactoryAction = serde_json::from_str(r#"{"type":"cleanUp"}"#).unwrap();
    assert_eq!(cleanup(None, asked).unwrap(), kind(false));
    let mut stored = serde_json::to_value(kind(true)).unwrap();
    for new in ["oldSaved", "byPerson"] {
        assert!(stored.as_object_mut().unwrap().remove(new).is_some());
    }
    assert_eq!(serde_json::from_value::<EffectKind>(stored).unwrap(), by_lead);
}

#[test]
fn a_cleanup_says_how_much_the_old_saved_files_take() {
    let old = r#"{"atMs":1,"freedBytes":0,"reclaimed":[],"kept":[],"leftAlone":[]}"#;
    let receipt: CleanupReceipt = serde_json::from_str(old).unwrap();
    assert_eq!(receipt.old_saved_bytes, None);
    let shown = serde_json::to_value(CleanupReceipt { old_saved_bytes: Some(2048.0), ..receipt }).unwrap();
    assert_eq!(shown["oldSavedBytes"], 2048.0);
}

#[test]
fn a_card_says_what_was_committed_until_the_first_check_has_run() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Refuse orders after closing"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let line = |w: &World| view::task(&w.state, id).unwrap().card.line;
    assert_eq!((w.is(id), line(&w).as_str()), (TaskState::Testing, "Being tried out."), "nothing was sorted");

    super::scenarios::with_sheet(&mut w.state, id);
    let task = w.state.tasks.get_mut(&id).unwrap();
    let sheet = task.sheet.as_mut().unwrap();
    let second = SheetCommit { commit: "second".into(), ..sheet.commits[0].clone() };
    sheet.commits.push(second);
    task.card.line = commits::checks_run(task);
    assert_eq!(line(&w), "2 commits. The checks run");

    w.state.tasks.get_mut(&id).unwrap().checks[0].state = CheckState::Passed;
    assert_eq!(line(&w), "One check passed.");
}

#[test]
fn the_text_of_a_pull_request_names_no_number_of_the_factory() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Refuse late orders"));
    w.state.title = "Orders".into();
    let ticket = Ticket {
        key: "ORD-733".into(),
        title: "Refuse late orders".into(),
        kind: None,
        url: Some("https://jira.example.org/browse/ORD-733".into()),
    };
    for ticket in [None, Some(ticket)] {
        w.state.tasks.get_mut(&id).unwrap().ticket.clone_from(&ticket);
        let (title, body) = review::text(&w.state, w.task(id));
        assert!(!title.contains('#') && !body.contains("task #"), "{title}\n{body}");
        assert!(body.ends_with("\n\nBuilt and tested by the Orders software factory."), "{body}");
        assert_eq!(body.contains("Ticket: ORD-733 (https://jira.example.org/browse/ORD-733)"), ticket.is_some());
        assert_eq!(title.starts_with("[ORD-733] "), ticket.is_some());
    }
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    let letter = w.task(id).candidate().unwrap().letter.clone();
    let (_, body) = review::text(&w.state, w.task(id));
    assert!(body.ends_with(&format!("software factory (candidate {letter}).")) && !body.contains("task #"), "{body}");
}

#[test]
fn a_card_of_the_persons_own_work_says_what_is_there_and_stays_theirs() {
    let mut w = World::new(1, 1);
    let id = w.add(NewTask { checks: vec![], ..new_task("Card deposits") });
    let own = OwnWork {
        kind: OwnWorkKind::Branch,
        label: "card-deposits".into(),
        branch: Some("card-deposits".into()),
        commit: Some("c".into()),
        commits: 6,
        uncommitted: 1,
        last_ms: None,
        session: None,
        agent: None,
        pull_request: None,
        url: None,
        threads: 0,
        author: None,
        asks_review: false,
    };
    let mut said = |own: OwnWork| {
        let task = w.state.tasks.get_mut(&id).unwrap();
        task.card.hold = None;
        task.card.own = Some(own);
        assert!(task.is_mirror());
        view::task(&w.state, id).unwrap().card.line
    };
    assert_eq!(said(own.clone()), "Your branch, 6 commits, 1 file not committed");
    let talk = OwnWork {
        kind: OwnWorkKind::Conversation,
        agent: Some("Claude".into()),
        commits: 0,
        uncommitted: 3,
        ..own.clone()
    };
    assert_eq!(said(talk), "You and Claude, 3 files not committed");
    let request = OwnWork { kind: OwnWorkKind::PullRequest, uncommitted: 0, threads: 2, ..own };
    assert_eq!(said(request.clone()), "Your pull request, 2 comments to answer");
    let asked = OwnWork { asks_review: true, author: Some("Noor Bakr".into()), ..request };
    assert_eq!(said(asked), "Noor Bakr asks for your review");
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
        CheckResult {
            check: "c1".into(),
            state: CheckState::Passed,
            note: None,
            expected: None,
            proof: vec![run],
            cause: None,
        },
        CheckResult {
            check: "c2".into(),
            state: CheckState::NotRun,
            note: Some("Only a size changed".into()),
            expected: None,
            proof: vec![],
            cause: None,
        },
    ];
    w.by(
        "Tester-1",
        FactoryAction::Report { task: id, candidate: "B".into(), results, note: String::new(), defects: vec![] },
    )
    .unwrap();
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
    w.end(
        &e,
        EffectOutcome::Rejected {
            reason: "The suite fails: login".into(),
            proof: vec![],
            conflict: false,
            files: vec![],
            fault: None,
            failed: None,
        },
    );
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
        CheckResult {
            check: "c1".into(),
            state: CheckState::Passed,
            note: None,
            expected: None,
            proof: vec![run],
            cause: None,
        },
        CheckResult {
            check: "c2".into(),
            state: CheckState::NoRunner,
            note: Some("No phone".into()),
            expected: None,
            proof: vec![],
            cause: None,
        },
    ];
    w.reports(id, results.clone(), vec![]).unwrap();
    assert!(w.task(id).card.hold.is_none(), "it is tried once more from a clean start");
    assert_eq!(told_lead(&w, "No phone"), 0);
    for _ in 0..2 {
        w.start_all();
        w.reports(id, vec![results[1].clone()], vec![]).unwrap();
    }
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
        machine: None,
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
    match dice.roll(33) {
        0..=3 => {
            let after = if dice.roll(3) == 0 { vec![task] } else { vec![] };
            let checks = if dice.roll(6) == 0 { vec![] } else { vec!["It opens".into(), "It saves".into()] };
            // No dice are thrown with one repository, so that those games stay the same.
            let repository = state.repositories.first().filter(|_| dice.roll(2) == 0).map(|r| r.id.clone());
            let new = new_task(&format!("Task {}", dice.roll(1000)));
            (lead, A::AddTask { task: NewTask { after, checks, repository, ..new } })
        }
        4 => (lead, A::Assign { task, member: name }),
        5 => (person, A::SetAside { task, reason: "Later".into() }),
        6 => match dice.roll(2) {
            0 => (person, A::RunChecks { task, checks: vec![] }),
            _ => (lead, A::TakeBack { task }),
        },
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
        23 => (person, A::HoldMember { member: name, hold: dice.roll(2) == 0 }),
        24 => (person, A::Restart { task }),
        25 => (person, A::TakeMerge { task }),
        26 => (person, A::AskLead { text: "What now?".into(), about: None, proof: vec![] }),
        27 => {
            let source = *dice.pick(&[TaskCommentSource::Jira, TaskCommentSource::PullRequest]).unwrap();
            (person, A::CommentWrite { task, source, text: "Thanks".into() })
        }
        28 => {
            let written: Vec<String> =
                state.tasks.get(&task).map(|t| t.comments.iter().map(|c| c.id.clone()).collect()).unwrap_or_default();
            match dice.pick(&written) {
                Some(comment) if dice.roll(2) == 0 => (person, A::CommentDiscard { task, comment: comment.clone() }),
                Some(comment) => {
                    (person, A::CommentThread { task, comment: comment.clone(), status: TaskThreadStatus::Resolved })
                }
                None => (person, A::MarkSeen { tasks: vec![task] }),
            }
        }
        29 => (person, A::SetTaskServers { task, off: vec!["jira".into()] }),
        30 => (person, A::MarkDone { tasks: vec![task], message: None }),
        31 => (person, A::Reopen { tasks: vec![task], message: None }),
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
                            (EffectKind::Integrate { .. }, 1) => EffectOutcome::Rejected {
                                reason: "Suite".into(),
                                proof: vec![],
                                conflict: false,
                                files: vec![],
                                fault: None,
                                failed: None,
                            },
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
        w.end(
            &e,
            EffectOutcome::Rejected {
                reason: "the tests fail with it".into(),
                proof: vec![],
                conflict: false,
                files: vec![],
                fault: None,
                failed: None,
            },
        );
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
    let asked = "Nothing is planned or being built";
    assert_eq!(told_lead(&w, asked), 1);
    w.tick(PICKUP_MS / 2.0);
    assert_eq!(told_lead(&w, asked), 1, "the same board is brought up once");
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
    assert_eq!(told_lead(&w, asked), 1, "work is still going on");
    w.build(second);
    assert_eq!(told_lead(&w, "two tasks are done"), 1);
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
    assert_eq!(told_lead(&w, "the goal is not met"), 2);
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
    assert!(w.by("Builder-1", finish(&[id])).is_err());

    // The factory has it tried by itself, against the person's own lines.
    w.by("Lead", finish(&[id])).unwrap();
    let whole = w.trial();
    assert_eq!(w.task(whole).checks.iter().map(|k| k.text.as_str()).collect::<Vec<_>>(), ["Booking"]);
    w.by("Lead", finish(&[id])).unwrap();
    assert_eq!(w.state.tasks.len(), 2, "asked twice, tried once");
    w.start_all();
    w.report(whole, &[]).unwrap();
    assert_eq!((w.is(whole), w.task(whole).card.version, w.state.versions.len()), (TaskState::Done, None, 1));
    assert!(w.state.plan.met.is_none(), "the person has the last word");
    w.prepared();
    let asked = w.decision();
    assert!(asked.why.as_deref().unwrap().contains("/copies/try"), "{asked:?}");
    w.answer("keep", None).unwrap();
    assert_eq!(w.state.plan.met.as_ref().unwrap().version, Some(1));
    // Nothing more is asked for, until the person wants something else.
    let before = w.state.messages.len();
    w.tick(24.0 * 60.0 * 60_000.0);
    assert_eq!(w.state.messages.len(), before);
    let change = PlanChange { in_scope: Some(vec!["Booking".into(), "Paying".into()]), ..Default::default() };
    w.you(FactoryAction::SetPlan { revision: 1, change }).unwrap();
    assert!(w.state.plan.met.is_none());
}

#[test]
fn what_only_the_person_can_judge_waits_for_the_finished_product() {
    let mut w = planned(1, &["Booking"]);
    let id = w.add(new_task("Booking"));
    let judges = ["Whether it feels quick.", "Whether the colours fit"].map(str::to_owned).to_vec();
    w.state.tasks.get_mut(&id).unwrap().person_judges = judges;
    w.build(id);
    assert_eq!(w.is(id), TaskState::Done, "nobody waits for it on the way");
    let items = || vec![GoalItem { text: "Booking".into(), tasks: vec![id], note: None }];
    w.by("Lead", FactoryAction::FinishGoal { items: items(), note: "Done".into() }).unwrap();
    let whole = w.trial();
    w.start_all();
    w.report(whole, &[]).unwrap();
    w.prepared();
    let why = w.decision().why.unwrap();
    assert!(why.contains("Only you can judge these:\n\n- Whether it feels quick.\n- Whether the colours fit"), "{why}");
    w.answer("keep", None).unwrap();
    assert!(w.task(id).judged, "and it is not asked again with the next goal");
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
            cause: None,
        }],
        note: String::new(),
        defects: vec![],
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
    assert_eq!(told_lead(&w, "Carry out none of it before they approve it."), 1);
    // It waits for the person: the Lead does not approve it for them.
    let answer = |approve| FactoryAction::AnswerProposal { proposal: effort.id.clone(), approve };
    let built_with = |w: &World| w.state.team.iter().find(|r| r.role == Role::Builder).unwrap().effort.clone();
    assert!(w.by("Lead", answer(true)).is_err() && w.by("Builder-1", answer(true)).is_err());
    assert_eq!(built_with(&w).as_deref(), Some("medium"));
    w.you(answer(true)).unwrap();
    assert_eq!(built_with(&w).as_deref(), Some("high"));
    assert_eq!(told_lead(&w, &format!("Approved: {}. ", effort.title)), 1, "what is in effect it is told");
    w.you(answer(true)).unwrap();
    assert_eq!(told_lead(&w, "Approved: "), 1, "once");
    w.you(answer(false)).unwrap();
    assert_eq!(built_with(&w).as_deref(), Some("medium"));
    assert_eq!(told_lead(&w, "No longer in effect: "), 1);
}

#[test]
fn what_the_newest_look_back_proposes_is_counted_in_health_until_it_is_answered() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    round_trip(&mut w, id, &[0]);
    round_trip(&mut w, id, &[]);
    w.land(id);
    let before = waiting(&w);
    w.change(&Actor::Host, None, |c| goal::look_back_now(c, Some(0.0))).unwrap();
    let retro = w.state.retros.last_mut().unwrap();
    assert_eq!(retro.asked_by, "You");
    retro.proposals = ["testers.2", "effort.high"]
        .map(|key| RetroProposal {
            id: format!("{}/{key}", retro.id),
            title: key.into(),
            why: String::new(),
            from: vec![],
            approved: None,
            effect: None,
        })
        .into();
    let first = retro.proposals[0].id.clone();
    assert_eq!(waiting(&w), before + 2);
    w.you(FactoryAction::AnswerProposal { proposal: first.clone(), approve: false }).unwrap();
    assert_eq!(waiting(&w), before + 1);
    assert_eq!(told_lead(&w, "Declined: "), 1);
    // A no can be taken back, by the person alone.
    let reopen = || FactoryAction::ReopenProposal { proposal: first.clone() };
    assert!(w.by("Lead", reopen()).is_err() && w.by("Builder-1", reopen()).is_err());
    assert_eq!(waiting(&w), before + 1);
    w.you(reopen()).unwrap();
    w.you(reopen()).unwrap();
    assert_eq!(waiting(&w), before + 2);
    assert_eq!(told_lead(&w, "The answer was taken back, and the proposal waits again: "), 1, "once");
    w.you(FactoryAction::AnswerProposal { proposal: first, approve: false }).unwrap();
    // Only the newest counts: an older one is not in Health any more.
    let mut newer = w.state.retros[0].clone();
    newer.proposals.clear();
    w.state.retros.push(newer);
    assert_eq!(waiting(&w), before);
}

/// Three tasks that each came back for the same check: what Health makes of it.
fn keeps_failing() -> (World, HealthSuggestion) {
    let mut w = World::new(1, 1);
    for title in ["Menu", "Tables", "Orders"] {
        assert_eq!(waiting(&w), 0);
        let checks = vec!["It opens".into(), "Each edge is tested".into()];
        let id = w.add(NewTask { checks, ..new_task(title) });
        round_trip(&mut w, id, &[1]);
        round_trip(&mut w, id, &[]);
        w.land(id);
    }
    let found = health::open(&w.state, w.now).remove(0).suggestion;
    assert_eq!(waiting(&w), 1);
    (w, found)
}

fn suggestion(found: &HealthSuggestion, answer: SuggestionAnswer) -> FactoryAction {
    FactoryAction::AnswerSuggestion { suggestion: found.id.clone(), answer }
}

fn shown(w: &World) -> Health {
    health::look(&w.state, &[w.now - LEASE_MS, w.now + 1.0], w.now).unwrap()
}

fn told_person(w: &World) -> Vec<String> {
    let of = |m: &&Message| m.change.as_deref() == Some(health::MESSAGE);
    w.state.messages.iter().filter(of).map(|m| m.text.clone()).collect()
}

pub(crate) fn here() -> FactoryHost {
    FactoryHost {
        kind: HostKind::ThisComputer,
        name: "here".into(),
        connected: true,
        as_of_ms: 0.0,
        enforces_limits: false,
        note: None,
        uncontained: None,
        machine: None,
    }
}

/// What the Lead's window and the dot on the tab say. The page lists the same.
fn waiting(w: &World) -> usize {
    let kind = crate::kinds::built_in().remove(0);
    let count = view::snapshot(&w.state, kind, here(), w.now).health_waiting as usize;
    let health = shown(w);
    assert_eq!(health.suggestions.len() + health.proposals.len() + crate::retro::open(&w.state).count(), count);
    count
}

#[test]
fn an_accepted_suggestion_is_in_new_tasks_until_it_is_undone() {
    let (mut w, found) = keeps_failing();
    assert_eq!(told_person(&w), ["One suggestion waits in Health."]);
    assert_eq!(w.state.waiting().count(), 0, "it is told, not asked");
    assert!(w.by("Lead", suggestion(&found, SuggestionAnswer::Accept)).is_err(), "the person decides");
    let ahead = w.add(new_task("Bills"));
    w.start_all();
    let planned = w.add(new_task("Photos"));

    let made = w.you(suggestion(&found, SuggestionAnswer::Accept)).unwrap().unwrap();
    let change = w.state.changes.iter().find(|c| c.id == made).unwrap().clone();
    assert!(change.undoable && change.what.contains("Each edge is tested"), "{change:?}");
    let after = w.add(new_task("Tips"));
    let has = |w: &World, id: u32| w.task(id).checks.iter().any(|k| k.id == made);
    assert!(!has(&w, ahead), "its checks were locked when it began");
    assert!(has(&w, planned) && has(&w, after));
    let health = shown(&w);
    assert!(health.suggestions.is_empty() && waiting(&w) == 0 && health.kept);
    let rule = &health.rules[0];
    assert_eq!((rule.id.as_str(), rule.source), (made.as_str(), HealthSource::Change));
    assert_eq!((rule.before.hits, rule.before.of, rule.since.of), (3, 3, 0));
    assert!(health::learned(&w.state).unwrap().contains("Each edge is tested"));
    // Said twice by a client that lost the answer: nothing is added twice.
    assert!(w.you(suggestion(&found, SuggestionAnswer::Accept)).is_err());
    assert_eq!(w.state.ledger.checks.len(), 1);

    w.you(FactoryAction::UndoChange { change: made.clone() }).unwrap();
    assert!(w.state.ledger.checks.is_empty() && !has(&w, planned));
    let health = shown(&w);
    assert_eq!((health.rules.len(), health.suggestions.len()), (0, 1), "it is suggested again");
    assert_eq!(told_person(&w).len(), 1, "and not told again");

    // The Undo of the removal: the same rule, counted from when it was agreed to.
    w.now += 60.0 * MINUTE;
    w.you(FactoryAction::PutBack { rule: made.clone() }).unwrap();
    w.you(FactoryAction::PutBack { rule: made.clone() }).unwrap();
    let back = shown(&w).rules.remove(0);
    assert_eq!((back.id, back.at_ms, back.before), (rule.id.clone(), rule.at_ms, rule.before.clone()));
    assert!(has(&w, planned) && w.state.ledger.checks.len() == 1 && waiting(&w) == 0);
    assert!(w.by("Lead", FactoryAction::PutBack { rule: made.clone() }).is_err(), "the person decides");
    w.you(FactoryAction::UndoChange { change: made.clone() }).unwrap();
    assert!(shown(&w).rules.is_empty() && !has(&w, planned), "and it can be removed again");
}

#[test]
fn what_the_factory_learned_is_forgotten_and_put_back() {
    let (mut w, _) = keeps_failing();
    let learned = |w: &World| shown(w).repairs.into_iter().find_map(|r| r.lesson);
    let lesson = learned(&w).expect("work came back and then passed").id;
    let all = shown(&w).repairs.len();
    w.you(FactoryAction::ForgetLesson { lesson: lesson.clone() }).unwrap();
    assert_eq!(shown(&w).repairs.len(), all - 1);
    w.you(FactoryAction::PutBack { rule: lesson }).unwrap();
    assert_eq!(shown(&w).repairs.len(), all);
    assert!(w.you(FactoryAction::PutBack { rule: "nothing".into() }).is_err());
}

#[test]
fn a_rule_can_be_removed_however_much_happened_since() {
    let (mut w, found) = keeps_failing();
    let made = w.you(suggestion(&found, SuggestionAnswer::Accept)).unwrap().unwrap();
    w.state.book.undo.insert(made.clone(), Undo::Standing);
    for n in 0..UNDO_STEPS + 5 {
        w.state.book.undo.insert(format!("later-{n}"), Undo::Ask);
        let change = LeadChange { id: format!("later-{n}"), ..w.state.changes[0].clone() };
        w.state.changes.push(change);
    }
    w.tick(1.0);
    assert_eq!(w.state.book.undo.len(), UNDO_STEPS);
    w.you(FactoryAction::UndoChange { change: made }).unwrap();
    assert!(shown(&w).rules.is_empty());
}

#[test]
fn what_is_put_off_comes_back_and_what_is_refused_does_not() {
    let (mut w, found) = keeps_failing();
    w.you(suggestion(&found, SuggestionAnswer::PutOff)).unwrap();
    w.you(suggestion(&found, SuggestionAnswer::PutOff)).unwrap();
    let health = shown(&w);
    assert_eq!((health.suggestions.len(), health.put_off.len()), (0, 1));
    assert!(health.put_off[0].put_off_ms.is_some() && waiting(&w) == 0);
    w.you(suggestion(&found, SuggestionAnswer::BringBack)).unwrap();
    assert!(w.you(suggestion(&found, SuggestionAnswer::BringBack)).is_err());
    assert_eq!(waiting(&w), 1);

    // Left alone it is back after a week, while the record still shows it.
    const DAY: f64 = 24.0 * 60.0 * MINUTE;
    w.you(suggestion(&found, SuggestionAnswer::PutOff)).unwrap();
    let back =
        |w: &World, days: f64| health::open(&w.state, w.now + days * DAY).iter().any(|f| f.suggestion.id == found.id);
    assert!(!back(&w, 6.0) && back(&w, 8.0));
    w.you(suggestion(&found, SuggestionAnswer::BringBack)).unwrap();
    w.you(suggestion(&found, SuggestionAnswer::Refuse)).unwrap();
    assert!(!back(&w, 8.0));
    assert!(shown(&w).put_off.is_empty());
    assert_eq!(told_person(&w).len(), 1);
}

#[test]
fn a_rule_from_health_is_told_to_whoever_starts_work() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Menu"));
    w.start_all();
    for _ in 0..3 {
        let now = w.now;
        health::note(&mut w.state, now, IncidentKind::Environment, id, None, "Connection refused on port 5433");
    }
    w.tick(1.0);
    let found = health::open(&w.state, w.now).remove(0).suggestion;
    let made = w.you(suggestion(&found, SuggestionAnswer::Accept)).unwrap().unwrap();
    // Whatever else was learned, this one is told.
    for n in 0..5 {
        let text = format!("Note {n}");
        let note = FactoryAction::Remember { text, why: "It helps".into(), paths: vec![], task: None };
        w.by("Lead", note).unwrap();
    }
    w.build(id);
    let next = w.add(new_task("Tables"));
    w.start_all();
    assert!(learn::told(&w.state, next).any(|l| l.text.contains("port 5433") && l.by == "You"));
    w.you(FactoryAction::UndoChange { change: made }).unwrap();
    assert!(w.state.book.lessons.iter().all(|l| l.retired || !l.text.contains("port 5433")));
}

#[test]
fn one_more_tester_and_a_standing_access_are_taken_back_whole() {
    let mut w = World::new(1, 1);
    w.state.delegation.may_change = vec!["src/**".into()];
    let id = w.add(NewTask { may_touch: vec!["src/**".into()], ..new_task("Menu") });
    w.start_all();
    let ask = |target: &str| FactoryAction::AskAccess {
        task: id,
        action: "Edit".into(),
        target: target.into(),
        why: "The flow changes".into(),
    };
    for target in ["flows/menu.http", "flows/late.http", "flows/photos.http"] {
        let grant = w.by("Builder-1", ask(target)).unwrap().unwrap();
        let revision = w.state.grants.last().unwrap().revision;
        let answer = GrantAnswer::ApproveForTask;
        w.you(FactoryAction::AnswerAccess { grant, revision, answer, note: None }).unwrap();
    }
    let found = health::open(&w.state, w.now).remove(0).suggestion;
    assert!(matches!(found.about, HealthAbout::Asked { .. }));
    let made = w.you(suggestion(&found, SuggestionAnswer::Accept)).unwrap().unwrap();
    w.by("Builder-1", ask("flows/tips.http")).unwrap();
    // The ledger has each use of it, and why nobody was asked.
    let last = w.state.grants.last().unwrap().clone();
    assert_eq!((last.state, last.answered_by.as_deref()), (GrantState::Active, Some("Factory")));
    assert_eq!((last.target.as_str(), last.note.as_deref()), ("flows/tips.http", Some(health::AGREED)));
    assert_eq!(w.state.messages.iter().filter(|m| m.grant.as_ref() == Some(&last.id)).count(), 1);
    // A whole folder does not open the secret in it.
    w.by("Builder-1", ask("flows/**")).unwrap();
    assert_eq!(w.state.grants.last().unwrap().state, GrantState::Active);
    let may = |w: &World, path: &str| policy::may_write(&w.state, "Builder-1", id, path);
    assert!(matches!(may(&w, "flows/new.http"), policy::Access::Grant(_)));
    assert!(matches!(may(&w, "flows/.env"), policy::Access::Refused(_)));
    assert_eq!(shown(&w).rules[0].source, HealthSource::Change, "it is in effect, where it can be removed");
    let since = shown(&w).rules[0].since.clone();
    assert_eq!((since.hits, since.of), (0, 2), "needed twice, asked never");
    w.you(FactoryAction::UndoChange { change: made }).unwrap();
    // It is over at once, also where it was in use.
    assert!(matches!(may(&w, "flows/new.http"), policy::Access::Refused(_)));
    let used = w.state.grants.iter().filter(|g| g.note.as_deref() == Some(health::AGREED));
    assert!(used.clone().count() == 2 && used.clone().all(|g| g.state == GrantState::Revoked));
    assert!(matches!(may(&w, "flows/menu.http"), policy::Access::Grant(_)), "what the person gave stays");
    w.by("Builder-1", ask("flows/more.http")).unwrap();
    assert_ne!(w.state.grants.last().unwrap().state, GrantState::Active);

    // Another member comes with the limit it needs, and goes with it.
    let found = health::one_more(&w.state, Role::Tester, w.now);
    w.change(&Actor::Person, None, |c| heal::accept(c, found)).unwrap();
    let testers = |w: &World| w.state.members.iter().filter(|m| m.role == Role::Tester).count();
    assert_eq!((w.state.limits.testers, testers(&w)), (2, 2));
    let made = w.state.changes.last().unwrap().clone();
    assert_eq!((made.before.as_deref(), made.after.as_deref()), (Some("1"), Some("2")));
    w.you(FactoryAction::UndoChange { change: made.id }).unwrap();
    assert_eq!(w.state.limits.testers, 1);
    assert_eq!(w.state.team.iter().find(|r| r.role == Role::Tester).unwrap().count, 1);
}

#[test]
fn restarts_and_failed_starts_are_in_the_record() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Menu"));
    w.start_all();
    w.tick(LEASE_MS + 1.0);
    let failed = w.take(|k| matches!(k, EffectKind::StartWork { .. })).unwrap();
    w.change(&Actor::Host, None, |c| {
        super::outcome(c, &failed, EffectOutcome::Failed { reason: "The network is down".into() }, false)
    })
    .unwrap();
    let kinds: Vec<IncidentKind> = w.state.book.health.incidents.iter().map(|i| i.kind).collect();
    assert_eq!(kinds, [IncidentKind::Silent, IncidentKind::NotStarted]);
    assert!(w.state.book.health.incidents.iter().all(|i| i.task == id));
    assert_eq!(shown(&w).total.restarts, 1);
    assert!(shown(&w).repairs.iter().all(|r| r.kind != HealthRepairKind::Silent), "it is not back yet");
    w.by("Builder-1", text(id, "Here again")).unwrap();
    assert!(shown(&w).repairs.iter().any(|r| r.kind == HealthRepairKind::Silent));
}

// ---------------------------------------------------------------------------------------------
// Landing by pull request

fn by_pull_request() -> World {
    let mut w = World::new(1, 1);
    w.state.delegation.landing = LandingMode::PullRequest { target: None };
    w
}

fn ticket(key: &str) -> Ticket {
    Ticket { key: key.into(), title: "Store the round table".into(), kind: Some("Story".into()), url: None }
}

fn pull_request(id: u32, candidate: &str) -> PullRequest {
    PullRequest {
        provider: "azureDevOps".into(),
        id,
        url: Some(format!("https://dev.azure.com/o/p/_git/r/pullrequest/{id}")),
        title: "[ORD-719] Store the round table".into(),
        source: "feature/ORD-719-store-round-table".into(),
        target: "main".into(),
        state: PullRequestState::Open,
        approvals: 0,
        rejections: 0,
        checks: None,
        threads: 0,
        candidate: candidate.into(),
        pushed: "commit".into(),
        merge_commit: None,
        opened_ms: 0.0,
        checked_ms: None,
        required: None,
        build: None,
        build_url: None,
        repository: None,
    }
}

fn update(state: PullRequestState, comments: Vec<ReviewComment>) -> ReviewUpdate {
    ReviewUpdate {
        state,
        approvals: 1,
        rejections: 0,
        checks: Some("build running".into()),
        threads: comments.len() as u32,
        comments,
        merge_commit: (state == PullRequestState::Merged).then(|| "merged1".into()),
        note: None,
        conflict: None,
        required: None,
        build: None,
        build_url: None,
    }
}

impl World {
    /// The Lead links the task that waits for a ticket to `key`, as the host read it.
    fn link(&mut self, key: &str, found: bool) -> IdeResult<Option<String>> {
        let waits = |t: &&TaskRecord| t.card.state == TaskState::Planned && t.ticket_lookup.is_some();
        let task = self.state.tasks.values().find(waits).expect("no task waits for a ticket").card.id;
        self.ticket = found.then(|| ticket(key));
        self.by("Lead", FactoryAction::LinkTicket { task, ticket: key.into(), why: "It asks for the same.".into() })
    }

    fn seen(&mut self, id: u32, update: ReviewUpdate) {
        self.change(&Actor::Host, None, |c| super::review_seen(c, id, update)).unwrap();
    }

    /// Built, tested and agreed: the pull request is open.
    fn open_for_review(&mut self, id: u32) {
        self.start_all();
        self.hand_over(id, &["src/a.ts"], "").unwrap();
        self.start_all();
        self.report(id, &[]).unwrap();
        self.answer("open", None).unwrap();
        let e = self.take(|k| matches!(k, EffectKind::OpenPullRequest { .. })).expect("no pull request to open");
        self.end(&e, EffectOutcome::PullRequestOpened { pull_request: pull_request(7, "A"), note: None });
        self.effects.retain(|e| !matches!(e.kind, EffectKind::DescribePullRequest { .. }));
    }
}

#[test]
fn a_pull_request_that_conflicts_goes_to_the_builder_and_then_to_the_person() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    w.open_for_review(id);
    let conflicts = |of: &str| ReviewUpdate { conflict: Some(of.into()), ..update(PullRequestState::Open, vec![]) };
    w.seen(id, conflicts("an earlier commit"));
    assert_eq!(w.is(id), TaskState::Review, "what it said of an earlier push is no news");
    w.seen(id, conflicts("commit"));
    assert_eq!(w.is(id), TaskState::Building);
    assert_eq!(w.task(id).conflict.as_ref().map(|k| k.branch.clone()).as_deref(), Some("main"));

    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    assert!(w.task(id).conflict.is_none());
    w.start_all();
    w.report(id, &[]).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::PushUpdate { .. })).expect("nothing to push");
    w.end(&e, EffectOutcome::Pushed { commit: "again".into() });
    w.seen(id, conflicts("again"));
    assert_eq!(w.is(id), TaskState::NeedsYou, "the Builder tried it once");
    assert!(w.decision().id.starts_with("merge-"));
}

#[test]
fn the_lead_finds_the_ticket_of_a_task_that_names_none() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Planned, 0), "the person is not asked");
    assert!(w.task(id).holder().is_none());
    assert!(!w.effects.iter().any(|e| matches!(e.kind, EffectKind::StartWork { .. })));
    assert_eq!(w.task(id).card.hold.as_ref().unwrap().text, "The Lead is looking for its Jira ticket.");
    assert_eq!(told_lead(&w, "#1 waits for its Jira ticket."), 1);
    w.tick(60_000.0);
    assert_eq!(told_lead(&w, "#1 waits for its Jira ticket."), 1, "told once");
    w.tick(30.0 * 60_000.0);
    assert_eq!(told_lead(&w, "#1 waits for its Jira ticket."), 2, "and again when nothing came of it");

    let error = w.link("ORD-1", false).unwrap_err();
    assert!(error.message.contains("could not be found"), "{}", error.message);
    assert_eq!(w.task(id).ticket, None, "a key nobody found changes nothing");
    let link = |why: &str| FactoryAction::LinkTicket { task: id, ticket: "ORD-719".into(), why: why.into() };
    assert!(w.by("Lead", link(" ")).is_err(), "a link needs its reason");
    assert!(w.you(link("Mine")).is_err(), "nobody links by hand");
    assert!(w.by("Builder-1", link("Mine")).is_err());

    w.link("ORD-719", true).unwrap();
    assert_eq!(w.task(id).ticket.as_ref().map(|t| t.key.as_str()), Some("ORD-719"));
    assert_eq!(w.task(id).card.ticket.as_deref(), Some("ORD-719"));
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    let record = w.state.changes.last().unwrap();
    assert_eq!((record.what.as_str(), record.undoable), ("Linked ORD-719 (It asks for the same)", true));
    let refused = w.by("Lead", FactoryAction::NoTicket { task: id, why: "None".into() }).unwrap_err();
    assert_eq!(refused.message, "There is a ticket for it already: ORD-719.");
}

#[test]
fn a_task_no_ticket_is_about_goes_out_without_one() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    let without = || FactoryAction::NoTicket { task: id, why: "Nothing in Jira is about it.".into() };
    assert!(w.you(without()).is_err());
    w.by("Lead", without()).unwrap();
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    assert_eq!(w.state.changes.last().unwrap().what, "Goes out without a ticket");

    // Taken back before it starts, the Lead looks again.
    let next = w.add(new_task("Show the round table"));
    w.by("Lead", FactoryAction::NoTicket { task: next, why: "None".into() }).unwrap();
    let undo = w.state.changes.last().unwrap().id.clone();
    w.you(FactoryAction::UndoChange { change: undo }).unwrap();
    assert_eq!(w.task(next).no_ticket, None);
    assert!(w.task(next).ticket_lookup.is_some());
}

impl World {
    /// The host's lookup of the ticket a task names.
    fn looked_up(&mut self, id: u32, outcome: EffectOutcome) {
        let e = self
            .take(|k| matches!(k, EffectKind::FindTicket { .. }))
            .unwrap_or_else(|| panic!("#{id} looks nothing up"));
        assert_eq!(e.task, Some(id));
        self.end(&e, outcome);
    }

    fn looks_up(&self) -> Option<Vec<String>> {
        self.effects.iter().find_map(|e| match &e.kind {
            EffectKind::FindTicket { keys } => Some(keys.clone()),
            _ => None,
        })
    }
}

fn found(key: &str) -> EffectOutcome {
    EffectOutcome::TicketFound { ticket: ticket(key) }
}

fn no_ticket(reason: &str, unreachable: bool) -> EffectOutcome {
    EffectOutcome::NoTicket { reason: reason.into(), unreachable }
}

#[test]
fn a_ticket_its_title_names_is_linked_without_a_question() {
    let mut w = by_pull_request();
    let id = w.add(new_task("[ORD-692] Validate the scope standards"));
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Planned, 0), "nothing is asked yet");
    assert_eq!(w.looks_up(), Some(vec!["ORD-692".to_owned()]));

    w.looked_up(id, found("ORD-692"));
    assert_eq!(w.task(id).ticket.as_ref().map(|t| t.key.as_str()), Some("ORD-692"));
    assert_eq!(w.state.waiting().count(), 0);
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    let record = w.state.changes.last().unwrap();
    assert_eq!(record.what, "Linked ORD-692 (named in its title)");
    assert!(record.undoable && record.task == Some(id));
    let undo = record.id.clone();
    let refused = w.you(FactoryAction::UndoChange { change: undo }).unwrap_err();
    assert!(refused.message.contains("started"), "{}", refused.message);
}

#[test]
fn the_lead_decides_when_several_are_named_or_jira_has_none() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Merge ORD-1 into ORD-2"));
    assert_eq!(w.looks_up(), Some(vec!["ORD-1".to_owned(), "ORD-2".to_owned()]));
    w.looked_up(id, no_ticket("It names ORD-1 and ORD-2.", false));
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Planned, 0));
    assert_eq!(told_lead(&w, "It names ORD-1 and ORD-2."), 1);
    w.tick(10.0 * 60.0 * 1000.0);
    assert_eq!(w.looks_up(), None, "an answer of Jira is not asked for again");

    let mut w = by_pull_request();
    let id = w.add(new_task("[ORD-9] Store the round table"));
    w.looked_up(id, no_ticket("Jira has no ticket ORD-9.", false));
    assert_eq!(told_lead(&w, "Jira has no ticket ORD-9."), 1);
    w.link("ORD-719", true).unwrap();
    assert_eq!(w.is(id), TaskState::Building);
}

#[test]
fn a_ticket_jira_could_not_be_asked_about_links_itself_later() {
    let mut w = by_pull_request();
    let id = w.add(new_task("[ORD-692] Validate the scope standards"));
    w.looked_up(id, no_ticket("Jira asked to sign in.", true));
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Planned, 0));
    assert_eq!(
        w.task(id).card.hold.as_ref().unwrap().text,
        "Jira couldn't be asked about its ticket: Jira asked to sign in. It is tried again."
    );
    assert_eq!(told_lead(&w, "waits for its Jira ticket"), 0, "the Lead could not read Jira either");
    w.tick(30.0 * 1000.0);
    assert_eq!(w.looks_up(), None, "not again right away");
    w.tick(2.0 * 60.0 * 1000.0);
    assert_eq!(w.looks_up(), Some(vec!["ORD-692".to_owned()]));

    w.looked_up(id, found("ORD-692"));
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
}

#[test]
fn a_link_taken_back_is_not_made_again() {
    let mut w = by_pull_request();
    let busy = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    assert_eq!(w.is(busy), TaskState::Building);
    w.mirror(vec![mirrored("ORD-692", "ToDo", TaskState::Planned)]);
    let id = w.add(new_task("[ORD-692] Validate the scope standards"));
    w.found(&worked::Seen::default());
    assert_eq!(w.task(id).card.ticket.as_deref(), Some("ORD-692"));
    let undo = w.state.changes.last().unwrap().id.clone();
    w.you(FactoryAction::UndoChange { change: undo }).unwrap();
    assert_eq!((&w.task(id).ticket, &w.task(id).card.ticket), (&None, &None));
    w.tick(10.0 * 60.0 * 1000.0);
    w.found(&worked::Seen::default());
    assert_eq!((w.looks_up(), &w.task(id).ticket), (None, &None));
    assert!(w.task(id).ticket_lookup.as_ref().unwrap().reason.contains("took back the link to ORD-692"));
}

#[test]
fn a_ticket_question_of_an_earlier_version_is_withdrawn() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    // As the record of that version has it.
    let mut old = serde_json::to_value(w.task(id)).unwrap();
    old.as_object_mut().unwrap().remove("noTicket").unwrap();
    old["ticketLookup"].as_object_mut().unwrap().remove("askedMs").unwrap();
    let mut task: TaskRecord = serde_json::from_value(old).unwrap();
    task.card.state = TaskState::NeedsYou;
    task.ticket_lookup = None;
    w.state.tasks.insert(id, task);
    w.state.decisions.push(Decision {
        id: format!("ticket-{id}"),
        blocks: vec![id],
        ..decide::blank(DecisionKind::Ticket, Some(id), "Which ticket is it for?".into())
    });
    w.change(&Actor::Host, None, |c| {
        super::resume(c, false);
        Ok(())
    })
    .unwrap();
    assert_eq!((w.is(id), w.state.waiting().count()), (TaskState::Planned, 0));
    assert_eq!(w.state.decisions.last().unwrap().state, DecisionState::Withdrawn);
}

#[test]
fn a_task_lands_when_its_pull_request_is_merged() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();

    // Proven work is not merged here: the person is asked to open its pull request.
    assert_eq!(w.is(id), TaskState::NeedsYou);
    assert!(!w.effects.iter().any(|e| matches!(e.kind, EffectKind::Integrate { .. })));
    let d = w.decision();
    assert_eq!((d.kind, d.id.as_str()), (DecisionKind::PullRequest, "pr-1-A"));
    assert!(d.impact.iter().any(|i| i == "Title: [ORD-719] Store the round table"), "{:?}", d.impact);
    assert!(w.by("Lead", FactoryAction::Land { task: id }).is_err(), "the Lead can't merge it here");

    let e = w.take(|k| matches!(k, EffectKind::DescribePullRequest { .. })).unwrap();
    w.end(&e, EffectOutcome::Described { diff: "+++ b/src/a.ts".into() });
    let d = w.decision();
    assert_eq!((d.diff.as_deref(), d.revision), (Some("+++ b/src/a.ts"), 2));

    w.answer("open", None).unwrap();
    assert_eq!(w.is(id), TaskState::Testing);
    let e = w.take(|k| matches!(k, EffectKind::OpenPullRequest { .. })).unwrap();
    assert_eq!(e.kind, EffectKind::OpenPullRequest { candidate: "A".into() });
    w.end(&e, EffectOutcome::PullRequestOpened { pull_request: pull_request(7, "A"), note: None });
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Review, None));
    assert!(w.state.members.iter().all(|m| m.task.is_none()), "nobody works on a task in review");
    assert_eq!(view::line(&w.state, w.task(id)), "PR 7 · waiting for review");

    w.seen(id, update(PullRequestState::Open, vec![]));
    assert_eq!(view::line(&w.state, w.task(id)), "PR 7 · 1 approval · build running");

    w.seen(id, update(PullRequestState::Merged, vec![]));
    assert_eq!((w.is(id), w.task(id).card.version), (TaskState::Done, Some(1)));
    assert_eq!(w.state.versions[0].commit, "merged1");
    assert_eq!(w.task(id).landing.as_ref().map(|l| l.branch.as_str()), Some("main"));
    assert!(
        w.effects.iter().any(|e| e.kind == EffectKind::CleanUp { task: Some(id), old_saved: false, by_person: false })
    );
    // Read again, the merge makes no second version.
    w.seen(id, update(PullRequestState::Merged, vec![]));
    assert_eq!(w.state.versions.len(), 1);
}

#[test]
fn the_branch_of_a_task_that_was_merged_here_is_let_go_and_its_folder_stays() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Store the round table"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    let forgets = |w: &World| w.effects.iter().filter(|e| e.kind == EffectKind::ForgetBranch).count();
    assert_eq!(forgets(&w), 0, "it is not merged yet");
    w.land(id);
    assert_eq!((w.is(id), forgets(&w)), (TaskState::Done, 1));
    assert!(!w.effects.iter().any(|e| matches!(e.kind, EffectKind::CleanUp { .. })));

    // One that lands by pull request goes with the cleanup after the merge.
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-123", true).unwrap();
    w.open_for_review(id);
    w.seen(id, update(PullRequestState::Merged, vec![]));
    assert_eq!((w.is(id), forgets(&w)), (TaskState::Done, 0));
}

#[test]
fn review_comments_start_a_round_and_the_fix_is_pushed_without_asking() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    w.open_for_review(id);

    let comment = |thread: u32, text: &str| ReviewComment {
        thread,
        author: "Sam O.".into(),
        text: text.into(),
        place: Some("src/a.ts:12".into()),
    };
    w.seen(id, update(PullRequestState::Open, vec![comment(3, "Use the existing helper")]));
    assert_eq!((w.is(id), w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    let round = w.state.messages.iter().rev().find(|m| m.kind == MessageKind::Round).unwrap();
    assert!(round.text.contains("Sam O. on src/a.ts:12: Use the existing helper"), "{}", round.text);
    assert_eq!(w.task(id).rounds.last().map(|r| r.number), Some(2));
    let told = w.task(id).card.update.clone().unwrap();
    assert_eq!((told.kind, told.who.as_deref()), (CardUpdateKind::Comment, Some("Sam O.")));
    assert_eq!((told.source.as_str(), told.text.as_str()), ("Azure DevOps", "Use the existing helper"));

    // The same thread is passed on once, also while the fix is being made.
    w.seen(id, update(PullRequestState::Open, vec![comment(3, "Use the existing helper")]));
    assert_eq!(w.task(id).rounds.len(), 2);

    w.start_all();
    w.hand_over(id, &["src/a.ts"], "Used the helper").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    assert_eq!(w.state.waiting().count(), 0, "a fix to an open pull request needs no new answer");
    let e = w.take(|k| matches!(k, EffectKind::PushUpdate { .. })).unwrap();
    assert_eq!(e.kind, EffectKind::PushUpdate { candidate: "B".into() });
    w.end(&e, EffectOutcome::Pushed { commit: "commitB".into() });
    assert_eq!(w.is(id), TaskState::Review);
    let pr = w.task(id).card.pull_request.clone().unwrap();
    assert_eq!((pr.candidate.as_str(), pr.pushed.as_str()), ("B", "commitB"));

    w.seen(id, update(PullRequestState::Merged, vec![comment(3, "Use the existing helper")]));
    assert_eq!(w.is(id), TaskState::Done);
    assert_eq!(w.task(id).candidates.last().map(|k| k.state), Some(CandidateState::Integrated));
    assert_eq!(w.task(id).card.update.as_ref().map(|u| u.kind), Some(CardUpdateKind::Merged));
}

#[test]
fn an_abandoned_pull_request_comes_to_the_person() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    w.open_for_review(id);
    w.seen(id, update(PullRequestState::Abandoned, vec![]));
    assert_eq!(w.is(id), TaskState::NeedsYou);
    let d = w.decision();
    assert_eq!((d.kind, d.id.as_str()), (DecisionKind::PullRequest, "abandoned-1-7"));
    w.answer("open", None).unwrap();
    assert_eq!(w.is(id), TaskState::Testing);
    assert!(w.effects.iter().any(|e| e.kind == EffectKind::OpenPullRequest { candidate: "A".into() }));
}

#[test]
fn a_pull_request_that_may_have_been_opened_is_not_opened_again_unasked() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    w.answer("open", None).unwrap();
    let at = w.effects.iter().position(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).unwrap();
    w.effects[at].interrupted = true;
    // Asking for changes now does not take back what may have reached the remote.
    w.you(FactoryAction::SetAside { task: id, reason: "Later".into() }).unwrap();
    assert!(w.effects.iter().any(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })));
    w.you(FactoryAction::TakeBack { task: id }).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::OpenPullRequest { .. })).unwrap();
    w.end(&e, EffectOutcome::Unclear { reason: "the remote did not answer".into() });
    assert_eq!(w.is(id), TaskState::NeedsYou);
    let d = w.decision();
    assert_eq!(d.kind, DecisionKind::Stuck);
    assert!(d.why.as_deref().is_some_and(|w| w.contains("opening the pull request happened")), "{:?}", d.why);
}

#[test]
fn a_version_is_not_restored_here_when_work_lands_by_pull_request() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    w.open_for_review(id);
    w.seen(id, update(PullRequestState::Merged, vec![]));
    let other = w.add(new_task("Show the round table"));
    w.link("ORD-720", true).unwrap();
    w.open_for_review(other);
    w.seen(other, update(PullRequestState::Merged, vec![]));
    let error = w.you(FactoryAction::RestoreVersion { version: 1 }).unwrap_err();
    assert!(error.message.contains("revert pull request"), "{}", error.message);
    assert!(!w.effects.iter().any(|e| matches!(e.kind, EffectKind::RestoreVersion { .. })));
}

#[test]
fn numbers_claimed_side_by_side_never_meet() {
    let mut w = World::new(1, 1);
    let a = w.add(new_task("Sign in"));
    w.build(a);
    let b = w.add(new_task("Sign out"));
    w.start_all();
    w.hand_over(b, &["src/b.ts"], "").unwrap();
    w.start_all();
    w.report(b, &[]).unwrap();
    // A restore and a landing keep their commits at once: each claims its own number first.
    let (restored, landed) = w
        .change(&Actor::Host, None, |c| Ok((super::claim_version(c, "back1"), super::claim_version(c, "landed-b"))))
        .unwrap();
    assert_eq!((restored, landed), (2, 3));
    let again = w.change(&Actor::Host, None, |c| Ok(super::claim_version(c, "back1"))).unwrap();
    assert_eq!(again, 2, "a commit keeps the number it claimed");
    // The later number is recorded first.
    let e = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
    w.end(&e, EffectOutcome::Integrated { landing: landing("landed-b", w.now) });
    w.change(&Actor::Host, None, |c| super::work::restored(c, 1, "back1".into())).unwrap();
    let numbers: Vec<(u32, &str, bool)> =
        w.state.versions.iter().map(|v| (v.number, v.commit.as_str(), v.current)).collect();
    assert_eq!(numbers[1..], [(2, "back1", false), (3, "landed-b", true)]);
    assert_eq!((numbers[0].0, numbers[0].2), (1, false));
    assert!(w.state.book.claimed.is_empty());
    assert_eq!(w.task(b).card.version, Some(3));
}

#[test]
fn a_goal_is_reached_by_pull_requests_and_its_last_trial_needs_no_ticket() {
    let mut w = by_pull_request();
    w.state.plan.outcome = "People book a table".into();
    w.state.plan.in_scope = vec!["Booking".into()];
    w.state.plan.approved_ms = Some(1.0);
    w.state.plan.revision = 1;
    let id = w.add(new_task("Booking"));
    w.link("ORD-719", true).unwrap();
    w.open_for_review(id);
    let finish = || FactoryAction::FinishGoal {
        items: vec![GoalItem { text: "Booking".into(), tasks: vec![id], note: None }],
        note: String::new(),
    };
    assert!(w.by("Lead", finish()).unwrap_err().message.contains("still open"), "review is not done");
    // Waiting for a reviewer is no standstill.
    w.tick(3.0 * 60.0 * 60_000.0);
    assert_eq!(told_lead(&w, "Nothing is planned or being built"), 0);
    w.seen(id, update(PullRequestState::Merged, vec![]));
    assert_eq!(w.is(id), TaskState::Done);

    w.by("Lead", finish()).unwrap();
    assert_eq!(w.state.waiting().count(), 0, "an answer is for no ticket");
    let whole = w.trial();
    w.start_all();
    w.report(whole, &[]).unwrap();
    assert_eq!((w.is(whole), w.state.waiting().count()), (TaskState::Done, 0));
    let asked =
        |k: &EffectKind| matches!(k, EffectKind::OpenPullRequest { .. } | EffectKind::DescribePullRequest { .. });
    assert!(!w.effects.iter().any(|e| asked(&e.kind)));
    w.prepared();
    w.answer("keep", None).unwrap();
    assert!(w.state.plan.met.is_some());
}

#[test]
fn a_check_that_did_not_run_on_the_merged_result_is_told_to_the_lead() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    let e = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
    let why = "There is no picture to compare with yet.".to_owned();
    let unchecked = vec![Unchecked { what: "Three coins: #3 c1".into(), why }];
    let landing = Landing { unchecked: unchecked.clone(), ..landing("c9", w.now) };
    w.end(&e, EffectOutcome::Integrated { landing });
    let told = "“Three coins: #3 c1” was not checked after the merge, so nothing says that it still holds: There is no \
                picture to compare with yet.";
    assert_eq!((w.is(id), told_lead(&w, told)), (TaskState::Done, 1));
    assert_eq!(w.task(id).landing.as_ref().unwrap().unchecked, unchecked);
}

#[test]
fn a_merge_made_elsewhere_raises_no_alarm_about_tests() {
    let mut w = World::new(1, 1);
    let first = w.add(new_task("Sign in"));
    w.build(first);
    w.state.tasks.get_mut(&first).unwrap().landing.as_mut().unwrap().suite_total = Some(40);
    w.state.delegation.landing = LandingMode::PullRequest { target: None };
    let id = w.add(new_task("Store the round table"));
    w.link("ORD-719", true).unwrap();
    w.open_for_review(id);
    w.seen(id, update(PullRequestState::Merged, vec![]));
    assert_eq!((w.is(id), told_lead(&w, "No tests were counted")), (TaskState::Done, 0));
}

fn mirrored(key: &str, status: &str, state: TaskState) -> super::mirror::MirroredTicket {
    super::mirror::MirroredTicket {
        title: format!("Ticket {key}"),
        url: format!("https://jira.example/browse/{key}"),
        state,
        mirror: Mirror {
            kind: MirrorKind::Assigned,
            key: key.into(),
            status: status.into(),
            category: None,
            issue_type: Some("Story".into()),
            assignee: Some("Me".into()),
            updated: None,
            pull_requests: vec![],
            comments: None,
            gone: false,
            parent: None,
        },
        last_comment: None,
    }
}

impl World {
    fn mirror(&mut self, tickets: Vec<super::mirror::MirroredTicket>) {
        self.change(&Actor::Host, None, |c| super::mirror::sync(c, tickets)).unwrap();
    }

    /// The host read the work there is.
    fn found(&mut self, seen: &worked::Seen) {
        self.change(&Actor::Host, None, |c| worked::found(c, seen)).unwrap();
        assert!(!worked::changes(&self.state, seen), "the same reading changes something again");
    }

    fn mirror_of(&self, key: &str) -> u32 {
        self.state.tasks.values().find(|t| t.card.mirror.as_ref().is_some_and(|m| m.key == key)).unwrap().card.id
    }
}

#[test]
fn jira_tickets_sit_in_their_columns_and_nobody_works_on_them() {
    let mut w = World::new(2, 1);
    w.mirror(vec![
        mirrored("ORD-1", "ToDo", TaskState::Planned),
        mirrored("ORD-2", "In Progress", TaskState::Building),
        mirrored("ORD-3", "Testing", TaskState::Testing),
    ]);
    let (todo, doing) = (w.mirror_of("ORD-1"), w.mirror_of("ORD-2"));
    assert_eq!(w.is(todo), TaskState::Planned);
    assert_eq!(w.is(doing), TaskState::Building);
    w.tick(1000.0);
    assert!(w.state.members.iter().all(|m| m.task.is_none()), "a member took a Jira ticket");
    assert!(w.task(doing).lease.is_none());
    // Not even when asked for it.
    assert!(w.by("Lead", FactoryAction::Assign { task: todo, member: "Builder-1".into() }).is_err());
    assert!(w.by("Builder-1", FactoryAction::Take { task: todo }).is_err());
    // Real work still starts next to them.
    let id = w.add(new_task("Search"));
    assert!(w.state.members.iter().any(|m| m.task == Some(id)));
    check(&w.state);
}

#[test]
fn a_ticket_follows_jira_and_stays_when_it_leaves_the_search() {
    let mut w = World::new(1, 1);
    w.mirror(vec![mirrored("ORD-1", "ToDo", TaskState::Planned)]);
    let id = w.mirror_of("ORD-1");
    let revision = w.task(id).card.revision;
    let same = vec![mirrored("ORD-1", "ToDo", TaskState::Planned)];
    assert!(super::mirror::unchanged(&w.state, &same));
    w.mirror(vec![mirrored("ORD-1", "Review", TaskState::Review)]);
    assert_eq!(w.is(id), TaskState::Review);
    assert!(w.task(id).card.revision > revision);
    w.mirror(vec![]);
    assert!(w.task(id).card.mirror.as_ref().unwrap().gone);
    assert_eq!(super::view::line(&w.state, w.task(id)), "No longer yours in Jira.");
    // Read again, it is one card, not two.
    w.mirror(vec![mirrored("ORD-1", "Done", TaskState::Done)]);
    assert_eq!(w.state.tasks.values().filter(|t| t.is_mirror()).count(), 1);
    assert!(!w.task(id).card.mirror.as_ref().unwrap().gone);
    check(&w.state);
}

#[test]
fn a_new_comment_in_jira_is_told_with_who_wrote_it() {
    let mut w = World::new(1, 1);
    let read = |comments: Option<u32>, said: &str| {
        let mut ticket = mirrored("ORD-1", "ToDo", TaskState::Planned);
        ticket.mirror.comments = comments;
        ticket.last_comment = comments.map(|_| ("Noor Bakr".to_owned(), said.to_owned()));
        vec![ticket]
    };
    w.mirror(read(None, ""));
    let id = w.mirror_of("ORD-1");
    w.mirror(read(Some(1), "An old one"));
    assert_eq!(w.task(id).card.update, None, "counted for the first time, nothing is new");
    w.mirror(read(Some(2), "Support gets ten of these calls a week.\nMore below."));
    let update = w.task(id).card.update.clone().unwrap();
    assert_eq!((update.kind, update.who.as_deref()), (CardUpdateKind::Comment, Some("Noor Bakr")));
    assert_eq!(update.text, "Support gets ten of these calls a week.");
    assert_eq!(w.task(id).card.mirror.as_ref().unwrap().comments, Some(2));
}

#[test]
fn a_handed_over_ticket_is_the_teams_work_for_that_ticket() {
    let mut w = World::new(1, 1);
    w.mirror(vec![mirrored("ORD-1", "In Progress", TaskState::Building)]);
    let id = w.mirror_of("ORD-1");
    assert!(w.by("Lead", FactoryAction::HandToTeam { task: id, repository: None }).is_err());
    w.you(FactoryAction::HandToTeam { task: id, repository: None }).unwrap();
    let task = w.task(id);
    assert!(!task.is_mirror());
    assert_eq!(task.card.state, TaskState::Planned);
    assert_eq!(task.card.ticket.as_deref(), Some("ORD-1"));
    assert_eq!(task.ticket.as_ref().map(|t| t.kind.clone()), Some(Some("Story".into())));
    // Its checks come first; the next read of Jira leaves it to the team.
    assert!(w.state.members.iter().all(|m| m.task != Some(id)));
    w.mirror(vec![mirrored("ORD-1", "Testing", TaskState::Testing)]);
    assert_eq!(w.is(id), TaskState::Planned);
    assert_eq!(w.state.tasks.len(), 1);
    assert!(w.you(FactoryAction::HandToTeam { task: id, repository: None }).is_err());
    // The Lead is told once to write them.
    assert_eq!(told_lead(&w, &format!("The person gave the team #{id} ")), 1);
    assert_eq!(told_lead(&w, "before you write its checks"), 1);
    check(&w.state);
}

#[test]
fn a_ticket_taken_back_is_where_jira_has_it() {
    let mut w = World::new(1, 1);
    w.mirror(vec![mirrored("ORD-1", "In Progress", TaskState::Building)]);
    let id = w.mirror_of("ORD-1");
    w.you(FactoryAction::SetAside { task: id, reason: "You no longer follow it.".into() }).unwrap();
    w.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!((w.is(id), w.task(id).is_aside()), (TaskState::Building, false));
    // Moved in Jira while it was aside.
    w.you(FactoryAction::SetAside { task: id, reason: String::new() }).unwrap();
    w.mirror(vec![mirrored("ORD-1", "Review", TaskState::Review)]);
    w.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!(w.is(id), TaskState::Review);
    check(&w.state);
}

#[test]
fn the_cards_of_a_tracker_left_out_go_and_come_back_with_it() {
    use crate::setup::{leaves_out, source};
    let mut w = World::new(1, 1);
    let mut with_a_pull_request = mirrored("ORD-2", "In Progress", TaskState::Building);
    with_a_pull_request.mirror.pull_requests = vec![MirrorPullRequest {
        id: 12,
        title: "Refuse late orders".into(),
        url: "https://dev.azure.com/example/orders/_git/orders/pullrequest/12".into(),
        status: "active".into(),
        draft: false,
        source: "feature/ORD-2-late-orders".into(),
        target: "main".into(),
        approvals: 0,
    }];
    w.mirror(vec![
        mirrored("ORD-1", "In Progress", TaskState::Building),
        with_a_pull_request,
        mirrored("ORD-3", "Done", TaskState::Done),
        mirrored("ORD-4", "ToDo", TaskState::Planned),
    ]);
    let ids = ["ORD-1", "ORD-2", "ORD-3", "ORD-4"].map(|key| w.mirror_of(key));
    // The person set this one aside before, for a reason of their own.
    w.you(FactoryAction::SetAside { task: ids[3], reason: "Not now".into() }).unwrap();
    let aside = |w: &World| ids.map(|id| w.task(id).is_aside());
    let set =
        |w: &mut World, id: &str, out: bool| w.change(&Actor::Host, None, |c| super::sources::set_left_out(c, id, out));

    set(&mut w, source::JIRA, true).unwrap();
    assert!(leaves_out(&w.state.sources, source::JIRA) && !leaves_out(&w.state.sources, source::GITHUB));
    assert_eq!(aside(&w), [true, false, false, true], "work that was begun and what is done stay");
    set(&mut w, source::GITHUB, true).unwrap();
    set(&mut w, source::GITHUB, false).unwrap();
    assert_eq!(aside(&w), [true, false, false, true], "it is another tracker's");

    set(&mut w, source::JIRA, false).unwrap();
    assert!(!leaves_out(&w.state.sources, source::JIRA));
    assert_eq!(aside(&w), [false, false, false, true]);
    assert_eq!(w.is(ids[0]), TaskState::Building);
    assert!(set(&mut w, source::COMMITS, true).is_err(), "only a tracker can be left out");
    check(&w.state);
}

#[test]
fn a_ticket_the_person_moved_shows_it_at_once_and_is_not_marked() {
    let mut w = World::new(1, 1);
    let read = |key: &str, status: &str, state: TaskState, updated: &str| {
        let mut ticket = mirrored(key, status, state);
        ticket.mirror.updated = Some(updated.into());
        ticket
    };
    let all = |status: &str, state: TaskState, updated: &str| {
        vec![read("ORD-1", status, state, updated), read("ORD-2", status, state, updated)]
    };
    w.mirror(all("ToDo", TaskState::Planned, "09:00"));
    let (shown, ours) = (w.mirror_of("ORD-1"), w.mirror_of("ORD-2"));
    w.you(FactoryAction::HandToTeam { task: ours, repository: None }).unwrap();
    w.mirror(all("ToDo", TaskState::Planned, "09:00"));
    for key in ["ORD-1", "ORD-2"] {
        let to = super::mirror::MovedTicket {
            key: key.into(),
            status: "In Progress".into(),
            category: Some("indeterminate".into()),
            state: TaskState::Building,
        };
        w.change(&Actor::Host, None, |c| super::mirror::moved(c, &to)).unwrap();
    }
    assert_eq!(w.is(shown), TaskState::Building);
    assert_eq!(super::view::line(&w.state, w.task(shown)), "In Progress in Jira");
    // The team's own task goes by its own steps.
    assert_eq!(w.is(ours), TaskState::Planned);
    w.mirror(all("In Progress", TaskState::Building, "09:05"));
    assert!([shown, ours].iter().all(|id| w.task(*id).card.update.is_none()), "the person's own move is no news");
    w.mirror(all("In Progress", TaskState::Building, "09:30"));
    assert!([shown, ours].iter().all(|id| w.task(*id).card.update.is_some()));
    check(&w.state);
}

#[test]
fn a_ticket_that_changed_is_marked_until_the_person_looks() {
    let mut w = World::new(1, 1);
    let read = |status: &str, updated: &str| {
        let mut ticket = mirrored("ORD-1", status, TaskState::Planned);
        ticket.mirror.updated = Some(updated.into());
        ticket
    };
    w.mirror(vec![read("ToDo", "09:00")]);
    let id = w.mirror_of("ORD-1");
    assert_eq!(w.task(id).card.update, None, "a ticket that is new on the board did not change");

    w.mirror(vec![read("In Progress", "09:05")]);
    let update = w.task(id).card.update.clone().unwrap();
    assert_eq!((update.source.as_str(), update.kind), ("Jira", CardUpdateKind::Moved));
    assert_eq!(update.text, "Moved from ToDo to In Progress");

    assert!(w.by("Lead", FactoryAction::MarkSeen { tasks: vec![id] }).is_err(), "only the person looks for themselves");
    w.you(FactoryAction::MarkSeen { tasks: vec![id] }).unwrap();
    assert_eq!(w.task(id).card.update, None);

    // The same word in Jira, but something else is different.
    w.mirror(vec![read("In Progress", "09:10")]);
    assert_eq!(w.task(id).card.update.as_ref().map(|u| u.kind), Some(CardUpdateKind::Edited));
    // Nothing named is everything.
    w.you(FactoryAction::MarkSeen { tasks: vec![] }).unwrap();
    assert!(w.state.tasks.values().all(|t| t.card.update.is_none()));
}

#[test]
fn the_lead_drafts_a_comment_the_person_posts() {
    let mut w = World::new(1, 1);
    let ask =
        |note: &str| FactoryAction::AskAboutTicket { ticket: "ord-1".into(), ask: TicketAsk::Draft, note: note.into() };
    let draft = |text: &str| FactoryAction::DraftComment { ticket: "ORD-1".into(), text: text.into() };
    assert!(w.by("Lead", ask("")).is_err(), "only the person asks");
    w.you(ask("say it ships on Monday")).unwrap();
    let told = w.state.messages.last().unwrap();
    assert!(told.text.contains("ORD-1") && told.text.contains("say it ships on Monday"), "{}", told.text);
    assert_eq!(told.deliveries[0].member.as_deref(), Some("Lead"));
    let messages = w.state.messages.len();
    w.you(ask("")).unwrap();
    assert_eq!(w.state.messages.len(), messages, "asked twice at once, told once");
    assert!(w.state.book.tickets[0].drafting_ms.is_some());

    assert!(w.you(draft("Mine")).is_err());
    assert!(w.by("Builder-1", draft("Mine")).is_err());
    assert!(w.by("Lead", draft(" ")).is_err());
    w.by("Lead", draft("It ships on Monday.")).unwrap();
    let notes = &w.state.book.tickets[0];
    assert_eq!((w.state.book.tickets.len(), notes.key.as_str(), notes.drafting_ms), (1, "ORD-1", None));
    assert_eq!(notes.draft.as_ref().unwrap().text, "It ships on Monday.");
    w.you(FactoryAction::DropDraft { ticket: "ORD-1".into() }).unwrap();
    assert!(w.state.book.tickets[0].draft.is_none());
    check(&w.state);
}

#[test]
fn a_merged_pull_request_of_a_ticket_is_an_update() {
    let mut w = World::new(1, 1);
    let read = |status: &str| {
        let mut ticket = mirrored("ORD-1", "Review", TaskState::Review);
        ticket.mirror.pull_requests = vec![MirrorPullRequest {
            id: 7,
            title: "Store the table".into(),
            url: "https://dev.example/pr/7".into(),
            status: status.into(),
            draft: false,
            source: "feature/ORD-1".into(),
            target: "main".into(),
            approvals: 1,
        }];
        ticket
    };
    w.mirror(vec![read("active")]);
    let id = w.mirror_of("ORD-1");
    w.mirror(vec![read("completed")]);
    let update = w.task(id).card.update.clone().unwrap();
    assert_eq!((update.kind, update.text.as_str()), (CardUpdateKind::Merged, "Pull request 7 was merged"));
}

#[test]
fn the_ticket_of_the_teams_own_task_is_followed_too() {
    let mut w = World::new(1, 1);
    let read = |updated: &str| {
        let mut ticket = mirrored("ORD-1", "ToDo", TaskState::Planned);
        ticket.mirror.updated = Some(updated.into());
        ticket
    };
    w.mirror(vec![read("09:00")]);
    let id = w.mirror_of("ORD-1");
    w.you(FactoryAction::HandToTeam { task: id, repository: None }).unwrap();
    assert!(!super::mirror::unchanged(&w.state, &[read("09:00")]), "it is read once to compare with");
    w.mirror(vec![read("09:00")]);
    assert_eq!(w.task(id).card.update, None);
    assert!(super::mirror::unchanged(&w.state, &[read("09:00")]));

    assert!(!super::mirror::unchanged(&w.state, &[read("09:30")]));
    let revision = w.task(id).card.revision;
    w.mirror(vec![read("09:30")]);
    assert_eq!(w.task(id).card.update.as_ref().map(|u| u.text.as_str()), Some("The ticket was changed"));
    assert_eq!(w.task(id).card.revision, revision, "an edit the person has open is still taken");
}

#[test]
fn a_card_that_needs_the_person_stands_where_its_work_is() {
    let mut w = by_pull_request();
    let id = w.add(new_task("Store the round table"));
    let column = |w: &World| view::task(&w.state, id).unwrap().card.waits_in;
    assert_eq!((w.is(id), column(&w)), (TaskState::Planned, None));
    let mut asks = w.state.clone();
    asks.tasks.get_mut(&id).unwrap().card.state = TaskState::NeedsYou;
    assert_eq!(view::task(&asks, id).unwrap().card.waits_in, Some(TaskState::Planned), "it had not begun");
    w.link("ORD-719", true).unwrap();
    assert_eq!((w.is(id), column(&w)), (TaskState::Building, None));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    assert_eq!((w.is(id), column(&w)), (TaskState::NeedsYou, Some(TaskState::Review)));
}

#[test]
fn a_record_from_before_updates_were_kept_still_opens() {
    let mut w = World::new(1, 1);
    w.mirror(vec![mirrored("ORD-1", "ToDo", TaskState::Planned)]);
    let record = w.task(w.mirror_of("ORD-1")).clone();
    let mut json = serde_json::to_value(&record).unwrap();
    assert!(json.as_object_mut().unwrap().remove("ticketRead").is_some());
    let card = json["card"].as_object_mut().unwrap();
    assert!(card.remove("update").is_some() && card.remove("waitsIn").is_some());
    assert_eq!(serde_json::from_value::<TaskRecord>(json).unwrap(), record);
}

#[test]
fn a_ticket_somebody_works_on_stays_when_its_tracker_is_left_out() {
    let mut w = two_tickets();
    let on_it = worked::SeenConversation { ticket: Some("ORD-692".into()), ..conversation("a", "Validate") };
    w.found(&worked::Seen { conversations: Some(vec![on_it]), ..Default::default() });
    w.change(&Actor::Host, None, |c| super::sources::set_left_out(c, crate::setup::source::JIRA, true)).unwrap();
    let aside = |key| w.task(w.mirror_of(key)).is_aside();
    assert!(aside("ORD-69") && !aside("ORD-692"));
}

#[test]
fn the_lead_notes_where_a_ticket_is_in_the_code() {
    let mut w = World::new(1, 1);
    let found = |files: &[&str]| FactoryAction::NoteTouches {
        ticket: "ORD-1".into(),
        endpoints: vec![TouchedEndpoint { method: "post".into(), path: " /orders ".into(), flows: Some(0) }],
        files: files.iter().map(|f| (*f).into()).collect(),
    };
    w.you(FactoryAction::AskAboutTicket { ticket: "ORD-1".into(), ask: TicketAsk::Touches, note: String::new() })
        .unwrap();
    assert!(w.by("Lead", found(&["../secrets"])).is_err());
    assert!(w.you(FactoryAction::DropDraft { ticket: "no key".into() }).is_err());
    w.by("Lead", found(&["./src/Orders.cs", "src/Orders.cs"])).unwrap();
    let notes = &w.state.book.tickets[0];
    let touches = notes.touches.as_ref().unwrap();
    assert_eq!((touches.endpoints[0].method.as_str(), touches.endpoints[0].path.as_str()), ("POST", "/orders"));
    assert_eq!(touches.files, ["src/Orders.cs"]);
    assert!(notes.looking_ms.is_none());
}

fn conversation(id: &str, title: &str) -> worked::SeenConversation {
    worked::SeenConversation {
        id: id.into(),
        provider: "claude".into(),
        agent: "Claude".into(),
        title: title.into(),
        at_ms: 1e12,
        ..Default::default()
    }
}

fn commit(id: &str, message: &str, at_ms: f64) -> worked::SeenCommit {
    worked::SeenCommit { id: id.into(), who: "Ana".into(), at_ms, message: message.into() }
}

fn seen_pull_request(id: u32, title: &str, source: &str) -> worked::SeenPullRequest {
    worked::SeenPullRequest {
        id,
        title: title.into(),
        url: format!("https://dev.azure.com/o/p/_git/r/pullrequest/{id}"),
        source: source.into(),
        who: "Ana".into(),
        state: TicketWorkState::Open,
        at_ms: 1e12,
        threads: None,
    }
}

fn two_tickets() -> World {
    let mut w = World::new(1, 1);
    w.mirror(vec![
        mirrored("ORD-69", "ToDo", TaskState::Planned),
        mirrored("ORD-692", "In Progress", TaskState::Building),
    ]);
    w
}

impl World {
    fn work_on(&self, key: &str) -> Vec<TicketWork> {
        let shown = view::tickets(&self.state);
        shown.into_iter().find(|t| t.key == key).map(|t| t.work).unwrap_or_default()
    }

    fn reasons(&self, key: &str) -> Vec<(String, String)> {
        self.work_on(key).into_iter().map(|w| (w.id, w.why)).collect()
    }
}

fn pairs(of: &[(&str, &str)]) -> Vec<(String, String)> {
    of.iter().map(|(a, b)| ((*a).to_owned(), (*b).to_owned())).collect()
}

#[test]
fn every_kind_of_work_is_linked_to_its_ticket_with_its_reason() {
    let mut w = two_tickets();
    let seen = worked::Seen {
        conversations: Some(vec![
            worked::SeenConversation {
                ticket: Some("ord-692".into()),
                branch: Some("feature/ORD-69-other".into()),
                ..conversation("a", "Validate")
            },
            worked::SeenConversation {
                branch: Some("feature/ord-692-validate".into()),
                worktree: Some("/w/quiet-otter".into()),
                outside: true,
                ..conversation("b", "Look at ORD-69")
            },
            worked::SeenConversation { worktree: Some("/w/ORD-69-rules/".into()), ..conversation("c", "Rules") },
            conversation("d", "ORD-692: what is left?"),
            conversation("e", "Compare ORD-69 with ORD-692"),
            conversation("f", "Something else, UTF-8"),
        ]),
        branches: Some(vec![
            worked::SeenBranch { name: "feature/ORD-692-validate".into(), at_ms: 5.0, ..Default::default() },
            worked::SeenBranch { name: "spike".into(), worktree: Some("/w/ord-69".into()), ..Default::default() },
            worked::SeenBranch { name: "feature/ORD-6920-other".into(), ..Default::default() },
        ]),
        commits: Some(vec![
            commit("c1", "[ORD-692] Refuse late orders", 1.0),
            commit("c2", "Refuse more\n\nRefs: ORD-692", 2.0),
            commit("c3", "Move ORD-69 to ORD-692", 3.0),
            commit("c4", "fix(ORD-69): rules", 4.0),
            commit("c5", "ORD-692 landed\n\nFactory-Landing: 3", 5.0),
        ]),
        pull_requests: Some(vec![
            seen_pull_request(8801, "Validate", "feature/ORD-692-validate"),
            seen_pull_request(8802, "[ORD-69] Rules", "rules"),
        ]),
    };
    w.found(&seen);
    assert_eq!(
        w.reasons("ORD-692"),
        pairs(&[
            ("conversation:a", "its workflow is for it"),
            ("conversation:b", "its branch names it"),
            ("conversation:d", "its title names it"),
            ("branch:feature/ORD-692-validate", "its name has the key"),
            ("commits", "the message names it"),
            ("pullRequest:8801", "its branch names it"),
        ])
    );
    assert_eq!(
        w.reasons("ORD-69"),
        pairs(&[
            ("conversation:c", "its worktree is named after it"),
            ("branch:spike", "its worktree is named after it"),
            ("commits", "the message names it"),
            ("pullRequest:8802", "its title names it"),
        ])
    );
    let commits = w.work_on("ORD-692").into_iter().find(|k| k.kind == TicketWorkKind::Commits).unwrap();
    assert_eq!((commits.count, commits.target.as_str(), commits.title.as_str()), (2, "c2", "Refuse more"));
    let card = w.mirror_of("ORD-692");
    let said: Vec<&str> = w.state.changes.iter().filter(|k| k.task == Some(card)).map(|k| k.what.as_str()).collect();
    assert_eq!(
        said,
        [
            "Linked ORD-692 to the conversation “Validate” (its workflow is for it)",
            "Linked ORD-692 to the conversation “Look at ORD-69” (its branch names it)",
            "Linked ORD-692 to the conversation “ORD-692: what is left?” (its title names it)",
            "Linked ORD-692 to the branch `feature/ORD-692-validate` (its name has the key)",
            "Linked ORD-692 to 2 commits (their messages name it)",
            "Linked ORD-692 to pull request 8801 (its branch names it)",
        ]
    );
    assert!(w.state.changes.iter().all(|k| k.undoable));
}

#[test]
fn work_taken_off_a_ticket_stays_off_and_new_commits_count_again() {
    let mut w = two_tickets();
    let mut seen = worked::Seen {
        conversations: Some(vec![conversation("a", "ORD-692 rules")]),
        commits: Some(vec![commit("c1", "ORD-692 one", w.now)]),
        ..Default::default()
    };
    w.found(&seen);
    for change in w.work_on("ORD-692").into_iter().filter_map(|k| k.change) {
        w.you(FactoryAction::UndoChange { change }).unwrap();
    }
    assert_eq!(w.work_on("ORD-692"), []);
    assert!(!worked::changes(&w.state, &seen), "it is linked again");
    // Out of a reading and back in it, it is still off.
    w.found(&worked::Seen { conversations: None, ..seen.clone() });
    w.found(&seen);
    assert_eq!(w.work_on("ORD-692"), []);

    let later = w.now + 60_000.0;
    seen.commits.as_mut().unwrap().push(commit("c2", "ORD-692 two", later));
    w.now = later;
    w.found(&seen);
    let work = w.work_on("ORD-692");
    assert_eq!((work.len(), work[0].count, work[0].target.as_str()), (1, 1, "c2"));
    assert!(work[0].change.is_some());
}

#[test]
fn a_source_that_was_not_read_takes_nothing_away() {
    let mut w = two_tickets();
    let seen = worked::Seen {
        conversations: Some(vec![conversation("a", "ORD-692 rules")]),
        branches: Some(vec![worked::SeenBranch { name: "ORD-692".into(), ..Default::default() }]),
        pull_requests: Some(vec![seen_pull_request(1, "ORD-692", "x")]),
        ..Default::default()
    };
    w.found(&seen);
    let change = w.work_on("ORD-692")[0].change.clone().unwrap();
    assert!(!worked::changes(&w.state, &worked::Seen::default()));
    // What is gone can't be opened; a pull request further back than the reading still happened.
    let none = worked::Seen {
        conversations: Some(vec![]),
        branches: Some(vec![]),
        commits: Some(vec![]),
        pull_requests: Some(vec![]),
    };
    w.found(&none);
    assert_eq!(w.reasons("ORD-692"), pairs(&[("pullRequest:1", "its title names it")]));
    assert!(w.you(FactoryAction::UndoChange { change }).is_err(), "there is nothing left to take back");
}

#[test]
fn the_teams_own_work_is_not_found_as_somebody_elses() {
    let mut w = two_tickets();
    let id = w.add(new_task("[ORD-692] Validate"));
    w.state.tasks.get_mut(&id).unwrap().workspace.branch = Some("factory/ORD-692".into());
    let seen = worked::Seen {
        branches: Some(vec![
            worked::SeenBranch { name: "factory/ORD-692".into(), ..Default::default() },
            worked::SeenBranch { name: "mine/ORD-692".into(), ..Default::default() },
        ]),
        pull_requests: Some(vec![seen_pull_request(1, "ORD-692", "factory/ORD-692")]),
        ..Default::default()
    };
    w.found(&seen);
    assert_eq!(w.reasons("ORD-692"), pairs(&[("branch:mine/ORD-692", "its name has the key")]));
    // Its title names the ticket on the board, however finished work lands.
    assert_eq!(w.task(id).card.ticket.as_deref(), Some("ORD-692"));
    let linked: Vec<_> = w.state.changes.iter().filter(|k| k.what.starts_with("Linked")).collect();
    assert_eq!(linked[0].what, "Linked ORD-692 (named in its title)");
    assert_eq!(linked[1].what, "Linked ORD-692 to the branch `mine/ORD-692` (its name has the key)");
    assert!(linked.iter().all(|k| k.task == Some(id)), "the team's task keeps the record");
}

#[test]
fn a_ticket_handed_to_the_team_says_what_was_done_on_it() {
    let mut w = two_tickets();
    w.found(&worked::Seen {
        branches: Some(vec![worked::SeenBranch { name: "mine/ORD-692".into(), ..Default::default() }]),
        ..Default::default()
    });
    let id = w.mirror_of("ORD-692");
    w.you(FactoryAction::HandToTeam { task: id, repository: None }).unwrap();
    assert!(w.task(id).goal.contains("There is work on it already: the branch `mine/ORD-692`."), "{}", w.task(id).goal);

    w.add(new_task("[ORD-69] Rules"));
    w.found(&worked::Seen::default());
    let refused = w.you(FactoryAction::HandToTeam { task: w.mirror_of("ORD-69"), repository: None }).unwrap_err();
    assert_eq!(refused.message, "The team works on ORD-69 already.");
    // Its own card follows Jira while the team has a task for it.
    w.mirror(vec![mirrored("ORD-69", "Testing", TaskState::Testing)]);
    assert_eq!(w.is(w.mirror_of("ORD-69")), TaskState::Testing);
}

#[test]
fn a_book_without_ticket_notes_still_loads() {
    let mut old = serde_json::to_value(Book::default()).unwrap();
    old.as_object_mut().unwrap().remove("tickets").unwrap();
    assert!(serde_json::from_value::<Book>(old).unwrap().tickets.is_empty());
}

fn close(tasks: &[u32]) -> FactoryAction {
    let items = vec![GoalItem { text: "1".into(), tasks: tasks.to_vec(), note: None }];
    FactoryAction::FinishGoal { items, note: "Open index.html".into() }
}

#[test]
fn a_defect_against_a_line_keeps_the_goal_open_and_an_extra_does_not() {
    let mut w = planned(1, &["Booking"]);
    let id = w.add(new_task("Booking"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let results = w.all(id, CheckState::Passed, None);
    let found = |line: Option<&str>, what: &str| NewDefect {
        line: line.map(Into::into),
        what: what.into(),
        expected: None,
        here: false,
    };
    let unknown = w.reports(id, results.clone(), vec![found(Some("7"), "It is slow")]).unwrap_err();
    assert!(unknown.message.contains("no line"), "{}", unknown.message);
    let defects = vec![found(Some("1"), "The date is a day off"), found(None, "The logo is no link")];
    w.reports(id, results, defects).unwrap();
    w.land(id);
    assert_eq!(w.is(id), TaskState::Done, "what the change did not cause does not hold it up");

    let refused = w.by("Lead", close(&[id])).unwrap_err().message;
    assert!(refused.contains("a day off") && !refused.contains("logo"), "{refused}");
    let waive = || FactoryAction::WaiveDefect { defect: "d1".into(), note: None };
    assert!(w.by("Lead", waive()).is_err(), "only the person lets one be");

    let fix = w.add(NewTask { fixes: vec!["d1".into()], ..new_task("The right date") });
    w.build(fix);
    assert_eq!(w.state.plan.defects[0].state, DefectState::Fixed);
    w.by("Lead", close(&[id, fix])).unwrap();
    let whole = w.trial();
    w.start_all();
    // The trial finds something; the person can live with it.
    let results = w.all(whole, CheckState::Failed, None);
    w.reports(whole, results, vec![]).unwrap();
    assert!(w.by("Lead", close(&[id, fix])).is_err());
    let open =
        w.state.plan.defects.iter().find(|d| d.state == DefectState::Open && d.line.is_some()).unwrap().id.clone();
    w.you(FactoryAction::WaiveDefect { defect: open, note: None }).unwrap();
    w.by("Lead", close(&[id, fix])).unwrap();
    w.prepared();
    let asked = w.decision();
    assert!(asked.why.as_deref().unwrap().contains("The logo is no link"), "{asked:?}");
}

#[test]
fn what_the_person_wants_different_opens_the_goal_again() {
    let mut w = planned(1, &["Booking"]);
    let id = w.add(new_task("Booking"));
    w.build(id);
    w.by("Lead", close(&[id])).unwrap();
    let whole = w.trial();
    w.start_all();
    w.report(whole, &[]).unwrap();
    w.prepared();
    w.answer("changes", Some("Make the button larger")).unwrap();
    assert!(w.state.plan.met.is_none() && w.state.book.closing.is_none());
    assert_eq!(told_lead(&w, "Make the button larger"), 1);
    let said = w.state.messages.iter().rfind(|m| m.author == "You").unwrap().id.clone();
    w.by(
        "Lead",
        FactoryAction::Post { task: None, text: "On it".into(), reply_to: Some(said), proof: vec![], pin: None },
    )
    .unwrap();
    let bigger = w.add(NewTask { from_message: None, ..new_task("A larger button") });
    w.build(bigger);
    // What a user sees has changed, so it is tried again.
    w.by("Lead", close(&[id, bigger])).unwrap();
    assert_ne!(w.trial(), whole);
}

#[test]
fn more_work_stops_the_closing_and_the_person_is_asked_anew() {
    let mut w = planned(1, &["Booking"]);
    let id = w.add(new_task("Booking"));
    w.build(id);
    w.by("Lead", close(&[id])).unwrap();
    let whole = w.trial();
    w.start_all();
    // What it was like to use is told in words where no command can show it.
    let used = |state| CheckResult {
        check: "c1".into(),
        state,
        note: Some("Booked a table for two and saw it in the list".into()),
        expected: None,
        proof: vec![],
        cause: None,
    };
    w.reports(whole, vec![used(CheckState::Passed)], vec![]).unwrap();
    w.prepared();
    let first = w.decision();
    let told = |w: &World| w.state.messages.iter().filter(|m| m.decision.as_deref() == Some(&first.id)).count();
    assert_eq!(told(&w), 1);

    let idea = || FactoryAction::AddTask { task: new_task("A larger button") };
    let refused = w.by("Lead", idea()).unwrap_err().message;
    assert!(refused.contains("when the person asks"), "{refused}");
    let extra = w.you(idea()).unwrap().unwrap().parse().unwrap();
    assert!(w.state.book.closing.is_none() && w.state.waiting().next().is_none());
    let aside = FactoryAction::SetAside { task: extra, reason: "Not needed".into() };
    w.by("Lead", aside).unwrap();
    w.by("Lead", close(&[id])).unwrap();
    w.prepared();
    let again = w.decision();
    assert!(again.id == first.id && again.revision > first.revision);
    assert_eq!(told(&w), 2, "the person hears of it again");
}

#[test]
fn a_plan_changed_during_the_trial_ends_the_trial() {
    let mut w = planned(1, &["Booking"]);
    let id = w.add(new_task("Booking"));
    w.build(id);
    w.by("Lead", close(&[id])).unwrap();
    let whole = w.trial();
    w.start_all();
    let change = PlanChange { in_scope: Some(vec!["Booking for groups".into()]), ..PlanChange::default() };
    w.you(FactoryAction::SetPlan { revision: w.state.plan.revision, change }).unwrap();
    assert!(w.task(whole).is_aside() && w.state.book.closing.is_none());
}

#[test]
fn a_test_that_is_wrong_is_nobodys_failed_attempt_however_it_is_reported() {
    let mut w = World::new(1, 1);
    let id = w.add(NewTask { checks: vec!["One".into(), "Two".into()], ..new_task("Sign in") });
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let mut results = w.all(id, CheckState::Failed, Some(FailureCause::Proof));
    let mut second = results.pop().unwrap();
    w.reports(id, results, vec![]).unwrap();
    (second.state, second.cause, second.note) = (CheckState::Passed, None, None);
    w.reports(id, vec![second], vec![]).unwrap();
    assert_eq!((w.is(id), w.task(id).attempts), (TaskState::Building, 0));
}

#[test]
fn this_computers_fault_is_not_the_builders() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.hand_over(id, &["src/a.ts"], "").unwrap();
    w.start_all();
    let results = w.all(id, CheckState::Failed, Some(FailureCause::Environment));
    w.reports(id, results, vec![]).unwrap();
    let t = w.task(id);
    assert_eq!((t.card.returns, t.candidates.len()), (0, 1), "it did not go back");
    assert!(t.checks.iter().all(|k| k.state != CheckState::Failed), "{:?}", t.checks);
}

#[test]
fn the_same_files_need_no_second_test() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let hand_over = |w: &mut World, commit: &str, tree: &str| {
        let holder = w.task(id).holder().unwrap().to_owned();
        let actor = member(&w.state, &holder);
        let facts = CandidateFacts { tree: tree.into(), ..facts(commit, &["src/a.ts"]) };
        let tests = vec![CheckTest { check: "c1".into(), test: Some("src/a.test.ts".into()), why: None }];
        let action = FactoryAction::Handover { task: id, note: String::new(), tests, person: None };
        w.change(&actor, Some(facts), |c| apply(c, action)).unwrap();
        w.start_all();
    };
    w.start_all();
    hand_over(&mut w, "one", "t1");
    assert_eq!(w.task(id).checks[0].test.as_deref(), Some("src/a.test.ts"));
    w.report(id, &[]).unwrap();
    // It conflicts with what landed meanwhile; merging the branch changes no file of the task.
    let e = w.take(|k| matches!(k, EffectKind::Integrate { .. })).unwrap();
    let reason = "it conflicts".to_owned();
    let (fault, failed) = (None, None);
    w.end(&e, EffectOutcome::Rejected { reason, proof: vec![], conflict: true, files: vec![], fault, failed });
    w.start_all();
    assert_eq!(w.is(id), TaskState::Building);
    hand_over(&mut w, "two", "t1");
    assert!(w.task(id).checks.iter().all(|k| k.state == CheckState::Passed), "{:?}", w.task(id).checks);
    w.land(id);
    assert_eq!(w.is(id), TaskState::Done);
}

#[test]
fn a_task_inside_what_was_handed_over_asks_nobody_and_keeps_its_access() {
    let mut w = World::new(1, 1);
    w.state.delegation.by_request = vec!["config.txt".into()];
    let id = w.add(NewTask { may_touch: vec!["src/**".into()], ..new_task("Sign in") });
    w.start_all();
    let edit = |target: &str| FactoryAction::AskAccess {
        task: id,
        action: "Edit".into(),
        target: target.into(),
        why: "Its page is described there.".into(),
    };
    w.by("Builder-1", edit("docs/sign-in.md")).unwrap();
    assert_eq!(w.state.grants[0].state, GrantState::Active, "nobody had to answer");
    w.by("Builder-1", edit("config.txt")).unwrap();
    let asked = w.state.grants[1].clone();
    assert_eq!(asked.state, GrantState::Waiting, "this one is given on request");
    let answer = FactoryAction::AnswerAccess {
        grant: asked.id,
        revision: asked.revision,
        answer: GrantAnswer::ApproveForTask,
        note: None,
    };
    w.by("Lead", answer).unwrap();
    let files = ["src/a.ts", "docs/sign-in.md", "config.txt"];
    w.hand_over(id, &files, "").unwrap();
    w.start_all();
    w.report(id, &[0]).unwrap();
    w.start_all();
    // The second round needs the same places.
    w.hand_over(id, &files, "").unwrap();
    w.start_all();
    w.report(id, &[]).unwrap();
    w.land(id);
    assert!(w.state.grants.iter().all(|g| g.state != GrantState::Active), "it ends with the task");
}

impl World {
    fn standup(&self) -> Standup {
        crate::standup::standup(&self.state, StandupRange::Today, None, self.now).unwrap()
    }

    fn ask_standup(&mut self, task: Option<u32>, section: Option<StandupSectionId>, text: &str) -> String {
        let range = StandupRange::Today;
        self.you(FactoryAction::StandupAsk { range, task, section, text: text.into() }).unwrap();
        self.state.messages.last().unwrap().id.clone()
    }

    fn write(&mut self, text: StandupText) -> IdeResult<()> {
        self.by("Lead", FactoryAction::StandupWrite { text }).map(drop)
    }
}

fn line(task: u32, section: StandupSectionId, title: &str) -> StandupLine {
    StandupLine { task, section, title: title.into(), text: Some("The page is being built.".into()), ask: None }
}

fn standup_text(items: Vec<StandupLine>) -> StandupText {
    StandupText { summary: None, items, reply_to: None, remember: None, short: None, people: None }
}

fn in_standup(standup: &Standup, id: u32) -> (StandupSectionId, StandupItem) {
    let mut all = standup.sections.iter().flat_map(|s| s.items.iter().map(move |i| (s.id, i.clone())));
    all.find(|(_, i)| i.task == id).unwrap()
}

#[test]
fn an_answer_to_a_question_about_the_standup_becomes_a_note_under_its_task() {
    let mut w = World::new(2, 1);
    let first = w.add(new_task("Sign in"));
    let later = w.add(NewTask { after: vec![first], ..new_task("Sign out") });
    w.start_all();
    // The task is found in the words when none was picked.
    let asked = w.ask_standup(None, None, &format!("What is still open on #{first}?"));
    let wakes = |e: &Effect| matches!(&e.kind, EffectKind::Wake { member, .. } if member == "Lead");
    assert!(w.effects.iter().any(wakes));
    assert_eq!(w.state.message(&asked).unwrap().text, format!("Standup, #{first}: What is still open on #{first}?"));
    let waits = w.standup().pending;
    assert_eq!((waits.len(), waits[0].task), (1, Some(first)));
    // It changes no work, so nothing waits for it.
    w.build(first);
    assert_ne!(w.is(later), TaskState::Planned);
    let answer = FactoryAction::Post {
        task: None,
        text: "Nothing. It is part of the product.".into(),
        reply_to: Some(asked),
        proof: vec![],
        pin: None,
    };
    w.by("Lead", answer).unwrap();
    let is = w.standup();
    assert!(is.pending.is_empty());
    assert_eq!((is.notes.len(), is.notes[0].task), (1, Some(first)));
    assert_eq!(is.notes[0].question, format!("What is still open on #{first}?"));
    assert_eq!(is.notes[0].text, "Nothing. It is part of the product.");
    w.you(FactoryAction::StandupRemoveNote { note: is.notes[0].id.clone() }).unwrap();
    assert!(w.standup().notes.is_empty());
    assert!(w.you(FactoryAction::StandupRemoveNote { note: is.notes[0].id.clone() }).is_err());
}

#[test]
fn a_question_needs_words_and_a_task_that_is_in_the_standup() {
    let mut w = World::new(1, 1);
    w.add(new_task("Sign in"));
    let ask = |task, text: &str| FactoryAction::StandupAsk {
        range: StandupRange::Today,
        task,
        section: None,
        text: text.into(),
    };
    assert!(w.you(ask(None, "  ")).is_err());
    assert_eq!(w.you(ask(Some(9), "Where is it?")).unwrap_err().kind, ErrorKind::NotFound);
    assert!(w.by("Lead", ask(None, "Where is it?")).is_err(), "only the person asks here");
}

#[test]
fn the_leads_sentences_hold_until_their_task_moves() {
    use StandupSectionId::{Done, Moving};
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    assert_eq!(w.standup().written_ms, None);
    let summary = Some("One thing is moving.".into());
    w.write(StandupText { summary, ..standup_text(vec![line(id, Moving, "Guests can sign in")]) }).unwrap();
    let is = w.standup();
    assert_eq!((is.summary.as_str(), is.written_ms, is.outdated), ("One thing is moving.", Some(w.now), false));
    let (_, item) = in_standup(&is, id);
    assert_eq!((item.title.as_str(), item.detail.as_deref()), ("Guests can sign in", Some("The page is being built.")));
    w.build(id);
    let is = w.standup();
    let (section, item) = in_standup(&is, id);
    // What it does for a user is still so; where it is, is not.
    assert_eq!((section, item.title.as_str()), (Done, "Guests can sign in"));
    assert_ne!(item.detail.as_deref(), Some("The page is being built."));
    assert_eq!(is.summary, "One thing was released.");
    assert!(is.outdated);
}

#[test]
fn the_lead_writes_only_what_the_record_has() {
    use StandupSectionId::{Done, Moving};
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let mut refused = |items: Vec<StandupLine>, why: &str| {
        let e = w.write(standup_text(items)).unwrap_err().message;
        assert!(e.contains(why), "{e}");
    };
    refused(vec![], "nothing to write");
    refused(vec![line(99, Moving, "Something")], "#99 is not in this standup");
    refused(vec![line(id, Done, "Guests can sign in")], "the board has it in Moving");
    refused(vec![line(id, Moving, "Sign in"), line(id, Moving, "Sign in")], "twice");
    refused(vec![line(id, Moving, "It waits for #99")], "no such task");
    let asks = |who: &str| StandupLine {
        ask: Some(StandupQuestion { who: who.into(), text: "Is the text right?".into() }),
        ..line(id, Moving, "Guests can sign in")
    };
    refused(vec![asks("Builder 1")], "outside the team");
    refused(vec![asks("@Tester")], "outside the team");
    assert_eq!(in_standup(&w.standup(), id).1.title, "Sign in", "a refused text changes nothing");
    w.write(standup_text(vec![asks("Ida Holm")])).unwrap();
    assert_eq!(in_standup(&w.standup(), id).1.ask.unwrap().who, "Ida Holm");
    let text = standup_text(vec![line(id, Moving, "Guests can sign in")]);
    let write = FactoryAction::StandupWrite { text };
    assert!(w.you(write.clone()).is_err() && w.by("Builder-1", write).is_err());
}

#[test]
fn a_wish_rewrites_the_standup_and_is_remembered() {
    use StandupSectionId::Moving;
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let asked = w.ask_standup(None, Some(Moving), "Say it for people who don't build software, without the detail");
    let text = StandupText {
        reply_to: Some(asked.clone()),
        remember: Some("Write for people who don't build software".into()),
        short: Some(true),
        ..standup_text(vec![line(id, Moving, "Guests can sign in")])
    };
    w.write(text).unwrap();
    let is = w.standup();
    assert!(is.pending.is_empty() && is.notes.is_empty());
    assert_eq!((is.form.short, is.form.wishes.len()), (vec![Moving], 1));
    let told = w.state.messages.last().unwrap();
    assert_eq!((told.kind, told.reply_to.as_deref()), (MessageKind::Told, Some(asked.as_str())));
    w.you(FactoryAction::StandupForget { wish: is.form.wishes[0].clone() }).unwrap();
    w.you(FactoryAction::StandupForm { section: None, short: Some(false), people: Some(true) }).unwrap();
    let form = w.standup().form;
    assert!(form.wishes.is_empty() && form.short.is_empty());
    assert_eq!(form.people.len(), 4);
    let text = StandupText { reply_to: Some("nothing".into()), ..standup_text(vec![line(id, Moving, "Sign in")]) };
    assert!(w.write(text).is_err());
}

#[test]
fn writing_it_again_is_asked_once_and_ends_with_the_text() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    let again = FactoryAction::StandupRefresh { range: StandupRange::Today };
    w.you(again.clone()).unwrap();
    let messages = w.state.messages.len();
    w.you(again).unwrap();
    assert_eq!(w.state.messages.len(), messages);
    assert!(w.standup().writing);
    let request = w.state.messages.last().unwrap().id.clone();
    let brief = crate::standup::brief(&w.state, &[&request], w.now).unwrap();
    assert!(brief.contains(&format!("#{id} “Sign in”")) && brief.contains("board_standup"), "{brief}");
    assert!(crate::standup::brief(&w.state, &["another"], w.now).is_none());
    w.write(standup_text(vec![line(id, StandupSectionId::Moving, "Guests can sign in")])).unwrap();
    assert!(!w.standup().writing);
}

#[test]
fn nothing_new_starts_before_the_lead_has_read_the_person() {
    let mut w = World::new(2, 1);
    let first = w.add(new_task("Sign in"));
    let later = w.add(NewTask { after: vec![first], ..new_task("Sign out") });
    let other = w.add(NewTask { after: vec![first], ..new_task("Reset") });
    w.start_all();
    w.you(FactoryAction::Post {
        task: None,
        text: format!("Please set #{later} aside"),
        reply_to: None,
        proof: vec![],
        pin: None,
    })
    .unwrap();
    assert!(w.task(later).is_aside(), "a plain order needs nobody to read it");
    w.build(first);
    assert_eq!(w.is(other), TaskState::Planned, "the Lead has not read the message yet");
    w.tick(HEARD_MS);
    assert_ne!(w.is(other), TaskState::Planned, "a Lead that is gone holds nothing up for good");
}

fn to_lead(text: &str, task: Option<u32>, quote: Option<TalkQuote>) -> FactoryAction {
    let about = TalkAbout {
        label: task.map_or("OrderService.cs".into(), |t| format!("#{t} Sign in")),
        task,
        ticket: None,
        file: None,
        quote,
        place: None,
        of: None,
    };
    FactoryAction::AskLead { text: text.into(), about: Some(about), proof: vec![] }
}

#[test]
fn what_the_person_was_looking_at_goes_with_their_message() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    w.start_all();
    w.effects.clear();
    let quote = TalkQuote { label: "Comment by Eva".into(), text: "é".repeat(5000), task: Some(id) };
    w.you(to_lead("Is this right, @Builder?", Some(id), Some(quote))).unwrap();
    let said = w.state.messages.last().unwrap();
    // One conversation, whichever task it is about, and only the Lead is asked.
    assert_eq!(said.task, None);
    assert_eq!(said.deliveries.iter().map(|d| d.member.as_deref()).collect::<Vec<_>>(), [Some("Lead")]);
    let about = said.about.as_ref().unwrap();
    assert_eq!(about.task, Some(id));
    assert_eq!(about.quote.as_ref().unwrap().text.chars().count(), 4001);
    let delivery = said.deliveries[0].id.clone();
    let wakes = |e: &Effect| match &e.kind {
        EffectKind::Wake { member, deliveries } => member == "Lead" && deliveries.contains(&delivery),
        _ => false,
    };
    assert!(w.effects.iter().any(wakes));

    assert!(w.you(to_lead("And this?", Some(99), None)).is_err(), "there is no such task");
    assert!(w.you(to_lead("  ", Some(id), None)).is_err());
}

#[test]
fn what_the_lead_passes_on_is_in_the_other_task() {
    let mut w = World::new(2, 1);
    let here = w.add(new_task("Sign in"));
    let there = w.add(new_task("Reset"));
    w.start_all();
    w.you(to_lead(&format!("Tell #{there} that cash stays as it is"), Some(here), None)).unwrap();
    let said = w.state.messages.last().unwrap().id.clone();
    let pass = |text: &str, message: &str| FactoryAction::PassToTeam {
        task: there,
        text: text.into(),
        message: message.into(),
    };
    assert!(w.by("Lead", pass("Cash stays as it is.", &said)).is_err(), "nobody would act on it");
    assert!(w.by("Builder-1", pass("@Builder Cash stays as it is.", &said)).is_err());
    w.by("Lead", pass("@Builder Cash stays as it is.", &said)).unwrap();

    let detail = view::task(&w.state, there).unwrap();
    let passed = detail.messages.iter().find(|m| m.through.is_some()).unwrap();
    assert_eq!(passed.through, Some(PassedFrom { message: said.clone(), task: Some(here) }));
    assert_eq!(passed.author, "Lead");
    assert_eq!(passed.deliveries[0].member.as_deref(), w.task(there).holder());
    assert_eq!(
        w.state.message(&said).unwrap().passed,
        [PassedOn { task: there, to: Role::Builder, message: passed.id.clone() }]
    );
    assert!(view::task(&w.state, here).unwrap().messages.iter().all(|m| m.through.is_none()));

    let own = passed.id.clone();
    assert!(w.by("Lead", pass("@Builder Again.", &own)).is_err(), "the Lead's own words are no message of the person");
}

#[test]
fn a_silent_lead_is_started_again_at_once() {
    let mut w = World::new(1, 1);
    w.you(to_lead("How far?", None, None)).unwrap();
    for _ in 0..4 {
        w.effects.clear();
        w.tick(PICKUP_MS + 1.0);
    }
    assert_eq!(w.state.member("Lead").unwrap().state, MemberState::NotAnswering);
    w.effects.clear();
    let restart = |model: &str| FactoryAction::SetModel {
        member: "Lead".into(),
        model: model.into(),
        effort: None,
        reason: "The Lead was not answering".into(),
    };
    let wakes = |e: &Effect| matches!(&e.kind, EffectKind::Wake { member, .. } if member == "Lead");
    let woken = |w: &World| w.effects.iter().any(wakes);
    w.you(restart("opus")).unwrap();
    assert!(woken(&w));
    w.effects.clear();
    w.you(restart("opus")).unwrap();
    assert!(woken(&w), "on the same model too");
}

fn refuse(w: &mut World, member: &str, model: &str) -> bool {
    w.change(&Actor::Host, None, |c| Ok(team::model_refused(c, member, model, false))).unwrap()
}

fn needs_a_model(w: &World) -> usize {
    let told =
        |k: &EffectKind| matches!(k, EffectKind::Notify { title, .. } if title == "The team needs another model");
    w.effects.iter().filter(|e| told(&e.kind)).count()
}

#[test]
fn a_model_the_account_does_not_allow_gives_way_to_the_next_one_of_the_role() {
    let mut w = World::new(2, 1);
    let model = |w: &World, name: &str| w.state.member(name).unwrap().model.clone().unwrap();
    assert!(refuse(&mut w, "Builder-1", "claude-opus-5-6"));
    assert_eq!(
        (model(&w, "Builder-1"), model(&w, "Builder-2")),
        ("claude-sonnet-5-6".into(), "claude-sonnet-5-6".into())
    );
    assert_eq!(w.state.member("Builder-2").unwrap().usual_model.as_deref(), Some("claude-opus-5-6"));
    assert_eq!(model(&w, "Lead"), "claude-fable-5-2");
    let trouble = team::model_trouble(&w.state);
    assert_eq!(trouble.iter().map(|t| t.role).collect::<Vec<_>>(), [Role::Lead, Role::Builder]);
    assert_eq!(trouble[1].instead.as_deref(), Some("claude-sonnet-5-6"));
    assert_eq!(needs_a_model(&w), 0, "nobody has to do anything");
    let again = FactoryAction::SetModel {
        member: "Builder-1".into(),
        model: "claude-opus-5-6".into(),
        effort: None,
        reason: "Hard".into(),
    };
    assert!(w.by("Lead", again).is_err(), "the Lead does not choose it either");
}

#[test]
fn a_team_without_a_model_waits_and_the_person_hears_of_it_once() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let start = w.take(|k| matches!(k, EffectKind::StartWork { .. })).unwrap();
    assert!(refuse(&mut w, "Builder-1", "claude-opus-5-6"));
    assert!(!refuse(&mut w, "Builder-1", "claude-sonnet-5-6"));
    let next = w.add(new_task("Sign out"));
    w.end(&start, EffectOutcome::Failed { reason: "Waits for another model".into() });
    refuse(&mut w, "Builder-1", "claude-sonnet-5-6");
    assert_eq!(needs_a_model(&w), 1);
    assert_eq!(w.state.waiting().count(), 0, "the task asks nothing of its own");
    assert_eq!(w.is(id), TaskState::Building);
    assert_eq!(w.is(next), TaskState::Planned);
    let starts = |w: &World| w.effects.iter().filter(|e| matches!(e.kind, EffectKind::StartWork { .. })).count();
    w.tick(LEASE_MS + 1.0);
    assert_eq!(starts(&w), 0, "nothing is tried while there is no model");

    let mut team = w.state.team.clone();
    team.iter_mut().find(|r| r.role == Role::Builder).unwrap().model = Some("claude-opus-5-5".into());
    w.you(FactoryAction::SetTeam { team }).unwrap();
    assert_eq!(w.state.member("Builder-1").unwrap().model.as_deref(), Some("claude-opus-5-5"));
    assert_eq!(starts(&w), 1, "it goes on by itself");
    assert!(!w.state.book.trouble.contains_key(&id));
}

#[test]
fn a_lead_without_a_model_answers_again_when_its_model_is_allowed() {
    let mut w = World::new(1, 1);
    assert!(refuse(&mut w, "Lead", "claude-opus-5-6"));
    assert!(refuse(&mut w, "Lead", "claude-fable-5-2"));
    assert!(!refuse(&mut w, "Lead", "claude-sonnet-5-6"));
    assert_eq!(w.state.member("Lead").unwrap().state, MemberState::NotAnswering);
    assert_eq!(needs_a_model(&w), 1);
    let notices = w.effects.iter().filter(|e| matches!(e.kind, EffectKind::Notify { .. })).count();
    assert_eq!(notices, 1, "and not also that the Lead is silent");
    let lead = team::model_trouble(&w.state).into_iter().find(|t| t.role == Role::Lead).unwrap();
    assert_eq!((lead.model.as_str(), lead.instead), ("claude-opus-5-6", None));

    w.effects.clear();
    w.change(&Actor::Host, None, |c| {
        team::models_allowed(c, "claude", &["claude-opus-5-6".into()]);
        Ok(())
    })
    .unwrap();
    assert_eq!(w.state.member("Lead").unwrap().model.as_deref(), Some("claude-opus-5-6"));
    assert!(w.effects.iter().any(|e| matches!(&e.kind, EffectKind::Wake { member, .. } if member == "Lead")));
}

#[test]
fn a_message_from_an_earlier_version_still_opens() {
    let mut w = World::new(1, 1);
    w.you(to_lead("How far?", None, None)).unwrap();
    let mut json = serde_json::to_value(w.state.messages.last().unwrap()).unwrap();
    for field in ["about", "passed", "through"] {
        assert!(json.as_object_mut().unwrap().remove(field).is_some());
    }
    let old: Message = serde_json::from_value(json).unwrap();
    assert!(old.about.is_none() && old.passed.is_empty() && old.through.is_none());
}

// ---------------------------------------------------------------------------------------------
// The person's words come first

fn woken(w: &World, member: &str) -> Vec<Vec<String>> {
    let of = |e: &Effect| match &e.kind {
        EffectKind::Wake { member: m, deliveries } if m == member => Some(deliveries.clone()),
        _ => None,
    };
    w.effects.iter().filter_map(of).collect()
}

/// The person's last message, with its request to the Lead.
fn asked(w: &World) -> (Message, Delivery) {
    let m = w.state.messages.iter().rev().find(|m| m.author == "You").unwrap().clone();
    let d = m.deliveries.iter().find(|d| d.member.as_deref() == Some("Lead")).unwrap().clone();
    (m, d)
}

fn notice(w: &mut World, text: &str) -> String {
    w.change(&Actor::Host, None, |c| {
        let id = talk::tell_lead(c, None, text);
        Ok(c.state.message(&id).unwrap().deliveries[0].id.clone())
    })
    .unwrap()
}

#[test]
fn a_paused_factory_answers_the_person_and_nobody_starts() {
    let mut w = World::new(1, 1);
    let id = w.add(new_task("Sign in"));
    let next = w.add(new_task("Search"));
    w.start_all();
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    w.effects.clear();
    let in_health = {
        let FactoryAction::AskLead { about, .. } = to_lead("", Some(id), None) else { unreachable!() };
        let about = about.map(|a| TalkAbout { place: Some(TalkPlace::Health), ..a });
        FactoryAction::AskLead { text: "Why does this come back?".into(), about, proof: vec![] }
    };
    let in_task = FactoryAction::AskInTask { task: id, text: "How far is it?".into(), about: None, proof: vec![] };
    for ask in [to_lead("What is left?", None, None), in_task, in_health] {
        w.effects.clear();
        w.you(ask).unwrap();
        let (message, delivery) = asked(&w);
        assert_eq!(woken(&w, "Lead"), [vec![delivery.id.clone()]]);
        assert_eq!(w.effects.len(), 1, "nobody else is started: {:?}", w.effects);
        w.by("Lead", FactoryAction::PickUp { delivery: delivery.id }).unwrap();
        let answer = FactoryAction::Post {
            task: message.task,
            text: "One task is left.".into(),
            reply_to: Some(message.id.clone()),
            proof: vec![],
            pin: None,
        };
        w.by("Lead", answer).unwrap();
        assert_eq!(w.state.message(&message.id).unwrap().deliveries[0].state, DeliveryState::Answered);
    }
    // What would move work is refused in the same words, whatever it is.
    let set_aside = FactoryAction::SetAside { task: next, reason: "Later".into() };
    for held in [
        FactoryAction::AddTask { task: new_task("Bills") },
        FactoryAction::Assign { task: next, member: "Builder-1".into() },
        FactoryAction::Restart { task: id },
        set_aside.clone(),
    ] {
        assert_eq!(w.by("Lead", held).unwrap_err().message, policy::PAUSED);
    }
    assert!(!w.task(next).is_aside());
    w.you(FactoryAction::Resume).unwrap();
    w.by("Lead", set_aside).unwrap();
}

#[test]
fn a_message_nobody_picked_up_is_asked_again_while_paused() {
    let mut w = World::new(1, 1);
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    w.you(to_lead("How far?", None, None)).unwrap();
    w.effects.clear();
    w.tick(PICKUP_MS + 1.0);
    assert_eq!(woken(&w, "Lead"), [vec![asked(&w).1.id]]);
}

#[test]
fn what_the_factory_tells_the_lead_waits_for_the_person_and_for_the_resume() {
    let mut w = World::new(1, 1);
    w.you(to_lead("How far?", None, None)).unwrap();
    let person = asked(&w).1.id;
    let first = notice(&mut w, "Look at the board.");
    assert_eq!(woken(&w, "Lead"), [vec![person.clone()]], "the notice has no turn of its own yet");
    w.by("Lead", FactoryAction::PickUp { delivery: person.clone() }).unwrap();
    assert_eq!(woken(&w, "Lead"), [vec![person], vec![first.clone()]], "it comes right after");

    // One the host had already queued is taken back, and comes after the person's as well.
    w.by("Lead", FactoryAction::PickUp { delivery: first.clone() }).unwrap();
    w.effects.clear();
    w.you(to_lead("And the menu?", None, None)).unwrap();
    let back = first.clone();
    w.change(&Actor::Host, None, |c| {
        hold_back(c, &[back]);
        Ok(())
    })
    .unwrap();
    let person = asked(&w).1.id;
    assert_eq!(woken(&w, "Lead"), [vec![person.clone()]]);
    w.by("Lead", FactoryAction::PickUp { delivery: person }).unwrap();
    assert_eq!(woken(&w, "Lead").last().unwrap(), &vec![first]);

    // During a pause nothing of it goes out; afterwards all of it does.
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    w.effects.clear();
    let second = notice(&mut w, "Look once more.");
    w.tick(PICKUP_MS + 1.0);
    assert!(woken(&w, "Lead").is_empty());
    w.you(FactoryAction::Resume).unwrap();
    assert!(woken(&w, "Lead").concat().contains(&second));

    // A Lead that never reads the person keeps the rest waiting for a while only.
    w.you(to_lead("Hello?", None, None)).unwrap();
    let third = notice(&mut w, "And again.");
    assert!(!woken(&w, "Lead").concat().contains(&third));
    w.tick(HEARD_MS);
    assert!(woken(&w, "Lead").concat().contains(&third));
}

#[test]
fn a_lead_that_fails_is_said_at_once_and_asked_again_on_request() {
    let mut w = World::new(1, 1);
    w.you(to_lead("How far?", None, None)).unwrap();
    let (message, first) = asked(&w);
    w.by("Lead", FactoryAction::PickUp { delivery: first.id.clone() }).unwrap();
    let told = notice(&mut w, "Look at the board.");
    let fail = |w: &mut World| {
        w.change(&Actor::Host, None, |c| {
            lead_failed(c, "The agent stopped: the connection was closed");
            Ok(())
        })
        .unwrap();
    };
    fail(&mut w);
    let failed = asked(&w).1;
    assert_eq!((failed.state, failed.attempts), (DeliveryState::NotDelivered, 1));
    assert_eq!(failed.reason.as_deref(), Some("The agent stopped: the connection was closed"));
    let (m, d) = talk::find(&w.state, &told).unwrap();
    assert_eq!(w.state.messages[m].deliveries[d].state, DeliveryState::Queued, "only the person is told");

    w.effects.clear();
    let again = || FactoryAction::AskAgain { message: message.id.clone() };
    assert!(w.by("Lead", again()).is_err());
    w.you(again()).unwrap();
    let second = asked(&w).1;
    assert_ne!(second.id, first.id, "the session takes the old one for something it has read");
    assert_eq!((second.state, second.reason.clone()), (DeliveryState::Queued, None));
    assert_eq!(woken(&w, "Lead"), [vec![second.id.clone()]]);
    w.you(again()).unwrap();
    assert_eq!(asked(&w).1.id, second.id, "a second press changes nothing");
    assert_eq!(asked(&w).0.text, "How far?");

    // It says nothing: whatever runs ends, and it is asked anew.
    w.by("Lead", FactoryAction::PickUp { delivery: second.id.clone() }).unwrap();
    w.effects.clear();
    w.tick(60_000.0);
    w.you(again()).unwrap();
    let third = asked(&w).1.id;
    let stops = EffectKind::StopTurn { member: "Lead".into(), deliveries: vec![second.id], whole: true };
    assert!(w.effects.iter().any(|e| e.kind == stops));
    assert!(woken(&w, "Lead").concat().contains(&third));

    // Another model answers what the first one could not.
    fail(&mut w);
    w.effects.clear();
    let model = FactoryAction::SetModel {
        member: "Lead".into(),
        model: "claude-sonnet-5-6".into(),
        effort: None,
        reason: "The other one failed".into(),
    };
    w.you(model).unwrap();
    assert_eq!(asked(&w).1.state, DeliveryState::Queued);
    assert_eq!(woken(&w, "Lead").concat(), [asked(&w).1.id]);
}

#[test]
fn the_person_stops_an_answer_and_may_ask_again() {
    let mut w = World::new(1, 1);
    w.you(to_lead("How far?", None, None)).unwrap();
    let (message, delivery) = asked(&w);
    w.effects.clear();
    let stop = || FactoryAction::StopAnswer { message: message.id.clone() };
    assert!(w.by("Lead", stop()).is_err());
    w.you(stop()).unwrap();
    assert_eq!((asked(&w).1.state, asked(&w).1.reason.as_deref()), (DeliveryState::Blocked, Some("You stopped it.")));
    let stops = EffectKind::StopTurn { member: "Lead".into(), deliveries: vec![delivery.id], whole: false };
    assert_eq!(w.effects.iter().map(|e| &e.kind).collect::<Vec<_>>(), [&stops]);
    w.you(stop()).unwrap();
    assert_eq!(w.effects.len(), 1, "once is enough");
    w.you(FactoryAction::AskAgain { message: message.id.clone() }).unwrap();
    assert_eq!(asked(&w).1.state, DeliveryState::Queued);
}
