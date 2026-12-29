use super::*;
use crate::change::KeptProof;
use crate::engine::tests::{check, facts, landing, member, new_task, project, proof};
use crate::engine::{apply, outcome, settle};
use crate::policy;
use crate::setup::default_team;
use crate::state::{Actor, Effect, EffectOutcome};
use std::collections::HashMap;
use std::sync::Arc;

const SERVICE: &str = "src/Orders/OrderService.cs";
const FLOW: &str = "e2e/order.spec.ts";
const SETTINGS: &str = "src/Orders/appsettings.Development.json";
const MAPPER: &str = "src/Orders/OrderMapper.cs";
const SHOP: &str = "src/Orders/Shop.cs";
const PICTURE: &str = "test-results/refused-order.png";
const API: &str = "tests/Orders/OrderApiShould.cs";

fn file(path: &str) -> SheetFile {
    SheetFile { path: path.into(), from: None, state: CommitFileState::Modified, added: 3, removed: 1 }
}

fn out(path: &str, reason: LeftReason, why: &str) -> LeftFile {
    LeftFile {
        file: file(path),
        reason,
        why: why.into(),
        by: None,
        secrets: vec![],
        decision: None,
        can_discard: !matches!(reason, LeftReason::Yours | LeftReason::Secret),
        moved_to: None,
    }
}

fn secret(path: &str, print: &str) -> LeftFile {
    let found =
        SecretFound { line: 8, masked: "abcd••••".into(), kind: SecretKind::LooksRandom, print: print.into() };
    LeftFile { secrets: vec![found], ..out(path, LeftReason::Secret, "Holds a key") }
}

fn settings() -> LeftFile {
    out(SETTINGS, LeftReason::EitherWay, "It stops the clock at 22:00")
}

fn mapper() -> LeftFile {
    out(MAPPER, LeftReason::OnlySpaces, "Only reformatted")
}

fn commit(id: &str, subject: &str, files: &[&str]) -> SheetCommit {
    SheetCommit {
        commit: id.into(),
        subject: subject.into(),
        body: None,
        files: files.iter().map(|f| file(f)).collect(),
        pushed: false,
    }
}

/// Two commits with a file each, and what was left out.
fn sorted_as(state: CommitState, left: Vec<LeftFile>) -> CommitSheet {
    CommitSheet {
        state,
        candidate: None,
        commits: vec![
            commit("c1", "Refuse orders once the shop has closed", &[SERVICE]),
            commit("c2", "Try closing time in the order flow", &[FLOW]),
        ],
        left,
        sorting: vec![],
        adding: vec![],
        decision: None,
        note: None,
        undo: None,
        pushed: false,
        at_ms: 0.0,
    }
}

struct World {
    state: State,
    now: f64,
    effects: Vec<Effect>,
    proof: HashMap<String, KeptProof>,
    count: u32,
}

