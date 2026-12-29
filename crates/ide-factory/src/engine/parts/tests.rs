use super::*;
use crate::brief::{BriefState, BriefStep};
use crate::change::KeptProof;
use crate::engine::tests::{check, facts, landing, member, project, proof};
use crate::engine::{apply, mirror, outcome, review_seen, settle as settles};
use crate::policy;
use crate::repositories::tests::payments;
use crate::state::{Actor, Effect, EffectOutcome, ReviewUpdate};
use std::collections::HashMap;
use std::sync::Arc;

const NAMES: [&str; 3] = ["shared-contracts", "orders", "notify"];

struct Board {
    state: State,
    now: f64,
    effects: Vec<Effect>,
    proof: HashMap<String, KeptProof>,
    count: u32,
}

fn row(name: &str) -> BriefRow {
    BriefRow {
        repository: name.into(),
        name: name.into(),
        verdict: Verdict::Changes,
        text: format!("{name} shows the points of a guest"),
        title: Some(format!("Points in {name}")),
        goal: None,
        evidence: vec![],
        needed: false,
        without: false,
        by_you: false,
    }
}

fn step(name: &str, after: &[&str]) -> BriefStep {
    BriefStep { repository: name.into(), after: after.iter().map(|a| (*a).to_owned()).collect(), text: String::new() }
}

fn brief(rows: &[&str], landing: LandingWay, steps: Vec<BriefStep>) -> Brief {
    Brief {
        state: BriefState::Approved,
        rows: rows.iter().map(|r| row(r)).collect(),
        questions: vec![],
        landing,
        steps,
        why: None,
        kept: vec![],
        read: 3,
        took_ms: 1.0,
        at_ms: 1.0,
        approved_ms: Some(2.0),
        trouble: None,
        revision: 1,
    }
}

/// `shared-contracts` first, then the other two.
fn contracts_first() -> Vec<BriefStep> {
    vec![step(NAMES[0], &[]), step(NAMES[1], &[NAMES[0]]), step(NAMES[2], &[NAMES[0]])]
}

impl Board {
    /// The team works in three repositories by pull request. Task 1 is `ORD-820`, not begun.
    fn new() -> Self {
        let mut state = project(3, 3);
        for name in NAMES {
            let mut there = payments(&state);
            (there.id, there.name) = (name.into(), name.into());
            there.remote = Some(format!("https://dev.azure.com/acme/shop/_git/{name}"));
            state.repositories.push(there);
        }
        let mut parent = TaskRecord::new(1, "Guests collect points", 1.0);
        parent.ticket =
            Some(Ticket { key: "ORD-820".into(), title: "Guests collect points".into(), kind: None, url: None });
        parent.card.ticket = Some("ORD-820".into());
        state.tasks.insert(1, parent);
        state.next_task = 2;
        Self { state, now: 1e12, effects: vec![], proof: HashMap::new(), count: 0 }
    }

    fn change<R>(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<R>) -> IdeResult<R> {
        self.now += 1000.0;
        let mut after = self.state.clone();
        let mut c = Change::new(&mut after, actor, self.now);
        c.proof = Arc::new(self.proof.clone());
        c.open.clone_from(&self.effects);
        self.count += 1;
        c.facts = Some(facts(&format!("commit{}", self.count), &["src/points.ts"]));
        let result = f(&mut c)?;
        settles(&mut c);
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
        self.rules();
        let mut again = self.state.clone();
        let mut c = Change::new(&mut again, &Actor::Host, self.now);
        c.open.clone_from(&self.effects);
        settles(&mut c);
        assert!(c.effects.is_empty(), "settling again caused {:?}", c.effects);
        assert_eq!(again, self.state, "settling again changed something");
        Ok(result)
    }

    /// What holds for a parent, whatever happened.
    fn rules(&self) {
        for parent in self.state.tasks.values().filter(|t| is_parent(t)) {
            assert_eq!(parent.holder(), None);
            assert!(parent.candidates.is_empty() && parent.checks.is_empty() && parent.card.pull_request.is_none());
            assert_eq!((&parent.workspace.path, &parent.workspace.branch), (&None, &None));
            if parent.is_aside() {
                continue;
            }
            let parts: Vec<&TaskRecord> = counted(&self.state, parent).collect();
            let stands = if !parts.is_empty() && parts.iter().all(|t| is_done(t)) {
                TaskState::Done
            } else if parts.iter().any(|t| has_begun(t)) {
                TaskState::Building
            } else {
                TaskState::Planned
            };
            assert_eq!(parent.card.state, stands);
            assert_eq!(parent.card.hold.is_some(), parts.is_empty());
            let numbers = parent.card.parts.as_ref().unwrap();
            assert_eq!(numbers.total as usize, parts.len());
        }
    }

    fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<()> {
        policy::check(&self.state, actor, &action)?;
        self.change(actor, |c| apply(c, action))
    }

    fn by(&mut self, name: &str, action: FactoryAction) -> IdeResult<()> {
        let actor = member(&self.state, name);
        self.act(&actor, action)
    }

    fn you(&mut self, action: FactoryAction) -> IdeResult<()> {
        self.act(&Actor::Person, action)
    }

    fn host(&mut self, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) {
        self.change(&Actor::Host, f).unwrap();
    }

    fn divide(&mut self, brief: Brief) -> IdeResult<Vec<u32>> {
        self.change(&Actor::Person, |c| {
            work::get_mut(c.state, 1)?.brief = Some(brief);
            split(c, 1)
        })
    }

    fn task(&self, id: u32) -> &TaskRecord {
        &self.state.tasks[&id]
    }

    fn is(&self, id: u32) -> TaskState {
        self.task(id).card.state
    }

    fn says(&self, id: u32) -> &str {
        self.task(id).card.hold.as_ref().map_or("", |h| h.text.as_str())
    }

    fn take(&mut self, id: u32, like: impl Fn(&EffectKind) -> bool) -> Option<Effect> {
        let at = self.effects.iter().position(|e| e.task == Some(id) && like(&e.kind))?;
        Some(self.effects.remove(at))
    }

    fn end(&mut self, effect: &Effect, with: EffectOutcome) {
        self.host(|c| outcome(c, effect, with, true));
    }

    fn sub_task(&mut self, id: u32, with: EffectOutcome) {
        let e = self.take(id, |k| matches!(k, EffectKind::MakeSubTask)).expect("no sub-task is wanted");
        self.end(&e, with);
    }

    /// Jira makes `ORD-831` and on.
    fn all_sub_tasks(&mut self, parts: &[u32]) {
        for (n, id) in parts.iter().enumerate() {
            let ticket = Ticket { key: format!("ORD-{}", 831 + n), title: String::new(), kind: None, url: None };
            self.sub_task(*id, EffectOutcome::SubTaskMade { ticket });
        }
    }

    fn checks(&mut self, parts: &[u32]) {
        for id in parts {
            let revision = self.task(*id).card.revision;
            let changes = TaskChange { checks: Some(vec!["The points are shown".into()]), ..Default::default() };
            self.by("Lead", FactoryAction::EditTask { task: *id, revision, change: changes }).unwrap();
        }
    }

    /// Divided, with sub-tasks and checks: the first ones are being built.
    fn divided(names: &[&str], way: LandingWay, steps: Vec<BriefStep>) -> (Self, Vec<u32>) {
        let mut b = Self::new();
        let parts = b.divide(brief(names, way, steps)).unwrap();
        b.all_sub_tasks(&parts);
        b.checks(&parts);
        (b, parts)
    }

    fn start(&mut self) {
        while let Some(at) = self.effects.iter().position(|e| matches!(e.kind, EffectKind::StartWork { .. })) {
            let e = self.effects.remove(at);
            let EffectKind::StartWork { member } = e.kind.clone() else { unreachable!() };
            let session = format!("s-{member}");
            self.end(&e, EffectOutcome::Started { member, session, worktree: None, branch: None });
        }
    }

    /// Built, and tried by a Tester.
    fn try_out(&mut self, id: u32, passes: bool) {
        self.start();
        assert_eq!(self.is(id), TaskState::Building);
        let builder = self.task(id).holder().unwrap().to_owned();
        let action = FactoryAction::Handover { task: id, note: String::new(), tests: vec![], person: None };
        self.by(&builder, action).unwrap();
        self.start();
        self.count += 1;
        self.now += 1000.0;
        let digest = format!("d{}", self.count);
        self.proof.insert(digest.clone(), KeptProof { mime: "text/plain".into(), bytes: 1.0, at_ms: self.now });
        let result = |k: &TaskCheck| CheckResult {
            check: k.id.clone(),
            state: if passes { CheckState::Passed } else { CheckState::Failed },
            note: (!passes).then(|| "It broke".into()),
            expected: Some("It holds".into()),
            proof: vec![proof(&digest)],
            cause: None,
        };
        let results = self.task(id).checks.iter().map(result).collect();
        let candidate = self.task(id).candidate().unwrap().letter.clone();
        let tester = self.task(id).holder().unwrap().to_owned();
        let action = FactoryAction::Report { task: id, candidate, results, note: String::new(), defects: vec![] };
        self.by(&tester, action).unwrap();
    }