impl World {
    /// A task that is being built.
    fn new() -> (Self, u32) {
        let mut w = Self { state: project(1, 1), now: 1e12, effects: vec![], proof: HashMap::new(), count: 0 };
        let lead = member(&w.state, "Lead");
        let task = new_task("Refuse orders after closing");
        let id = w.act(&lead, FactoryAction::AddTask { task }).unwrap().unwrap().parse().unwrap();
        assert_eq!(w.task(id).card.state, TaskState::Building);
        (w, id)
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
        let mut again = self.state.clone();
        let mut c = Change::new(&mut again, &Actor::Host, self.now);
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

    fn you(&mut self, action: FactoryAction) -> IdeResult<Option<String>> {
        self.act(&Actor::Person, action)
    }

    fn include(&mut self, task: u32, path: &str) -> IdeResult<String> {
        self.you(FactoryAction::CommitInclude { task, paths: vec![path.into()] }).map(Option::unwrap)
    }

    fn leave_out(&mut self, task: u32, path: &str) -> IdeResult<String> {
        self.you(FactoryAction::CommitLeaveOut { task, paths: vec![path.into()] }).map(Option::unwrap)
    }

    fn discard(&mut self, task: u32, path: &str) -> IdeResult<String> {
        self.you(FactoryAction::CommitDiscard { task, paths: vec![path.into()] }).map(Option::unwrap)
    }

    fn move_out(&mut self, task: u32, path: &str) -> IdeResult<u32> {
        let made = self.you(FactoryAction::CommitMoveToTask { task, paths: vec![path.into()] })?;
        Ok(made.unwrap().parse().unwrap())
    }

    fn reword(&mut self, task: u32, commit: &str, message: &str) -> IdeResult<String> {
        self.you(FactoryAction::CommitMessage { task, commit: commit.into(), message: message.into() })
            .map(Option::unwrap)
    }

    fn undo(&mut self, task: u32, undo: &str) -> IdeResult<()> {
        self.you(FactoryAction::CommitUndo { task, undo: undo.into() }).map(drop)
    }

    fn answer(&mut self, option: &str, note: Option<&str>) -> IdeResult<()> {
        let d = self.state.waiting().next().expect("nothing waits").clone();
        let note = note.map(Into::into);
        self.you(FactoryAction::Decide { decision: d.id, revision: d.revision, option: option.into(), note }).map(drop)
    }

    fn task(&self, id: u32) -> &TaskRecord {
        &self.state.tasks[&id]
    }

    fn sheet(&self, id: u32) -> &CommitSheet {
        self.task(id).sheet.as_ref().unwrap()
    }

    fn left(&self, id: u32, path: &str) -> &LeftFile {
        super::left(self.sheet(id), path).unwrap()
    }

    fn stands(&self, id: u32) -> (TaskState, &str) {
        (self.task(id).card.state, self.task(id).card.line.as_str())
    }

    /// What the Committer said in the task's conversation.
    fn told(&self, id: u32) -> Vec<&str> {
        let own = |m: &&Message| m.task == Some(id) && m.author == NAME;
        self.state.messages.iter().filter(own).map(|m| m.text.as_str()).collect()
    }

    fn sorts(&mut self, id: u32, sheet: CommitSheet) {
        let builder = member(&self.state, "Builder-1");
        let all = sheet.commits.iter().flat_map(|c| &c.files).chain(sheet.left.iter().map(|f| &f.file));
        let files: Vec<SheetFile> = all.cloned().collect();
        self.change(&builder, None, |c| sorting(c, id, files)).unwrap();
        self.change(&builder, None, |c| sorted(c, id, sheet)).unwrap();
    }

    /// Sorts what the Builder has and hands it over.
    fn hand_over(&mut self, id: u32, sheet: CommitSheet) {
        self.sorts(id, sheet);
        self.deliver(id).unwrap();
        self.effects.retain(|e| matches!(e.kind, EffectKind::Recommit { .. }));
    }

    fn deliver(&mut self, id: u32) -> IdeResult<()> {
        let builder = member(&self.state, self.task(id).holder().unwrap());
        self.count += 1;
        let mut facts = facts(&format!("commit{}", self.count), &[SERVICE, FLOW]);
        facts.tree = format!("tree{}", self.count);
        let action = FactoryAction::Handover { task: id, note: String::new(), tests: vec![], person: None };
        self.change(&builder, Some(facts), |c| apply(c, action))
    }

    fn report(&mut self, id: u32, state: CheckState) {
        let tester = member(&self.state, self.task(id).holder().expect("nobody tests it"));
        self.count += 1;
        self.now += 1000.0;
        let digest = format!("d{}", self.count);
        self.proof.insert(digest.clone(), KeptProof { mime: "text/plain".into(), bytes: 1.0, at_ms: self.now });
        let one = |k: &TaskCheck| CheckResult {
            check: k.id.clone(),
            state,
            note: (state == CheckState::Failed).then(|| "It broke".into()),
            expected: Some("It holds".into()),
            proof: vec![proof(&digest)],
            cause: None,
        };
        let results = self.task(id).checks.iter().map(one).collect();
        let candidate = self.letter(id);
        self.act(&tester, FactoryAction::Report { task: id, candidate, results, note: String::new(), defects: vec![] })
            .unwrap();
    }

    fn letter(&self, id: u32) -> String {
        self.task(id).candidate().unwrap().letter.clone()
    }

    fn waits_in_git(&self) -> usize {
        self.effects.iter().filter(|e| matches!(e.kind, EffectKind::Recommit { .. })).count()
    }

    /// The host begins with the next move.
    fn begin(&mut self) -> Effect {
        let effect = self.effects.iter_mut().find(|e| matches!(e.kind, EffectKind::Recommit { .. })).unwrap();
        effect.started_ms = Some(self.now);
        effect.clone()
    }

    /// The host carries the next move out, with this sheet as its result.
    fn carries_out(&mut self, id: u32, same_tree: bool, f: impl FnOnce(&mut CommitSheet)) {
        let effect = self.begin();
        let mut sheet = self.sheet(id).clone();
        f(&mut sheet);
        self.count += 1;
        let mut facts = facts(&format!("again{}", self.count), &[SERVICE, FLOW]);
        facts.tree = format!("tree{}", self.count);
        self.change(&Actor::Host, None, |c| committed(c, id, Recommitted { sheet, facts: Some(facts), same_tree }))
            .unwrap();
        self.effects.retain(|e| e.id != effect.id);
        self.change(&Actor::Host, None, |c| outcome(c, &effect, EffectOutcome::Done, false)).unwrap();
    }

    fn adds(&mut self, id: u32, path: &str) {
        self.carries_out(id, false, |s| {
            s.left.retain(|f| f.file.path != path);
            s.commits.push(commit("c3", "Add what was left out", &[path]));
        });
    }

    /// Pushed, with its pull request open.
    fn pushed(&mut self, id: u32) {
        self.state.delegation.landing = LandingMode::PullRequest { target: None };
        let candidate = self.letter(id);
        let commit = self.task(id).candidate().unwrap().commit.clone();
        let effect = |k: &EffectKind| matches!(k, EffectKind::Integrate { .. });
        self.effects.retain(|e| !effect(&e.kind));
        let request = PullRequest {
            provider: "azureDevOps".into(),
            id: 8768,
            url: None,
            title: "Refuse orders after closing".into(),
            source: "fix/late".into(),
            target: "main".into(),
            state: PullRequestState::Open,
            approvals: 0,
            rejections: 0,
            checks: None,
            threads: 0,
            candidate,
            pushed: commit,
            merge_commit: None,
            opened_ms: 0.0,
            checked_ms: None,
            required: None,
            build: None,
            build_url: None,
            repository: None,
        };
        let now = self.now;
        let task = self.state.tasks.get_mut(&id).unwrap();
        task.card.pull_request = Some(request);
        work::enter(task, TaskState::Review, now);
        self.change(&Actor::Host, None, |_| Ok(())).unwrap();
    }
}

fn error<T: std::fmt::Debug>(result: IdeResult<T>) -> String {
    result.unwrap_err().message
}

#[test]
fn a_hand_over_is_sorted_and_the_checks_run() {
    let (mut w, id) = World::new();
    let builder = member(&w.state, "Builder-1");
    w.change(&builder, None, |c| sorting(c, id, vec![file(SERVICE), file(FLOW), file(MAPPER)])).unwrap();
    assert_eq!(w.stands(id), (TaskState::Building, "Sorting 3 changed files"));
    assert_eq!((w.sheet(id).state, w.sheet(id).sorting.len()), (CommitState::Sorting, 3));
    assert_eq!(w.task(id).card.people, [NAME]);
    assert!(error(w.include(id, MAPPER)).contains("still sorts"));

    w.change(&builder, None, |c| sorted(c, id, sorted_as(CommitState::Ready, vec![]))).unwrap();
    w.deliver(id).unwrap();
    assert_eq!(w.stands(id), (TaskState::Testing, "2 commits. The checks run"));
    assert_eq!((w.sheet(id).state, w.sheet(id).candidate.as_deref()), (CommitState::Ready, Some("A")));
    assert_eq!(w.told(id), ["2 commits, 2 files. Nothing left out"]);
}

#[test]
fn what_was_left_out_is_said_once_and_names_two_files() {
    let (mut w, id) = World::new();
    let left = vec![
        mapper(),
        out(SHOP, LeftReason::Yours, "You changed it yourself"),
        secret(".env.test", "p"),
        out(PICTURE, LeftReason::Made, "A picture of a trial"),
        out("web/dist/app.js", LeftReason::Generated, "Build output, 1.4 MB"),
    ];
    w.hand_over(id, sorted_as(CommitState::Ready, left));
    assert_eq!(
        w.told(id),
        [
            "2 commits, 2 files",
            "Left out 5 files, among them a key in `.env.test` and your edit in `Shop.cs`. None of them is needed here."
        ]
    );
    let one = left_out(&sorted_as(CommitState::Ready, vec![mapper()])).unwrap();
    assert_eq!(one, "Left out 1 file: `OrderMapper.cs`. It is not needed here.");
}

#[test]
fn a_sorting_that_was_cut_off_leaves_nothing_behind() {
    let (mut w, id) = World::new();
    let builder = member(&w.state, "Builder-1");
    w.change(&builder, None, |c| sorting(c, id, vec![file(SERVICE)])).unwrap();
    w.change(&Actor::Host, None, |c| {
        stopped(c, id);
        Ok(())
    })
    .unwrap();
    assert_eq!((w.task(id).sheet.clone(), w.stands(id)), (None, (TaskState::Building, "")));
    assert_eq!(w.task(id).card.people, ["Builder-1"]);
}

#[test]
fn two_hand_overs_of_a_task_count_as_two() {
    let (mut w, id) = World::new();
    let made = || vec![out(PICTURE, LeftReason::Made, "A picture of a trial")];
    let mut seen = Vec::new();
    for _ in 0..2 {
        w.hand_over(id, sorted_as(CommitState::Ready, made()));
        seen.push(w.sheet(id).candidate.clone().unwrap());
        assert_eq!(seen.last(), Some(&w.letter(id)));
        let now = w.now;
        crate::health::note_left(&mut w.state, now);
        w.report(id, CheckState::Failed);
    }
    assert_eq!(seen, ["A", "B"]);
    let of_task = w.state.book.health.left.iter().filter(|l| l.task == id);
    assert_eq!(of_task.map(|l| l.candidate.as_str()).collect::<Vec<_>>(), ["A", "B"]);
}

#[test]
fn a_file_that_could_go_either_way_holds_nothing_up() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Asks, vec![settings(), mapper()]));
    let d = w.state.waiting().next().unwrap().clone();
    assert_eq!(w.sheet(id).decision.as_ref(), Some(&d.id));
    assert_eq!((w.sheet(id).state, d.kind, d.by.as_str()), (CommitState::Asks, DecisionKind::Choice, NAME));
    assert!(d.id.starts_with("commit-") && d.blocks.is_empty());
    assert_eq!(d.question, "Keep the change in appsettings.Development.json for everyone?");
    let options: Vec<_> = d.options.iter().map(|o| (o.id.as_str(), o.label.as_str(), o.recommended)).collect();
    assert_eq!(
        options,
        [("leaveOut", "Leave It Out", true), ("include", "Include It", false), ("move", "Move to Its Own Task", false)]
    );
    assert_eq!(w.told(id), ["2 commits, 2 files", d.question.as_str()], "the question says it all");
    assert_eq!(waiting_out(&w.state, id), ["appsettings.Development.json"]);
    w.state.delegation.landing = LandingMode::PullRequest { target: None };
    assert_eq!(
        reminder(&w.state, id).unwrap(),
        "1 file still waits for you: appsettings.Development.json. It is not in the pull request."
    );
    w.state.delegation.landing = LandingMode::Merge;

    w.report(id, CheckState::Passed);
    assert!(w.effects.iter().any(|e| matches!(e.kind, EffectKind::Integrate { .. })), "it lands without the answer");
}

#[test]
fn a_question_the_sorting_already_put_is_asked_in_its_words() {
    let why = "Keep the fixed clock in the settings for everyone? It stops the clock at 22:00";
    let d = question(1, &out(SETTINGS, LeftReason::EitherWay, why), false);
    assert_eq!(d.question, "Keep the fixed clock in the settings for everyone?");
    assert_eq!(
        d.why.unwrap(),
        "`appsettings.Development.json`: It stops the clock at 22:00. Everyone who works on the project gets it. No check \
         needs it."
    );
}

#[test]
fn tests_are_known_by_their_names_and_folders() {
    for path in [API, FLOW, "src/orders/hours.spec.ts", "orders/test_hours.py", "orders/HoursTests.cs"] {
        assert!(is_test(path), "{path}");
    }
    for path in [SERVICE, "src/orders/latest.ts", "src/orders/special.ts"] {
        assert!(!is_test(path), "{path}");
    }
}

#[test]
fn the_three_answers_about_a_file() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Asks, vec![settings()]));
    let start = (w.state.clone(), w.effects.clone());

    w.answer("leaveOut", None).unwrap();
    assert_eq!(w.left(id, SETTINGS).decision, Some(LeftDecision::LeftOut));
    assert_eq!((w.waits_in_git(), w.letter(id).as_str(), w.sheet(id).state), (0, "A", CommitState::Ready));
    assert!(w.state.waiting().next().is_none() && reminder(&w.state, id).is_none());
    let undo = w.sheet(id).undo.clone().unwrap();
    w.undo(id, &undo).unwrap();
    assert_eq!((w.left(id, SETTINGS).decision, w.sheet(id).state), (None, CommitState::Asks));
    assert_eq!(w.state.waiting().count(), 1, "it is asked again");

    (w.state, w.effects) = start.clone();
    w.answer("include", None).unwrap();
    assert_eq!(w.stands(id), (TaskState::Building, "Adding appsettings.Development.json"));
    assert_eq!((w.sheet(id).adding.as_slice(), w.waits_in_git()), ([SETTINGS.to_owned()].as_slice(), 1));
    assert_eq!(w.task(id).card.people, [NAME]);
    w.adds(id, SETTINGS);
    assert_eq!(w.stands(id), (TaskState::Testing, "3 commits. The checks run"));
    assert_eq!((w.letter(id).as_str(), w.sheet(id).candidate.as_deref()), ("B", Some("B")));
    assert!(w.task(id).checks.iter().all(|k| k.state == CheckState::NotRun));
    assert!(w.sheet(id).adding.is_empty());

    (w.state, w.effects) = start;
    w.answer("move", None).unwrap();
    let new = w.left(id, SETTINGS).moved_to.unwrap();
    assert_eq!(w.task(new).card.title, "Change appsettings.Development.json");
    assert_eq!((w.task(id).card.state, w.letter(id).as_str()), (TaskState::Testing, "A"), "the work goes on");
}