    /// The person agrees to open the pull request, and it opens.
    fn open(&mut self, id: u32) {
        self.agree(id);
        let e = self.take(id, |k| matches!(k, EffectKind::OpenPullRequest { .. })).expect("nothing opens");
        let candidate = self.task(id).candidate().unwrap().letter.clone();
        let pull_request = pull_request(8760 + id, &candidate);
        self.end(&e, EffectOutcome::PullRequestOpened { pull_request, note: None });
        assert_eq!(self.is(id), TaskState::Review);
    }

    fn agree(&mut self, id: u32) {
        let asks = |d: &&Decision| d.task == Some(id) && d.kind == DecisionKind::PullRequest;
        let d = self.state.waiting().find(asks).expect("nobody asks about its pull request").clone();
        let action = FactoryAction::Decide { decision: d.id, revision: d.revision, option: "open".into(), note: None };
        self.you(action).unwrap();
    }

    fn seen(&mut self, id: u32, state: PullRequestState, approvals: u32) {
        let update = ReviewUpdate {
            state,
            approvals,
            rejections: 0,
            checks: None,
            threads: 0,
            comments: vec![],
            merge_commit: (state == PullRequestState::Merged).then(|| format!("merged{}", self.count)),
            note: None,
            conflict: None,
            required: Some(1),
            build: None,
            build_url: None,
        };
        self.host(|c| review_seen(c, id, update));
    }

    fn lands(&mut self, id: u32) {
        self.try_out(id, true);
        self.open(id);
        self.seen(id, PullRequestState::Merged, 1);
        assert_eq!(self.is(id), TaskState::Done);
    }

    fn aside(&mut self, id: u32) {
        self.you(FactoryAction::SetAside { task: id, reason: String::new() }).unwrap();
    }

    fn back(&mut self, id: u32) {
        self.you(FactoryAction::TakeBack { task: id }).unwrap();
    }

    fn opens(&self) -> usize {
        self.effects.iter().filter(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).count()
    }

    fn order(&self) -> Option<&Decision> {
        self.state.waiting().find(|d| d.id == order_id(1))
    }
}