#[test]
fn an_answer_in_own_words_leaves_the_file_out_and_reaches_the_lead() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Asks, vec![settings()]));
    w.answer("own", Some("Only for the tablet, please")).unwrap();
    assert_eq!(w.left(id, SETTINGS).decision, Some(LeftDecision::LeftOut));
    let said = w.state.messages.iter().rfind(|m| m.text == "Only for the tablet, please").unwrap();
    assert_eq!(said.deliveries[0].member.as_deref(), Some("Lead"));
}

#[test]
fn a_secret_the_task_needs_holds_it_back_until_the_person_answers() {
    let (mut w, id) = World::new();
    let left = || vec![out(PICTURE, LeftReason::Made, "A picture of a trial"), secret(API, "p1")];
    w.sorts(id, sorted_as(CommitState::HeldBack, left()));
    let d = w.state.waiting().next().unwrap().clone();
    assert_eq!((d.question.as_str(), d.blocks.as_slice()), ("Move this key out of the code?", [id].as_slice()));
    assert_eq!(
        d.why.as_deref().unwrap(),
        "`OrderApiShould.cs` holds a key on line 9. It is in no commit. The test can read it from `.env.local`, which Git \
         ignores."
    );
    let hold = w.task(id).card.hold.as_ref().unwrap();
    assert_eq!((w.task(id).card.state, hold.reason), (TaskState::Building, HoldReason::Decision));
    assert_eq!(w.task(id).card.people, [NAME]);
    assert!(error(w.deliver(id)).contains("waits for the person"));
    assert!(error(w.include(id, API)).contains("waits for your answer"));
    assert!(error(w.you(FactoryAction::TakeBack { task: id })).contains("waits for the person"));
    let start = (w.state.clone(), w.effects.clone());

    w.answer("moveKey", None).unwrap();
    assert_eq!(w.stands(id), (TaskState::Building, "Moving the key out of the code"));
    assert_eq!((w.task(id).card.hold.clone(), w.task(id).holder()), (None, Some("Builder-1")));
    let asks = w.state.messages.iter().rfind(|m| m.text.contains(".env.local") && m.author == "Factory").unwrap();
    assert!(asks.text.contains("`OrderApiShould.cs`, line 9") && !asks.text.contains("abcd"), "{}", asks.text);
    assert_eq!(asks.deliveries[0].member.as_deref(), Some("Builder-1"));
    w.hand_over(id, sorted_as(CommitState::Ready, vec![]));
    assert_eq!(w.task(id).card.state, TaskState::Testing);

    (w.state, w.effects) = start.clone();
    w.answer("notSecret", None).unwrap();
    assert_eq!(w.stands(id), (TaskState::Building, "Adding OrderApiShould.cs"));
    assert!(w.task(id).not_secret.contains("p1"));
    assert_eq!(w.task(id).sheet_decided.get(API), Some(&LeftDecision::Included));

    // The same by its own button: the question is answered with it.
    (w.state, w.effects) = start;
    w.you(FactoryAction::CommitNotSecret { task: id, path: API.into(), prints: vec!["p1".into()] }).unwrap();
    let answered = w.state.decisions.iter().find(|q| q.id == d.id).unwrap();
    assert_eq!((answered.state, answered.answer.as_deref()), (DecisionState::Answered, Some("notSecret")));
    assert_eq!(w.task(id).card.hold, None);
}

#[test]
fn a_file_with_a_secret_goes_in_only_when_each_value_is_none() {
    let (mut w, id) = World::new();
    let mut two = secret(API, "p1");
    two.secrets.push(SecretFound { print: "p2".into(), ..two.secrets[0].clone() });
    w.hand_over(id, sorted_as(CommitState::Ready, vec![two]));
    assert!(error(w.include(id, API)).contains("holds a secret"));
    assert!(error(w.move_out(id, API)).contains("holds a secret"));
    let not = |prints: &[&str]| FactoryAction::CommitNotSecret {
        task: id,
        path: API.into(),
        prints: prints.iter().map(|p| (*p).into()).collect(),
    };
    assert!(w.you(not(&["other"])).is_err() && w.you(not(&[])).is_err());
    w.you(not(&["p1"])).unwrap();
    assert_eq!((w.waits_in_git(), w.left(id, API).secrets.len()), (0, 1), "one is left");
    let undo = w.you(not(&["p2"])).unwrap().unwrap();
    assert_eq!(w.waits_in_git(), 1);
    w.undo(id, &undo).unwrap();
    assert!(!w.task(id).not_secret.contains("p2"), "what was said is taken back too");
    assert_eq!((w.waits_in_git(), w.stands(id).0, w.letter(id).as_str()), (0, TaskState::Testing, "A"));
}

#[test]
fn a_move_the_committer_has_not_begun_is_simply_dropped() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper()]));
    let before = w.sheet(id).clone();
    for step in 0..4 {
        let undo = match step {
            0 => w.include(id, MAPPER).unwrap(),
            1 => w.leave_out(id, FLOW).unwrap(),
            2 => w.discard(id, MAPPER).unwrap(),
            _ => w.reword(id, "c1", "Say no after closing\n\nThe hours are checked at the order.").unwrap(),
        };
        assert_eq!((w.waits_in_git(), w.sheet(id).undo.as_ref()), (1, Some(&undo)));
        w.undo(id, &undo).unwrap();
        assert_eq!((w.waits_in_git(), w.stands(id).0), (0, TaskState::Testing), "step {step}");
        assert_eq!(*w.sheet(id), before, "step {step}");
        assert_eq!((w.letter(id).as_str(), w.task(id).candidate().unwrap().state), ("A", CandidateState::Testing));
        assert!(w.task(id).sheet_decided.is_empty() && w.task(id).moves_wanted.is_empty());
        assert!(w.undo(id, &undo).is_err(), "once");
    }
}

#[test]
fn a_move_is_undone_by_a_new_candidate_after_the_tester_started() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper()]));
    let undo = w.include(id, MAPPER).unwrap();
    assert!(error(w.include(id, MAPPER)).contains("being moved right now"));
    w.begin();
    assert!(error(w.undo(id, &undo)).contains("at it right now"));
    w.adds(id, MAPPER);
    assert_eq!((w.letter(id).as_str(), w.task(id).holder()), ("B", Some("Tester-1")));

    w.undo(id, &undo).unwrap();
    assert_eq!(w.stands(id), (TaskState::Building, "Leaving out OrderMapper.cs"));
    let wanted = &w.task(id).moves_wanted[0];
    assert_eq!((wanted.id.as_str(), wanted.decision), (format!("undo-{undo}").as_str(), LeftDecision::LeftOut));
    w.carries_out(id, false, |s| {
        s.commits.pop();
        s.left.push(mapper());
    });
    assert_eq!((w.stands(id).0, w.letter(id).as_str()), (TaskState::Testing, "C"));
    assert_eq!((w.left(id, MAPPER).decision, w.sheet(id).undo.clone()), (None, None));
    assert!(w.task(id).sheet_decided.is_empty() && w.task(id).moves_wanted.is_empty());

    // The other way round.
    let undo = w.leave_out(id, FLOW).unwrap();
    assert_eq!(w.stands(id), (TaskState::Building, "Leaving out order.spec.ts"));
    w.carries_out(id, false, |s| {
        s.commits.pop();
        s.left.push(out(FLOW, LeftReason::NotPartOfTask, "You left it out"));
    });
    assert_eq!((w.letter(id).as_str(), w.left(id, FLOW).decision), ("D", Some(LeftDecision::LeftOut)));
    w.undo(id, &undo).unwrap();
    w.adds(id, FLOW);
    assert_eq!((w.stands(id).0, w.letter(id).as_str()), (TaskState::Testing, "E"));
    assert!(error(w.leave_out(id, "src/other.cs")).contains("is not in the last hand-over"));
}

#[test]
fn an_undone_include_asks_its_question_again() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Asks, vec![settings()]));
    w.answer("include", None).unwrap();
    let undo = w.sheet(id).undo.clone().unwrap();
    w.adds(id, SETTINGS);
    w.undo(id, &undo).unwrap();
    w.carries_out(id, false, |s| {
        s.commits.pop();
        s.left.push(settings());
    });
    assert_eq!((w.sheet(id).state, w.state.waiting().count()), (CommitState::Asks, 1));
    w.answer("leaveOut", None).unwrap();
    assert_eq!(w.left(id, SETTINGS).decision, Some(LeftDecision::LeftOut));
}

#[test]
fn discarding_keeps_the_checks_and_never_takes_the_persons_own() {
    let (mut w, id) = World::new();
    let yours = out(SHOP, LeftReason::Yours, "You changed it yourself");
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper(), yours]));
    assert!(error(w.discard(id, SHOP)).contains("yourself"));
    assert!(error(w.discard(id, FLOW)).contains("Leave it out first"));
    let undo = w.discard(id, MAPPER).unwrap();
    assert_eq!(w.stands(id).0, TaskState::Testing, "nobody waits for it");
    w.carries_out(id, true, |_| {});
    assert_eq!((w.letter(id).as_str(), w.left(id, MAPPER).decision), ("A", Some(LeftDecision::Discarded)));
    w.undo(id, &undo).unwrap();
    assert_eq!(w.waits_in_git(), 1, "the host brings the copy back");
    w.carries_out(id, true, |_| {});
    assert_eq!((w.letter(id).as_str(), w.left(id, MAPPER).decision), ("A", None));
}

#[test]
fn a_file_without_a_copy_is_neither_discarded_nor_moved() {
    const PLAN: &str = "docs/menu.pdf";
    const RUN: &str = "tmp/run.log";
    let (mut w, id) = World::new();
    let large = LeftFile { can_discard: false, ..out(PLAN, LeftReason::TooLarge, "33 MB, larger than 1 MB") };
    // As a sheet of an earlier version has it.
    let old = LeftFile { can_discard: true, ..secret(API, "p1") };
    let trial = LeftFile { secrets: old.secrets.clone(), ..out(RUN, LeftReason::Made, "A temporary file") };
    let mine = LeftFile { file: file(SHOP), by: Some("You".into()), ..large.clone() };
    let left = vec![large, old, trial, mine, secret(".env.test", "p2"), mapper()];
    w.hand_over(id, sorted_as(CommitState::Ready, left));
    let start = (w.state.clone(), w.effects.clone());

    for path in [API, RUN, ".env.test"] {
        assert!(error(w.discard(id, path)).contains("holds a secret, so no copy"), "{path}");
        assert!(error(w.move_out(id, path)).contains("holds a secret"), "{path}");
    }
    assert!(error(w.discard(id, PLAN)).contains("too large to keep a copy"));
    assert!(error(w.move_out(id, PLAN)).contains("too large to be moved"));
    assert!(error(w.discard(id, SHOP)).contains("yourself"));
    // One such file among others stops them all.
    let paths = vec![MAPPER.into(), API.into()];
    assert!(w.you(FactoryAction::CommitDiscard { task: id, paths }).is_err());
    assert_eq!((&w.state, &w.effects), (&start.0, &start.1), "nothing is recorded");
}