fn pull_request(id: u32, candidate: &str) -> PullRequest {
    PullRequest {
        provider: "azureDevOps".into(),
        id,
        url: None,
        title: "Points".into(),
        source: "feature/points".into(),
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

#[test]
fn a_brief_with_several_changes_makes_one_task_for_each_in_the_order_they_land() {
    let mut b = Board::new();
    // The rows come in another order than the steps.
    let mut brief = brief(&["orders", "notify", "shared-contracts"], LandingWay::InOrder, contracts_first());
    brief.rows.push(BriefRow { verdict: Verdict::Affected, ..row("customer-data") });
    let parts = b.divide(brief).unwrap();
    assert_eq!(parts, [2, 3, 4]);
    let made: Vec<_> = parts.iter().map(|p| b.task(*p)).collect();
    assert_eq!(made.iter().map(|t| t.card.repository.as_deref().unwrap()).collect::<Vec<_>>(), NAMES);
    assert_eq!(made.iter().map(|t| t.card.after.clone()).collect::<Vec<_>>(), [vec![], vec![2], vec![2]]);
    assert!(made.iter().all(|t| t.card.part_of == Some(1)));
    assert_eq!(made[0].goal, "shared-contracts shows the points of a guest", "a row without a goal gives its text");
    let wanted = b.effects.iter().filter(|e| e.kind == EffectKind::MakeSubTask).map(|e| e.task.unwrap());
    assert_eq!(wanted.collect::<Vec<_>>(), parts);
    let parent = b.task(1);
    assert_eq!((parent.card.state, parent.parts.as_slice()), (TaskState::Planned, parts.as_slice()));
    assert_eq!(parent.card.line, "3 sub-tasks, shared-contracts first");
    assert_eq!(parent.card.parts, Some(Parts { total: 3, done: 0, building: 0 }));

    // The same answer once more makes none.
    let again = b.change(&Actor::Person, |c| split(c, 1)).unwrap();
    assert_eq!((again, b.state.tasks.len()), (parts, 4));
}

#[test]
fn a_part_waits_for_the_key_of_the_one_before_it() {
    let (b, parts) = Board::divided(&NAMES, LandingWay::InOrder, contracts_first());
    assert_eq!(b.is(parts[0]), TaskState::Building);
    assert_eq!((b.is(parts[1]), b.says(parts[1])), (TaskState::Planned, "Waits for ORD-831."));
    assert_eq!(b.is(1), TaskState::Building);
    assert_eq!(b.task(1).card.line, "shared-contracts is being built.");

    let (b, parts) = Board::divided(&NAMES, LandingWay::OnTheirOwn, contracts_first());
    assert!(parts.iter().all(|p| b.task(*p).card.after.is_empty() && b.is(*p) == TaskState::Building));
}

#[test]
fn an_order_that_goes_round_in_a_circle_is_refused_and_makes_nothing() {
    let circle = || vec![step("orders", &["notify"]), step("notify", &["orders"]), step("shared-contracts", &[])];
    for way in [LandingWay::InOrder, LandingWay::Together] {
        let mut b = Board::new();
        let error = b.divide(brief(&NAMES, way, circle())).unwrap_err();
        assert_eq!(error.message, "orders and notify would wait for each other. Choose another way to land them.");
        assert_eq!((b.state.tasks.len(), b.effects.len()), (1, 0));
    }
    let mut b = Board::new();
    assert!(b.divide(brief(&NAMES, LandingWay::OnTheirOwn, circle())).is_ok(), "nobody waits for anybody");
    // Neither is a repository nobody knows, nor a single one.
    let mut b = Board::new();
    assert!(b.divide(brief(&["orders", "loyalty"], LandingWay::OnTheirOwn, vec![])).is_err());
    assert!(b.divide(brief(&["orders"], LandingWay::OnTheirOwn, vec![])).is_err());
    assert_eq!(b.state.tasks.len(), 1);
}

#[test]
fn the_parent_is_where_its_parts_are_for_every_mix_of_them() {
    use TaskState::*;
    let states = [Planned, Building, Testing, Review, NeedsYou, Done];
    for first in states {
        for second in states {
            for aside in [false, true] {
                let mut b = Board::new();
                let parts = b.divide(brief(&NAMES[..2], LandingWay::OnTheirOwn, vec![])).unwrap();
                for (id, state) in parts.iter().zip([first, second]) {
                    b.state.tasks.get_mut(id).unwrap().card.state = state;
                }
                if aside {
                    let hold = Some((HoldReason::SetAside, "Later".into()));
                    work::set_hold(b.state.tasks.get_mut(&parts[1]).unwrap(), 1.0, hold);
                }
                let mut c = Change::new(&mut b.state, &Actor::Host, 1e12);
                settle(&mut c);
                let all = if aside { vec![first] } else { vec![first, second] };
                let wanted = if all.iter().all(|s| *s == Done) {
                    Done
                } else if all.iter().all(|s| *s == Planned) {
                    Planned
                } else {
                    Building
                };
                let parent = b.task(1);
                assert_eq!(parent.card.state, wanted, "{first:?} {second:?} {aside}");
                assert_eq!(parent.done_ms.is_some(), wanted == Done);
                let done = all.iter().filter(|s| **s == Done).count() as u32;
                let building = all.iter().filter(|s| !matches!(s, Planned | Done)).count() as u32;
                assert_eq!(parent.card.parts, Some(Parts { total: all.len() as u32, done, building }));
            }
        }
    }
}

#[test]
fn without_any_part_left_the_parent_waits_for_the_person() {
    let (mut b, parts) = Board::divided(&NAMES[..2], LandingWay::OnTheirOwn, vec![]);
    b.aside(parts[0]);
    assert_eq!((b.is(1), b.task(1).card.parts.as_ref().unwrap().total), (TaskState::Building, 1));
    b.aside(parts[1]);
    assert_eq!((b.is(1), b.says(1)), (TaskState::Planned, NONE_LEFT));
    b.back(parts[0]);
    assert_eq!((b.is(1), b.says(1)), (TaskState::Building, ""));
}

#[test]
fn a_parent_takes_its_open_parts_aside_and_brings_them_back() {
    let (mut b, parts) = Board::divided(&NAMES, LandingWay::OnTheirOwn, vec![]);
    b.aside(parts[2]);
    b.aside(1);
    assert!(parts.iter().chain(&[1]).all(|id| b.task(*id).is_aside()));
    assert_eq!(b.says(parts[0]), "With ORD-820.");
    b.back(1);
    let aside: Vec<bool> = parts.iter().map(|p| b.task(*p).is_aside()).collect();
    assert_eq!(aside, [false, false, true], "one that was aside before stays there");
    // A part alone brings its parent with it.
    b.aside(1);
    b.back(parts[1]);
    assert!(!b.task(1).is_aside() && b.task(parts[0]).is_aside());
    assert_eq!(b.task(1).card.parts.as_ref().unwrap().total, 1);
}

#[test]
fn nobody_works_on_the_parent_itself() {
    let (mut b, _) = Board::divided(&NAMES, LandingWay::InOrder, contracts_first());
    let refused = "ORD-820 is worked on in its sub-tasks.";
    let revision = b.task(1).card.revision;
    let checks = TaskChange { checks: Some(vec!["It works".into()]), ..Default::default() };
    for action in [
        FactoryAction::Assign { task: 1, member: "Builder-3".into() },
        FactoryAction::Restart { task: 1 },
        FactoryAction::RunChecks { task: 1, checks: vec![] },
        FactoryAction::RecreateWorkspace { task: 1 },
        FactoryAction::AddCriterion { task: 1, text: "It works".into(), message: None },
        FactoryAction::EditTask { task: 1, revision, change: checks },
    ] {
        // Whether or not the policy let it through.
        let name = format!("{action:?}");
        let error = b.change(&Actor::Person, |c| apply(c, action)).unwrap_err();
        assert_eq!(error.message, refused, "{name}");
    }
    let builder = member(&b.state, "Builder-3");
    assert_eq!(b.change(&builder, |c| apply(c, FactoryAction::Take { task: 1 })).unwrap_err().message, refused);
    assert_eq!(b.change(&builder, |c| work::stuck(c, 1, "No idea")).unwrap_err().message, refused);
    // Its place among the planned says nothing, and is no mistake.
    let mut b = Board::new();
    let parts = b.divide(brief(&NAMES, LandingWay::OnTheirOwn, vec![])).unwrap();
    b.you(FactoryAction::OrderPlanned { tasks: vec![1, parts[2], parts[0], parts[1]] }).unwrap();
    assert_eq!(work::planned(&b.state), [parts[2], parts[0], parts[1]]);
}

#[test]
fn a_refused_sub_task_does_not_stop_its_part() {
    let mut b = Board::new();
    let parts = b.divide(brief(&NAMES[..2], LandingWay::InOrder, contracts_first())).unwrap();
    b.checks(&parts);
    assert_eq!((b.is(parts[0]), b.says(parts[0])), (TaskState::Planned, "Its sub-task is being made in Jira."));
    b.sub_task(parts[0], EffectOutcome::SubTaskRefused { reason: "ORD has no sub-tasks.".into() });
    assert_eq!(b.is(parts[0]), TaskState::Building);
    assert_eq!(b.task(parts[0]).card.line, "No sub-task in Jira: ORD has no sub-tasks.");
    assert_eq!(b.says(parts[1]), "Waits for #2.", "without a key it goes by its number");
    assert_eq!(b.is(1), TaskState::Building);

    b.you(FactoryAction::MakeSubTaskAgain { task: parts[0] }).unwrap();
    let asks = |e: &&Effect| e.task == Some(parts[0]) && e.kind == EffectKind::MakeSubTask;
    assert_eq!(b.effects.iter().filter(asks).count(), 1);
    b.all_sub_tasks(&parts[..1]);
    let part = b.task(parts[0]);
    assert_eq!((part.card.ticket.as_deref(), part.card.line.as_str()), (Some("ORD-831"), ""));
    assert_eq!(b.says(parts[1]), "Waits for ORD-831.");
}

/// Jira's ticket ORD-831 under `above`, as the board reads it.
fn read(b: &mut Board, above: &str) {
    let ticket = mirror::MirroredTicket {
        title: "Points in shared-contracts".into(),
        url: "https://jira.example.org/browse/ORD-831".into(),
        state: TaskState::Planned,
        mirror: Mirror {
            kind: MirrorKind::Assigned,
            key: "ORD-831".into(),
            status: "To Do".into(),
            category: None,
            issue_type: None,
            assignee: None,
            updated: None,
            pull_requests: vec![],
            comments: None,
            gone: false,
            parent: Some(above.into()),
        },
        last_comment: None,
    };
    let tickets = vec![ticket];
    b.host(|c| mirror::sync(c, tickets.clone()));
    assert!(mirror::unchanged(&b.state, &tickets), "it would be read as new every time");
}

fn cards_of_jira(b: &Board) -> usize {
    b.state.tasks.values().filter(|t| t.is_mirror() && !t.is_aside()).count()
}

#[test]
fn a_sub_task_that_is_read_before_its_part_has_it_gets_no_second_card() {
    let mut b = Board::new();
    let parts = b.divide(brief(&NAMES[..2], LandingWay::InOrder, contracts_first())).unwrap();
    read(&mut b, "ORD-820");
    assert_eq!(cards_of_jira(&b), 0, "Jira was faster than its answer");
    b.all_sub_tasks(&parts);
    read(&mut b, "ORD-820");
    assert_eq!(cards_of_jira(&b), 0);

    // One of another ticket comes at once.
    let mut b = Board::new();
    b.divide(brief(&NAMES[..2], LandingWay::InOrder, contracts_first())).unwrap();
    read(&mut b, "ORD-700");
    assert_eq!(cards_of_jira(&b), 1);
}

#[test]
fn a_part_takes_the_place_of_the_card_its_sub_task_had() {
    let mut b = Board::new();
    let parts = b.divide(brief(&NAMES[..2], LandingWay::InOrder, contracts_first())).unwrap();
    // The answer was lost, and it could not be found either.
    for id in &parts {
        b.sub_task(*id, EffectOutcome::SubTaskRefused { reason: "Jira does not answer".into() });
    }
    read(&mut b, "ORD-820");
    assert_eq!(cards_of_jira(&b), 1);
    b.you(FactoryAction::MakeSubTaskAgain { task: parts[0] }).unwrap();
    b.all_sub_tasks(&parts[..1]);
    assert_eq!(cards_of_jira(&b), 0);
    let double = b.state.tasks.values().find(|t| t.is_mirror()).unwrap().card.id;
    assert_eq!(b.says(double), "The team works on it as #2.");
    read(&mut b, "ORD-820");
    assert_eq!(cards_of_jira(&b), 0);
}

#[test]
fn one_has_landed_and_the_next_one_is_stuck() {
    let (mut b, parts) = Board::divided(&NAMES[..2], LandingWay::InOrder, contracts_first());
    b.lands(parts[0]);
    assert_eq!(b.task(1).card.line, "shared-contracts has landed. orders is being built.");
    b.host(|c| work::stuck(c, parts[1], "The new package can't be read"));
    assert_eq!(b.task(1).card.line, "shared-contracts has landed. orders is stuck.");
    assert_eq!((b.is(parts[0]), b.is(1)), (TaskState::Done, TaskState::Building), "nothing is taken back");
}

#[test]
fn together_no_pull_request_opens_before_all_have_passed() {
    let (mut b, parts) = Board::divided(&NAMES, LandingWay::Together, contracts_first());
    assert!(parts.iter().all(|p| b.is(*p) == TaskState::Building), "they are built side by side");
    b.try_out(parts[1], true);
    assert_eq!(b.is(parts[1]), TaskState::Testing);
    assert_eq!(b.says(parts[1]), "Built and tested. Waits for shared-contracts and notify.");
    b.try_out(parts[0], true);
    b.try_out(parts[2], false);
    assert_eq!((b.state.waiting().count(), b.opens()), (0, 0), "one came back, so the others still wait");
    b.try_out(parts[2], true);
    assert!(parts.iter().all(|p| b.is(*p) == TaskState::NeedsYou));
    for p in &parts {
        b.open(*p);
    }

    // Then one question tells the order. Nothing lands at once.
    b.seen(parts[0], PullRequestState::Open, 1);
    b.seen(parts[1], PullRequestState::Open, 1);
    assert!(b.order().is_none(), "one is not approved yet");
    b.seen(parts[2], PullRequestState::Open, 1);
    let d = b.order().unwrap();
    assert_eq!(d.task, Some(1));
    assert_eq!(
        d.impact,
        ["1. shared-contracts: pull request 8762", "2. orders: pull request 8763", "3. notify: pull request 8764"]
    );
    // An approval taken back takes the question back; given again it is asked again.
    b.seen(parts[1], PullRequestState::Open, 0);
    assert!(b.order().is_none());
    b.seen(parts[1], PullRequestState::Open, 1);
    assert!(b.order().is_some());

    b.seen(parts[0], PullRequestState::Merged, 1);
    assert!(b.order().is_some(), "the others still have their order");
    assert_eq!(b.is(1), TaskState::Building);
    b.seen(parts[1], PullRequestState::Merged, 1);
    b.seen(parts[2], PullRequestState::Merged, 1);
    assert_eq!((b.is(1), b.order().is_some()), (TaskState::Done, false));
    let asked = b.state.decisions.iter().filter(|d| d.id == order_id(1)).count();
    assert_eq!(asked, 1);
}

#[test]
fn together_a_part_set_aside_holds_up_nobody() {
    let (mut b, parts) = Board::divided(&NAMES[..2], LandingWay::Together, contracts_first());
    b.try_out(parts[0], true);
    assert_eq!((b.is(parts[0]), b.opens()), (TaskState::Testing, 0));
    b.aside(parts[1]);
    assert_eq!(b.is(parts[0]), TaskState::NeedsYou, "it is asked whether to open the pull request");
}

#[test]
fn together_an_agreed_pull_request_waits_when_another_part_went_back() {
    let (mut b, parts) = Board::divided(&NAMES[..2], LandingWay::Together, contracts_first());
    b.try_out(parts[0], true);
    b.try_out(parts[1], true);
    b.host(|c| work::next_round(c, parts[1], vec!["Round up".into()], "Round up").map(drop));
    b.agree(parts[0]);
    assert_eq!((b.is(parts[0]), b.opens()), (TaskState::Testing, 0));
    b.try_out(parts[1], true);
    assert_eq!(b.opens(), 1, "agreed once, it is not asked again");
}

#[test]
fn together_what_is_merged_here_comes_in_its_turn() {
    let steps = vec![step("orders", &[]), step(HOME, &["orders"])];
    let (mut b, parts) = Board::divided(&["orders", HOME], LandingWay::Together, steps);
    let merges = |b: &Board| b.effects.iter().filter(|e| matches!(e.kind, EffectKind::Integrate { .. })).count();
    b.try_out(parts[1], true);
    b.try_out(parts[0], true);
    b.open(parts[0]);
    b.seen(parts[0], PullRequestState::Open, 1);
    assert_eq!((merges(&b), b.says(parts[1])), (0, "Built and tested. Waits for orders."));
    assert!(b.order().is_none(), "there is only one to merge");
    b.seen(parts[0], PullRequestState::Merged, 1);
    let e = b.take(parts[1], |k| matches!(k, EffectKind::Integrate { .. })).unwrap();
    let landing = landing("here", b.now);
    b.end(&e, EffectOutcome::Integrated { landing });
    assert_eq!(b.is(1), TaskState::Done);
}

#[test]
fn what_was_written_before_is_kept_for_the_part_of_its_repository() {
    let mut b = Board::new();
    let folder = ide_core::IpcPath("/w/ORD-820".into());
    let parent = b.state.tasks.get_mut(&1).unwrap();
    parent.card.repository = Some("orders".into());
    (parent.workspace.path, parent.workspace.branch) = (Some(folder.clone()), Some("feature/ORD-820".into()));
    let mut c = Change::new(&mut b.state, &Actor::Person, 1e12);
    c.state.tasks.get_mut(&1).unwrap().brief = Some(brief(&NAMES, LandingWay::OnTheirOwn, vec![]));
    split(&mut c, 1).unwrap();
    let parent = b.task(1);
    assert_eq!((&parent.workspace.path, &parent.card.repository), (&None, &None));
    assert_eq!(parent.left.len(), 1);
    assert_eq!((parent.left[0].repository.as_str(), &parent.left[0].workspace), ("orders", &Some(folder)));
}

#[test]
fn a_parent_proves_the_goal_by_its_parts() {
    let (b, parts) = Board::divided(&NAMES, LandingWay::InOrder, contracts_first());
    assert_eq!(spread(&b.state, &[1, parts[0]]), parts);
    assert_eq!(spread(&b.state, &[9]), [9]);
}

/// A step of a game, drawn from the numbers `next` gives. What is refused is refused whole.
fn happens(b: &mut Board, next: &mut impl FnMut(usize) -> usize) {
    let ids: Vec<u32> = b.state.tasks.keys().copied().collect();
    let id = ids[next(ids.len())];
    let part = b.task(id).card.part_of.is_some();
    b.start();
    match next(9) {
        0 => drop(b.you(FactoryAction::SetAside { task: id, reason: String::new() })),
        1 | 2 => drop(b.you(FactoryAction::TakeBack { task: id })),
        3 if part && b.is(id) == TaskState::Review => {
            let state = if next(2) == 0 { PullRequestState::Merged } else { PullRequestState::Open };
            b.seen(id, state, 1);
        }
        4 if part && b.is(id) == TaskState::Done => {
            let _ = b.change(&Actor::Person, |c| work::next_round(c, id, vec!["More".into()], "More"));
        }
        5 => drop(b.change(&Actor::Host, |c| work::stuck(c, id, "It does not go on"))),
        6 if b.effects.iter().any(|e| e.task == Some(id) && e.kind == EffectKind::MakeSubTask) => {
            b.sub_task(id, EffectOutcome::SubTaskRefused { reason: "No".into() });
        }
        _ if !part || b.task(id).is_aside() || work::is_held(b.task(id)) => {}
        _ => match b.is(id) {
            TaskState::Building if b.task(id).holder().is_some() && !b.task(id).checks.is_empty() => {
                // Its Builder may have another task first.
                let holder = b.task(id).holder().unwrap().to_owned();
                if b.state.member(&holder).unwrap().task == Some(id) {
                    let passes = next(4) > 0;
                    b.try_out(id, passes);
                }
            }
            TaskState::NeedsYou => {
                if b.state.waiting().any(|d| d.task == Some(id) && d.kind == DecisionKind::PullRequest) {
                    b.agree(id);
                }
            }
            TaskState::Testing => {
                if let Some(e) = b.take(id, |k| matches!(k, EffectKind::OpenPullRequest { .. })) {
                    let candidate = b.task(id).candidate().unwrap().letter.clone();
                    b.count += 1;
                    let pull_request = pull_request(b.count, &candidate);
                    b.end(&e, EffectOutcome::PullRequestOpened { pull_request, note: None });
                }
            }
            _ => {}
        },
    }
}

/// The rules of [`Board::rules`] and [`check`] hold after every step, and settling twice changes nothing.
#[test]
fn random_games_with_a_parent_keep_the_rules() {
    for seed in 1..=60u64 {
        let way = [LandingWay::InOrder, LandingWay::OnTheirOwn, LandingWay::Together][seed as usize % 3];
        let mut b = Board::new();
        let parts = b.divide(brief(&NAMES, way, contracts_first())).unwrap();
        b.checks(&parts);
        let mut x = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
        let mut next = |n: usize| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x % n as u64) as usize
        };
        for _ in 0..80 {
            let before = b.opens();
            happens(&mut b, &mut next);
            if way == LandingWay::Together && b.opens() > before {
                assert!(counted(&b.state, b.task(1)).all(has_passed), "seed {seed}: one opens too early");
            }
        }
    }
}