#[test]
fn a_file_gets_a_task_of_its_own_that_starts_with_its_change() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper()]));
    let new = w.move_out(id, MAPPER).unwrap();
    let task = w.task(new);
    assert_eq!((task.card.title.as_str(), task.card.size), ("Reformat OrderMapper.cs", TaskSize::Small));
    assert_eq!(
        task.checks.iter().map(|k| k.text.as_str()).collect::<Vec<_>>(),
        ["The change is in, and nothing else changes"]
    );
    assert_eq!(w.stands(new), (TaskState::Planned, format!("Taken out of #{id}").as_str()));
    assert!(task.links.iter().any(|l| l.task == Some(id) && l.kind == LinkKind::DiscoveredDuring));
    assert_eq!(task.card.hold.as_ref().unwrap().text, "Its change is being moved here.");
    let undo = w.sheet(id).undo.clone().unwrap();
    w.carries_out(id, true, |_| {});
    assert_eq!(w.task(new).left_patch.as_deref(), Some(patch_file(&undo).as_str()));
    assert_eq!((w.letter(id).as_str(), w.left(id, MAPPER).moved_to), ("A", Some(new)));
    if w.task(new).card.state == TaskState::Planned {
        w.undo(id, &undo).unwrap();
        assert!(w.task(new).is_aside());
    } else {
        assert!(error(w.undo(id, &undo)).contains("has started with this change"));
    }
}

#[test]
fn another_message_keeps_the_checks() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper()]));
    w.report(id, CheckState::Passed);
    let merges = |w: &World| w.effects.iter().filter(|e| matches!(e.kind, EffectKind::Integrate { .. })).count();
    assert_eq!(merges(&w), 1);
    assert!(error(w.reword(id, "c1", "  ")).contains("needs a message"));
    assert!(w.reword(id, "gone", "Other words").is_err());

    let undo = w.reword(id, "c1", "Say no after closing\n\nThe hours are checked at the order.").unwrap();
    assert_eq!((merges(&w), w.stands(id).0), (0, TaskState::Testing), "it lands with the new words");
    let first = &w.sheet(id).commits[0];
    assert_eq!(
        (first.subject.as_str(), first.body.as_deref()),
        ("Say no after closing", Some("The hours are checked at the order."))
    );
    let anew = |s: &mut CommitSheet| {
        for k in &mut s.commits {
            k.commit.push('x');
        }
    };
    w.carries_out(id, true, anew);
    let candidate = w.task(id).candidate().unwrap();
    assert_eq!((candidate.letter.as_str(), candidate.state), ("A", CandidateState::Passed));
    assert!(candidate.commit.starts_with("again"));
    assert!(w.task(id).checks.iter().all(|k| k.state == CheckState::Passed));
    assert_eq!(merges(&w), 1);

    w.undo(id, &undo).unwrap();
    w.carries_out(id, true, anew);
    assert_eq!(w.sheet(id).commits[0].subject, "Refuse orders once the shop has closed");
    assert_eq!((w.letter(id).as_str(), merges(&w)), ("A", 1));

    w.include(id, MAPPER).unwrap();
    w.adds(id, MAPPER);
    assert!(w.task(id).checks.iter().all(|k| k.state == CheckState::NotRun), "other files are another product");
}

#[test]
fn while_the_builder_has_it_a_move_holds_from_the_next_hand_over() {
    let (mut w, id) = World::new();
    assert!(error(w.include(id, MAPPER)).contains("Nothing is sorted"));
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper()]));
    w.report(id, CheckState::Failed);
    assert_eq!(w.stands(id).0, TaskState::Building);
    let undo = w.include(id, MAPPER).unwrap();
    assert_eq!((w.waits_in_git(), w.task(id).holder()), (0, Some("Builder-1")));
    assert_eq!(w.task(id).sheet_decided.get(MAPPER), Some(&LeftDecision::Included));
    w.undo(id, &undo).unwrap();
    assert!(w.task(id).sheet_decided.is_empty());
    assert!(error(w.reword(id, "c1", "Other words")).contains("is being built"));
    w.leave_out(id, FLOW).unwrap();
    let again = vec![out(FLOW, LeftReason::NotPartOfTask, "You left it out")];
    let mut sheet = sorted_as(CommitState::Ready, again);
    sheet.commits.pop();
    w.hand_over(id, sheet);
    assert_eq!((w.left(id, FLOW).decision, w.letter(id).as_str()), (Some(LeftDecision::LeftOut), "B"));
}

#[test]
fn before_the_push_every_move_is_open_and_the_pull_request_waits_for_it() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper()]));
    w.state.delegation.landing = LandingMode::PullRequest { target: None };
    w.state.tasks.get_mut(&id).unwrap().no_ticket = Some("Nobody wrote one".into());
    w.report(id, CheckState::Passed);
    let asks = |w: &World| w.state.waiting().filter(|d| d.kind == DecisionKind::PullRequest).count();
    let opens = |w: &World| w.effects.iter().filter(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).count();
    assert_eq!((w.stands(id).0, asks(&w)), (TaskState::NeedsYou, 1));

    // Other files are another product: nobody is asked about this one until that is taken back.
    for step in 0..2 {
        let undo = if step == 0 { w.include(id, MAPPER) } else { w.leave_out(id, FLOW) }.unwrap();
        assert_eq!((w.stands(id).0, asks(&w)), (TaskState::Building, 0), "step {step}");
        w.undo(id, &undo).unwrap();
        assert_eq!((w.stands(id).0, asks(&w), w.letter(id).as_str()), (TaskState::NeedsYou, 1, "A"), "step {step}");
    }
    let undo = w.discard(id, MAPPER).unwrap();
    assert_eq!((w.stands(id).0, asks(&w)), (TaskState::NeedsYou, 1), "the candidate is the same");
    w.undo(id, &undo).unwrap();

    // Agreed to while a message is changed: it goes out with the new words.
    w.reword(id, "c1", "Say no after closing").unwrap();
    w.answer("open", None).unwrap();
    assert_eq!((w.stands(id).0, opens(&w)), (TaskState::Testing, 0));
    w.carries_out(id, true, |s| s.commits[0].commit.push('x'));
    assert_eq!((opens(&w), asks(&w), w.letter(id).as_str()), (1, 0, "A"));
    assert!(w.task(id).candidate().unwrap().commit.starts_with("again"));
}

#[test]
fn after_the_push_files_only_go_in() {
    let (mut w, id) = World::new();
    let yours = out(PICTURE, LeftReason::Made, "A picture of a trial");
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper(), yours]));
    let undo = w.leave_out(id, PICTURE).unwrap();
    w.report(id, CheckState::Passed);
    w.pushed(id);
    let sheet = w.sheet(id);
    assert!(sheet.pushed && sheet.undo.is_none() && sheet.commits.iter().all(|k| k.pushed));
    assert!(error(w.undo(id, &undo)).contains("are pushed"));
    assert!(error(w.leave_out(id, FLOW)).contains("are pushed"));
    assert!(error(w.discard(id, MAPPER)).contains("are pushed"));
    assert!(error(w.move_out(id, MAPPER)).contains("are pushed"));
    assert!(error(w.reword(id, "c1", "Other words")).contains("are pushed"));

    w.include(id, MAPPER).unwrap();
    assert_eq!(w.stands(id), (TaskState::Building, "Adding OrderMapper.cs"));
    assert_eq!(w.sheet(id).undo, None);
    w.adds(id, MAPPER);
    assert_eq!((w.stands(id).0, w.letter(id).as_str()), (TaskState::Testing, "B"));
    let pushed: Vec<bool> = w.sheet(id).commits.iter().map(|k| k.pushed).collect();
    assert_eq!(pushed, [true, true, false]);
}

#[test]
fn a_refused_move_puts_everything_back_and_says_why() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Asks, vec![settings(), mapper()]));
    let before = w.sheet(id).clone();
    w.answer("include", None).unwrap();
    let effect = w.begin();
    let EffectKind::Recommit { move_id } = effect.kind.clone() else { unreachable!() };
    for _ in 0..2 {
        w.change(&Actor::Host, None, |c| refused(c, id, &move_id, "A hook of the project failed")).unwrap();
        let note = "appsettings.Development.json could not be included. A hook of the project failed.";
        assert_eq!(w.sheet(id).note.as_deref(), Some(note));
        assert_eq!((w.stands(id).0, w.letter(id).as_str()), (TaskState::Testing, "A"));
        assert_eq!((&w.sheet(id).left, w.state.waiting().count()), (&before.left, 1));
    }
    assert!(w.task(id).sheet_decided.is_empty() && w.task(id).moves_wanted.is_empty());
}

#[test]
fn nothing_is_decided_about_work_that_is_done() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Asks, vec![settings()]));
    let undo = w.leave_out(id, SETTINGS).unwrap();
    w.report(id, CheckState::Passed);
    let at = w.effects.iter().position(|e| matches!(e.kind, EffectKind::Integrate { .. })).unwrap();
    let effect = w.effects.remove(at);
    let landing = landing("landed", w.now);
    w.change(&Actor::Host, None, |c| outcome(c, &effect, EffectOutcome::Integrated { landing }, false)).unwrap();
    assert_eq!(w.task(id).card.state, TaskState::Done);
    assert_eq!((w.sheet(id).undo.clone(), w.task(id).moves_wanted.len()), (None, 0));
    for refused in [
        w.include(id, SETTINGS).map(drop),
        w.leave_out(id, FLOW).map(drop),
        w.discard(id, SETTINGS).map(drop),
        w.move_out(id, SETTINGS).map(drop),
        w.reword(id, "c1", "Other words").map(drop),
        w.undo(id, &undo),
    ] {
        assert!(error(refused).contains("is done"));
    }
}

#[test]
fn a_landing_refused_for_a_secret_goes_back_with_only_that() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![]));
    w.report(id, CheckState::Passed);
    let at = w.effects.iter().position(|e| matches!(e.kind, EffectKind::Integrate { .. })).unwrap();
    let effect = w.effects.remove(at);
    let reason = "An earlier commit on this branch holds a secret in src/step.ts, line 1. Nothing was pushed or merged. \
                  Hand over again, so that the commits are made without it.";
    let refused = EffectOutcome::Rejected {
        reason: reason.into(),
        proof: vec![],
        conflict: false,
        files: vec![],
        fault: None,
        failed: None,
    };
    w.change(&Actor::Host, None, |c| outcome(c, &effect, refused, false)).unwrap();
    assert_eq!((w.stands(id).0, w.task(id).holder()), (TaskState::Building, Some("Builder-1")));
    assert!(w.state.versions.is_empty());
    assert!(w.state.messages.iter().any(|m| m.task == Some(id) && m.text == reason), "nothing failed together");
    w.hand_over(id, sorted_as(CommitState::Ready, vec![]));
    assert_eq!((w.stands(id).0, w.letter(id).as_str()), (TaskState::Testing, "B"));
}

#[test]
fn an_old_team_gets_the_committer_once() {
    let mut state = project(2, 1);
    state.team.retain(|r| r.role != Role::Committer);
    state.members.retain(|m| m.role != Role::Committer);
    state.book.team_edition = 2;
    let builder = state.team.iter_mut().find(|r| r.role == Role::Builder).unwrap();
    builder.model = Some("claude-sonnet-5-6".into());
    let settled = |state: &mut State| settle(&mut Change::new(state, &Actor::Host, 1e12));
    settled(&mut state);
    let roles: Vec<Role> = state.team.iter().map(|r| r.role).collect();
    assert_eq!(roles, [Role::Lead, Role::Builder, Role::Committer, Role::Tester]);
    let new = &state.team[2];
    assert_eq!((new.count, new.model.as_deref()), (1, Some("claude-sonnet-5-6")));
    assert_eq!(
        (new.effort.as_deref(), new.fallback.as_slice()),
        (Some("high"), ["claude-haiku-5-5".to_owned()].as_slice())
    );
    assert_eq!(state.team[1].model.as_deref(), Some("claude-sonnet-5-6"), "the person picked this one");
    let members = |state: &State| state.members.iter().filter(|m| m.role == Role::Committer).count();
    assert_eq!(members(&state), 1);

    state.team[2].model = Some("claude-haiku-5-5".into());
    let team = state.team.clone();
    settled(&mut state);
    assert_eq!((&state.team, members(&state)), (&team, 1), "a team that has one stays as it is");
}