#[test]
fn a_quick_task_that_is_divided_is_quick_no_more() {
    let mut b = Board::new();
    let parent = b.state.tasks.get_mut(&1).unwrap();
    (parent.work_steps, parent.quick) = (WorkSteps::QUICK, Some(Default::default()));
    (parent.checks_locked, parent.started_ms) = (true, Some(2.0));
    parent.card.state = TaskState::Building;
    parent.card.repository = Some(NAMES[0].into());
    parent.workspace.state = WorkspaceState::Ready;
    parent.workspace.path = Some(ide_core::IpcPath("/w/points".into()));
    parent.workspace.branch = Some("factory/1".into());
    let parts = b.divide(brief(&NAMES[..2], LandingWay::OnTheirOwn, vec![])).unwrap();
    for id in parts.iter().chain(&[1]) {
        assert_eq!((b.task(*id).work_steps, b.task(*id).quick.is_some()), (WorkSteps::default(), false));
    }
    // What was written goes on in the part of its repository, and the Lead can still write its checks.
    assert!(b.task(parts[0]).workspace.path.is_some());
    assert!(parts.iter().all(|id| b.task(*id).checks.is_empty() && !b.task(*id).checks_locked));
    let asks = b.state.messages.iter().filter(|m| m.text.contains("Write the checks of"));
    assert_eq!(asks.count(), 1);
    b.checks(&parts);
}