#[test]
fn there_is_exactly_one_committer() {
    let mut state = project(1, 1);
    let mut set = |f: &dyn Fn(&mut Vec<RoleSetup>)| {
        let mut team = default_team();
        f(&mut team);
        let mut c = Change::new(&mut state, &Actor::Person, 1e12);
        crate::engine::team::set(&mut c, team)
    };
    let count = |n: u32| {
        move |team: &mut Vec<RoleSetup>| team.iter_mut().find(|r| r.role == Role::Committer).unwrap().count = n
    };
    assert!(set(&count(2)).is_err() && set(&count(0)).is_err());
    assert!(set(&|team| team.retain(|r| r.role != Role::Committer)).is_err());
    set(&count(1)).unwrap();
}

/// A digest for each path, as the host tells them.
fn holding(files: &[(&str, &str)]) -> BTreeMap<String, String> {
    files.iter().map(|(path, digest)| ((*path).to_owned(), (*digest).to_owned())).collect()
}

/// A task whose hand-over left out a file somebody changed by hand, with what it held then.
fn sorted_with_contents() -> (World, u32) {
    let (mut w, id) = World::new();
    let builder = member(&w.state, "Builder-1");
    let sheet = sorted_as(CommitState::Ready, vec![out(SHOP, LeftReason::Yours, "You changed it yourself")]);
    w.sorts(id, sheet.clone());
    w.change(&builder, None, |c| {
        c.contents = holding(&[(SHOP, "seen"), (SERVICE, "s1")]);
        sorted(c, id, sheet)
    })
    .unwrap();
    (w, id)
}

#[test]
fn a_file_is_included_only_as_the_person_saw_it() {
    let (mut w, id) = sorted_with_contents();
    w.include(id, SHOP).unwrap();
    let task = w.task(id);
    assert_eq!(decided(task, &holding(&[(SHOP, "seen")])).get(SHOP), Some(&LeftDecision::Included));
    assert_eq!(decided(task, &holding(&[(SHOP, "changed since")])).get(SHOP), None);
    assert_eq!(decided(task, &BTreeMap::new()).get(SHOP), None, "what could not be read was not seen");

    // Another content is kept out again for the reason it had.
    let changed = crate::commits::Changed {
        file: file(SHOP),
        bytes: 10,
        binary: false,
        only_spaces: false,
        ignored: false,
        by_hand: true,
        secrets: vec![],
    };
    let of = |digest: &str| {
        let decided = decided(task, &holding(&[(SHOP, digest)]));
        crate::commits::sort(vec![changed.clone()], &CommitRules::default(), &decided, &BTreeSet::new())
    };
    assert_eq!((of("seen").open.len(), of("seen").left.len()), (1, 0));
    assert_eq!(of("changed since").left[0].reason, LeftReason::Yours);
}

#[test]
fn a_hand_over_checks_the_access_to_an_included_file_that_changed_again() {
    let (mut w, id) = sorted_with_contents();
    w.include(id, SHOP).unwrap();
    let mut sheet = sorted_as(CommitState::Ready, vec![]);
    sheet.commits.push(commit("c3", "Add what was left out", &[SHOP]));
    let builder = member(&w.state, "Builder-1");
    w.sorts(id, sheet);
    let task = w.task(id);
    assert!(taken_in(task, SHOP, &holding(&[(SHOP, "seen")])));
    assert!(!taken_in(task, SHOP, &holding(&[(SHOP, "changed since")])));

    w.state.tasks.get_mut(&id).unwrap().must_not_touch = vec![SHOP.into()];
    let hands = |w: &mut World, digest: &str| {
        let action = FactoryAction::Handover { task: id, note: String::new(), tests: vec![], person: None };
        w.change(&builder, Some(facts("commit-x", &[SERVICE, SHOP])), |c| {
            c.contents = holding(&[(SHOP, digest)]);
            apply(c, action)
        })
    };
    let refused = hands(&mut w, "changed since").unwrap_err();
    assert!(refused.message.contains(SHOP), "{}", refused.message);
    hands(&mut w, "seen").unwrap();
}

#[test]
fn a_file_included_before_contents_were_kept_counts_as_it_is_now() {
    let (mut w, id) = World::new();
    w.sorts(id, sorted_as(CommitState::Ready, vec![out(SHOP, LeftReason::Yours, "You changed it yourself")]));
    w.include(id, SHOP).unwrap();
    assert_eq!(decided(w.task(id), &holding(&[(SHOP, "any")])).get(SHOP), Some(&LeftDecision::Included));
    let builder = member(&w.state, "Builder-1");
    let sheet = w.sheet(id).clone();
    w.change(&builder, None, |c| {
        c.contents = holding(&[(SHOP, "now")]);
        keep_contents(c, id);
        c.state.tasks.get_mut(&id).unwrap().sheet = Some(sheet);
        Ok(())
    })
    .unwrap();
    assert_eq!(decided(w.task(id), &holding(&[(SHOP, "later")])).get(SHOP), None);
    w.leave_out(id, SHOP).unwrap();
    assert!(w.task(id).sheet_included.is_empty(), "left out again nothing is remembered");
}

#[test]
fn a_move_of_many_files_keeps_the_sheet_once() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper(), out(SHOP, LeftReason::NotPartOfTask, "Not needed")]));
    let before = w.sheet(id).clone();
    let paths = vec![MAPPER.to_owned(), SHOP.to_owned()];
    let undo = w.you(FactoryAction::CommitInclude { task: id, paths }).unwrap().unwrap();
    let kept: Vec<bool> = w.task(id).moves_wanted.iter().map(|m| m.before.is_some()).collect();
    assert_eq!(kept, [true, false]);
    w.undo(id, &undo).unwrap();
    assert_eq!(w.sheet(id).left, before.left, "both are back");
}

#[test]
fn on_another_branch_no_commit_is_changed() {
    let (mut w, id) = World::new();
    w.hand_over(id, sorted_as(CommitState::Ready, vec![mapper()]));
    let workspace = &mut w.state.tasks.get_mut(&id).unwrap().workspace;
    (workspace.branch, workspace.on) = (Some("fix/late".into()), Some("try".into()));
    let said = error(w.include(id, MAPPER));
    assert_eq!(said, "The folder of #1 is on `try`, its branch is `fix/late`. Switch it back to `fix/late` first.");
    assert_eq!(w.waits_in_git(), 0);
}
