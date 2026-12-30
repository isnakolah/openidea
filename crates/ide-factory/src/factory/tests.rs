use super::*;
use crate::engine::tests::{Dice, anything, check, facts, landing, lead, member, new_task, project, proof};
use crate::state::EffectKind;
use parking_lot::Mutex as Lock;

/// A project folder with a clock the test sets. Opening it again is what a restart does.
struct Place {
    dir: tempfile::TempDir,
    now: Arc<Lock<f64>>,
}

const HOUR: f64 = 3_600_000.0;

impl Place {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("root")).unwrap();
        Self { dir, now: Arc::new(Lock::new(now_ms())) }
    }

    fn paths(&self) -> FactoryPaths {
        FactoryPaths { root: self.dir.path().join("root"), data: self.dir.path().join("data") }
    }

    fn clock(&self) -> Clock {
        let now = self.now.clone();
        Arc::new(move || *now.lock())
    }

    fn later(&self, ms: f64) {
        *self.now.lock() += ms;
    }

    async fn activate(&self, setup: Setup) -> Factory {
        Factory::activate_at(self.paths(), setup, false, self.clock()).await.unwrap()
    }

    async fn open(&self) -> Factory {
        self.later(1000.0);
        Factory::open_at(self.paths(), self.clock()).await.unwrap().unwrap()
    }

    fn file(&self, path: &str) -> PathBuf {
        self.paths().root.join(path)
    }
}

fn setup(found: Vec<FoundTask>) -> Setup {
    let state = project(1, 1);
    let kind = kinds::built_in().remove(0);
    Setup {
        id: "project-1".into(),
        revision: 1,
        idea: None,
        reading: false,
        sources: vec![],
        found,
        corrections: vec![],
        questions: vec![],
        kind,
        kind_from: None,
        host: host(),
        plan: Plan { outcome: "People can book".into(), ..state.plan },
        delegation: state.delegation,
        team: state.team,
        limits: state.limits,
        files: vec![],
        skills: vec![],
        untouched: vec![],
        external: ExternalMode::None,
        error: None,
        facts: None,
        talk: vec![],
        stopped: false,
        accepted_ms: None,
        progress: None,
        share: None,
        model_picks: vec![],
        design: SetupDesign::default(),
    }
}

fn host() -> FactoryHost {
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

/// A card the person gave the team; finished work is whoever's it was.
fn found(title: &str, state: FoundState) -> FoundTask {
    FoundTask {
        id: title.into(),
        title: title.into(),
        size: TaskSize::Small,
        priority: TaskPriority::Normal,
        state,
        origin: "3 commits".into(),
        who: "Ada".into(),
        sources: vec![],
        commits: vec!["0123456789abcdef".into()],
        checks: vec!["It opens".into()],
        partial: false,
        accepted: true,
        whose: FoundWhose::Team,
        column: if state >= FoundState::Delivered { TaskState::Done } else { TaskState::Planned },
        reason: None,
        order: None,
        work: None,
        key: None,
        status: None,
        assignee: None,
        drafted: vec![],
        evidence: vec![],
        number: None,
    }
}

/// Work the person has begun on a branch of their own.
fn branch(name: &str, commits: u32, uncommitted: u32) -> OwnWork {
    OwnWork {
        kind: OwnWorkKind::Branch,
        label: name.into(),
        branch: Some(name.into()),
        commit: Some("89abcdef01234567".into()),
        commits,
        uncommitted,
        last_ms: Some(1.0),
        session: None,
        agent: None,
        pull_request: None,
        url: None,
        threads: 0,
        author: None,
        asks_review: false,
    }
}

fn said(s: &State, task: Option<u32>) -> Vec<&str> {
    s.messages.iter().filter(|m| m.task == task).map(|m| m.text.as_str()).collect()
}

fn ask(id: &str, action: FactoryAction) -> FactoryRequest {
    FactoryRequest { id: id.into(), action }
}

fn add(title: &str) -> FactoryAction {
    FactoryAction::AddTask { task: new_task(title) }
}

async fn state(f: &Factory) -> State {
    f.read(State::clone).await.unwrap()
}

/// Does what is open, as a host would.
async fn work(f: &Factory) {
    for effect in f.take_effects().await.unwrap() {
        let outcome = match &effect.kind {
            EffectKind::StartWork { member } => {
                EffectOutcome::Started { member: member.clone(), session: "s".into(), worktree: None, branch: None }
            }
            EffectKind::Integrate { .. } => EffectOutcome::Integrated { landing: landing("landed", effect.at_ms) },
            _ => EffectOutcome::Done,
        };
        f.finish_effect(&effect.id, outcome).await.unwrap();
    }
}

#[tokio::test]
async fn an_accepted_review_becomes_a_factory_and_opens_again() {
    let place = Place::new();
    assert!(Factory::open_at(place.paths(), place.clock()).await.unwrap().is_none());
    let review = setup(vec![
        found("Sign in", FoundState::Verified),
        found("Search", FoundState::Delivered),
        found("Pay", FoundState::ToDo),
        FoundTask { accepted: false, ..found("Not this", FoundState::ToDo) },
    ]);
    let promised = files::preview(&place.paths().root, &review);
    let f = place.activate(review.clone()).await;
    // What was promised is what was written.
    for file in &promised {
        assert_eq!(std::fs::read_to_string(place.file(&file.path)).unwrap(), file.text, "{}", file.path);
    }
    let before = state(&f).await;
    assert_eq!(
        before.tasks.values().map(|t| t.card.state).collect::<Vec<_>>(),
        [TaskState::Done, TaskState::Done, TaskState::Building]
    );
    assert!(before.tasks[&2].card.line.contains("Nothing recorded shows"));
    assert!(before.versions.is_empty(), "no version is invented for old work");
    let error = Factory::activate_at(place.paths(), review, false, place.clock()).await.err().unwrap();
    assert_eq!(error.kind, ErrorKind::AlreadyExists);
    f.close().await.unwrap();
    drop(f);
    let f = place.open().await;
    let after = state(&f).await;
    assert_eq!((after.tasks.len(), after.messages.len()), (before.tasks.len(), before.messages.len()));
    let shown = f.snapshot(host()).await.unwrap();
    assert_eq!((shown.cards.len(), shown.title.as_str(), shown.kind.id.as_str()), (3, "root", "web"));
    assert_eq!(f.task(3).await.unwrap().checks.len(), 1);
}

#[tokio::test]
async fn only_what_the_person_gave_the_team_is_the_teams() {
    let place = Place::new();
    let mine = |f: FoundTask| FoundTask { whose: FoundWhose::You, ..f };
    let jira = |key: &str| ExternalRef {
        provider: "Jira".into(),
        label: key.into(),
        url: Some(format!("https://jira.example.org/browse/{key}")),
        state: Some("In Progress".into()),
        pending: None,
    };
    let ticket = |title: &str, key: &str| FoundTask {
        key: Some(key.into()),
        status: Some("In Progress".into()),
        sources: vec![jira(key)],
        column: TaskState::Building,
        ..found(title, FoundState::Started)
    };
    let mut review = setup(vec![
        FoundTask { order: Some(2), ..found("Export the day's orders", FoundState::ToDo) },
        FoundTask { assignee: Some("Ida Holm".into()), ..mine(ticket("Refund report", "ORD-806")) },
        FoundTask {
            work: Some(branch("csv-export", 6, 0)),
            column: TaskState::Building,
            ..mine(found("CSV export", FoundState::Started))
        },
        FoundTask { whose: FoundWhose::Other, ..ticket("Split bills", "ORD-820") },
        FoundTask { order: Some(1), column: TaskState::Planned, ..ticket("Refuse late orders", "ORD-733") },
        mine(found("Rename the menu", FoundState::ToDo)),
        mine(found("Sign in", FoundState::Verified)),
        FoundTask { accepted: false, ..found("Not this", FoundState::ToDo) },
    ]);
    // The numbers the plan showed: a card nobody makes keeps its own free.
    for (number, f) in (1..).zip(review.found.iter_mut().filter(|f| f.accepted)) {
        f.number = Some(number + 50);
    }
    let promised = files::preview(&place.paths().root, &review);
    let f = place.activate(review).await;
    let s = state(&f).await;
    assert_eq!(s.tasks.keys().copied().collect::<Vec<_>>(), [51, 52, 53, 55, 57]);
    assert_eq!(s.next_task, 58);
    assert!(s.started_ms.is_some());

    let (own, theirs) = (&s.tasks[&53], &s.tasks[&52]);
    assert_eq!(own.card.own.as_ref().unwrap().label, "csv-export");
    assert_eq!((own.card.state, &own.card.mirror, &own.start_commit), (TaskState::Building, &None, &None));
    let mirror = theirs.card.mirror.as_ref().unwrap();
    assert_eq!(
        (mirror.key.as_str(), mirror.status.as_str(), mirror.kind),
        ("ORD-806", "In Progress", MirrorKind::Assigned)
    );
    assert_eq!((theirs.card.state, &theirs.card.own), (TaskState::Building, &None));
    assert!(own.holder().is_none() && theirs.holder().is_none(), "nobody on the team takes them");

    let (first, second) = (&s.tasks[&55], &s.tasks[&51]);
    assert!(first.card.order < second.card.order, "in the order of the plan");
    assert_eq!(first.card.ticket.as_deref(), Some("ORD-733"));
    assert!(!first.is_mirror() && !second.is_mirror());
    assert_eq!(s.tasks[&57].card.state, TaskState::Done);
    let lead = said(&s, None).into_iter().find(|t| t.contains("The plan is approved")).unwrap();
    assert!(lead.contains("left these out of the team's plan: Rename the menu."), "{lead}");

    // Only the team's cards and finished work are agreed on.
    let cards: Vec<&str> = promised.iter().filter_map(|p| p.path.strip_prefix(".openidea/factory/cards/")).collect();
    assert_eq!(cards.len(), 3, "{cards:?}");
    assert!(cards.iter().all(|c| ["051", "055", "057"].iter().any(|n| c.starts_with(n))), "{cards:?}");
}

/// What the Lead was told.
fn to_lead(s: &State) -> Vec<&str> {
    let told = |m: &&Message| m.deliveries.iter().any(|d| d.member.as_deref() == Some("Lead"));
    s.messages.iter().filter(told).map(|m| m.text.as_str()).collect()
}

#[tokio::test]
async fn a_start_without_tasks_starts_nothing_until_the_person_chooses() {
    let place = Place::new();
    let mine = |f: FoundTask| FoundTask { whose: FoundWhose::You, checks: vec![], ..f };
    let ticket = FoundTask {
        key: Some("ORD-806".into()),
        status: Some("In Progress".into()),
        assignee: Some("Ida Holm".into()),
        sources: vec![ExternalRef {
            provider: "Jira".into(),
            label: "ORD-806".into(),
            url: Some("https://jira.example.org/browse/ORD-806".into()),
            state: Some("In Progress".into()),
            pending: None,
        }],
        column: TaskState::Building,
        ..found("Refund report", FoundState::Started)
    };
    let own = FoundTask {
        work: Some(branch("csv-export", 6, 0)),
        column: TaskState::Building,
        ..found("CSV export", FoundState::Started)
    };
    let mut review = setup(vec![
        found("Pay", FoundState::ToDo),
        mine(ticket),
        mine(own),
        mine(found("Rename the menu", FoundState::ToDo)),
        found("Sign in", FoundState::Verified),
    ]);
    review.corrections = vec![Correction {
        id: "k".into(),
        kind: CorrectionKind::Merge,
        tasks: vec!["Pay".into(), "CSV export".into()],
        question: "Are these the same?".into(),
        evidence: vec!["Both change orders.ts".into()],
        required: true,
        answer: None,
        unsure: true,
    }];
    let f = Factory::activate_at(place.paths(), review, true, place.clock()).await.unwrap();
    assert!(place.file(".openidea/factory").is_dir());

    let quiet = |s: &State| {
        assert_eq!(s.tasks.keys().copied().collect::<Vec<_>>(), [1, 2, 3, 5]);
        assert!(s.tasks[&1].is_aside() && s.tasks[&1].card.state == TaskState::Planned, "the plan's card is kept");
        assert!(s.tasks[&2].card.mirror.is_some() && s.tasks[&3].card.own.is_some());
        assert_eq!(s.tasks[&5].card.state, TaskState::Done);
        assert!(s.tasks.values().all(|t| t.holder().is_none()));
        assert_eq!(to_lead(s), [""; 0]);
    };
    let s = state(&f).await;
    quiet(&s);
    let notice = "The factory is running. No task is started. Hand a card to the team or create a task.";
    assert_eq!(said(&s, None).iter().filter(|t| **t == notice).count(), 1);
    assert!(!said(&s, None).contains(&"You started the team."));
    let starts = |e: &Effect| matches!(e.kind, EffectKind::StartWork { .. } | EffectKind::Wake { .. });
    assert!(!f.take_effects().await.unwrap().iter().any(starts));

    // Neither the time nor a restart makes the Lead look for work.
    place.later(31.0 * 60_000.0);
    f.tick().await.unwrap();
    quiet(&state(&f).await);
    f.close().await.unwrap();
    drop(f);
    let f = place.open().await;
    place.later(HOUR);
    f.tick().await.unwrap();
    quiet(&state(&f).await);
    assert!(!f.take_effects().await.unwrap().iter().any(starts));

    // A card with its checks begins, and the Lead has nothing to do for it.
    f.act(Actor::Person, ask("r1", add("Opening hours"))).await.unwrap();
    f.act(Actor::Person, ask("r2", FactoryAction::TakeBack { task: 1 })).await.unwrap();
    let s = state(&f).await;
    assert_eq!(s.tasks[&6].card.state, TaskState::Building);
    assert!(!s.tasks[&1].is_aside());
    assert_eq!(to_lead(&s), [""; 0]);

    // One without is the Lead's to describe: that one, with what the person could not tell, once.
    f.act(Actor::Person, ask("r3", FactoryAction::HandToTeam { task: 3, repository: None })).await.unwrap();
    let bare = FactoryAction::AddTask { task: NewTask { checks: vec![], ..new_task("Gift cards") } };
    f.act(Actor::Person, ask("r4", bare)).await.unwrap();
    let s = state(&f).await;
    let [first, second] = to_lead(&s)[..] else { panic!("{:?}", to_lead(&s)) };
    assert!(first.contains("#3 “CSV export”") && first.contains("add no other one"), "{first}");
    assert!(first.contains("Are these the same?"), "{first}");
    assert!(second.contains("#7 “Gift cards”") && !second.contains("Are these the same?"), "{second}");
}

#[tokio::test]
async fn work_of_the_person_is_handed_over_without_its_branch() {
    let place = Place::new();
    let own = |title: &str, work: OwnWork| FoundTask {
        whose: FoundWhose::You,
        work: Some(work),
        column: TaskState::Building,
        checks: vec![],
        drafted: vec!["The file has every order of the day".into()],
        ..found(title, FoundState::Started)
    };
    let gone = OwnWork { commit: None, ..branch("feature/totals", 2, 0) };
    let review = setup(vec![
        found("Pay", FoundState::ToDo),
        own("CSV export", branch("csv-export", 6, 3)),
        own("Totals", gone),
        own("Opening hours", branch("hours", 0, 1)),
    ]);
    let f = place.activate(review).await;
    let hand = |id: &str, task| ask(id, FactoryAction::HandToTeam { task, repository: None });
    assert!(f.act(lead(), hand("r1", 2)).await.is_err(), "only the person gives it away");
    f.act(Actor::Person, hand("r2", 2)).await.unwrap();
    let s = state(&f).await;
    let task = &s.tasks[&2];
    assert_eq!((&task.card.own, task.start_commit.as_deref()), (&None, Some("89abcdef01234567")));
    assert_eq!(
        task.checks.iter().map(|k| k.text.as_str()).collect::<Vec<_>>(),
        ["The file has every order of the day"]
    );
    assert!(task.checks_locked && task.goal.contains("csv-export"), "{}", task.goal);
    assert!(
        said(&s, Some(2)).contains(
            &"It goes on from your 6 commits, in its own copy. Your branch stays as it is. \
              3 files you have not committed are not taken along."
        ),
        "{:?}",
        said(&s, Some(2))
    );
    // It can't be handed over twice, and not without its commits.
    assert!(f.act(Actor::Person, hand("r3", 2)).await.is_err());
    let error = f.act(Actor::Person, hand("r4", 3)).await.unwrap_err();
    assert!(error.message.contains("feature/totals are not on this computer"), "{}", error.message);
    assert!(state(&f).await.tasks[&3].card.own.is_some(), "it is still the person's");
    // Without a commit of its own it starts from the project's branch.
    f.act(Actor::Person, hand("r5", 4)).await.unwrap();
    let s = state(&f).await;
    assert_eq!(s.tasks[&4].start_commit, None);
    assert!(!to_lead(&s).iter().any(|t| t.contains("before you write its checks")), "they were drafted with them");
    assert!(said(&s, Some(4)).iter().any(|t| t.starts_with("It starts in its own copy.")));
}

#[tokio::test]
async fn a_card_of_the_plan_goes_on_from_the_persons_commits() {
    let place = Place::new();
    let card = FoundTask { work: Some(branch("csv-export", 1, 0)), ..found("CSV export", FoundState::Started) };
    let s = state(&place.activate(setup(vec![card])).await).await;
    assert_eq!(s.tasks[&1].start_commit.as_deref(), Some("89abcdef01234567"));
    let told = "It goes on from your commit, in its own copy. Your branch stays as it is.";
    assert!(said(&s, Some(1)).contains(&told), "{:?}", said(&s, Some(1)));
}

#[tokio::test]
async fn the_talk_of_the_plan_goes_on_and_its_commands_are_agreed_on() {
    let place = Place::new();
    let line = |who: &str, text: &str, at_ms: f64, pending: bool| SetupLine {
        id: text.into(),
        who: who.into(),
        text: text.into(),
        at_ms,
        options: vec![],
        question: None,
        answered: false,
        pending,
    };
    let mut review = setup(vec![found("Pay", FoundState::ToDo)]);
    review.talk = vec![
        line("Lead", "Start with paying.", 1000.0, false),
        line("You", "Do the export last.", 2000.0, false),
        line("Lead", "", 3000.0, true),
    ];
    let mut known = SetupFacts::unknown();
    known.build.command = Some("dotnet build".into());
    known.tests.command = Some("dotnet test".into());
    review.facts = Some(known);
    let promised = files::preview(&place.paths().root, &review);
    let f = place.activate(review).await;
    let s = state(&f).await;
    let name = s.members.iter().find(|m| m.role == Role::Lead).unwrap().name.as_str();
    let talk: Vec<(&str, &str, f64)> =
        s.messages.iter().filter(|m| m.task.is_none()).map(|m| (m.author.as_str(), m.text.as_str(), m.at_ms)).collect();
    assert_eq!(talk[0], (name, "Start with paying.", 1000.0));
    assert_eq!(talk[1], ("You", "Do the export last.", 2000.0));
    assert_eq!((talk[2].0, talk[2].1), ("Factory", "You started the team."));

    let commands = files::Commands { build: Some("dotnet build".into()), tests: Some("dotnet test".into()) };
    assert_eq!(files::commands(&place.paths().root), commands);
    let config = ".openidea/factory/factory.toml";
    let was = std::fs::read_to_string(place.file(config)).unwrap();
    assert_eq!(promised.iter().find(|p| p.path == config).unwrap().text, was);
    // They are still known after a restart, when the file is written again.
    drop(f);
    std::fs::remove_file(place.file(config)).unwrap();
    place.open().await;
    assert_eq!(files::commands(&place.paths().root), commands);
}

#[tokio::test]
async fn an_erased_record_leaves_what_was_found_and_an_earlier_factory() {
    let place = Place::new();
    let data = place.paths().data;
    let f = place.activate(setup(vec![])).await;
    f.keep_proof(b"run".to_vec(), "text/plain").await.unwrap();
    assert!(!f.written().await.unwrap().is_empty());
    let lock = || WriterLock::take(&data).unwrap();
    assert!(lock().is_none(), "it is still open");
    drop(f);
    std::fs::write(data.join("setup.json"), "{}").unwrap();
    for _ in 0..2 {
        Factory::erase(&place.paths(), &lock().unwrap()).await.unwrap();
    }
    assert!(!data.join(crate::store::DATABASE).exists() && !data.join("proof").exists());
    assert!(data.join("setup.json").exists());
    assert!(Factory::open_at(place.paths(), place.clock()).await.unwrap().is_none());

    // The proof is shared with a record that was set aside.
    let f = place.activate(setup(vec![])).await;
    f.keep_proof(b"run".to_vec(), "text/plain").await.unwrap();
    drop(f);
    let earlier = data.join("replaced/1").join(crate::store::DATABASE);
    std::fs::create_dir_all(earlier.parent().unwrap()).unwrap();
    std::fs::write(&earlier, "record").unwrap();
    Factory::erase(&place.paths(), &lock().unwrap()).await.unwrap();
    assert!(earlier.exists() && data.join("proof").exists());
}

#[tokio::test]
async fn a_repeated_request_gets_its_first_answer() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    let first = f.act(lead(), ask("r1", add("One"))).await.unwrap();
    let again = f.act(lead(), ask("r1", add("One"))).await.unwrap();
    assert_eq!(again, FactoryReceipt { repeated: true, ..first.clone() });
    drop(f);
    let f = place.open().await;
    let again = f.act(lead(), ask("r1", add("One"))).await.unwrap();
    assert_eq!(again, FactoryReceipt { repeated: true, ..first });
    assert_eq!(state(&f).await.tasks.len(), 1);
    assert!(f.act(lead(), ask("r1", add("Two"))).await.is_err());
    assert!(f.act(Actor::Person, ask("r1", add("One"))).await.is_err());
    // A refused request leaves nothing behind and may be asked again.
    let revision = state(&f).await.revision;
    assert!(f.act(Actor::Person, ask("r2", FactoryAction::Take { task: 1 })).await.is_err());
    assert_eq!(state(&f).await.revision, revision);
    f.act(Actor::Person, ask("r2", FactoryAction::DismissRecap)).await.unwrap();
}

#[tokio::test]
async fn an_effect_that_was_cut_off_comes_back_to_be_looked_up() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    work(&f).await;
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    let taken = f.take_effects().await.unwrap();
    let start = taken.iter().find(|e| matches!(e.kind, EffectKind::StartWork { .. })).unwrap().clone();
    assert!(!start.interrupted);
    assert!(f.take_effects().await.unwrap().is_empty(), "handed out once");
    drop(f);
    let f = place.open().await;
    let taken = f.take_effects().await.unwrap();
    let again: Vec<&Effect> = taken.iter().filter(|e| matches!(e.kind, EffectKind::StartWork { .. })).collect();
    assert_eq!(again.len(), 1, "started once, not twice");
    assert_eq!((again[0].id.as_str(), again[0].interrupted, again[0].attempts), (start.id.as_str(), true, 2));
}

#[tokio::test]
async fn what_keeps_failing_is_tried_patiently_and_then_the_person_is_asked() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    work(&f).await;
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    let told = |s: &State| s.messages.iter().filter(|m| m.text.contains("has failed three times: No network")).count();
    for attempt in 1..=PATIENT_TRIES {
        let taken = f.take_effects().await.unwrap();
        let start = taken.iter().find(|e| matches!(e.kind, EffectKind::StartWork { .. })).unwrap();
        assert_eq!((start.attempts, start.interrupted), (attempt, attempt > 1));
        assert_eq!(state(&f).await.tasks[&1].card.state, TaskState::Building);
        f.finish_effect(&start.id, EffectOutcome::Failed { reason: "No network".into() }).await.unwrap();
        assert!(!f.take_effects().await.unwrap().iter().any(|e| e.id == start.id), "not at once");
        // The Lead hears of it once; an outage of an hour costs the person nothing.
        assert_eq!(told(&state(&f).await), usize::from(attempt >= 3));
        place.later(91.0 * 60_000.0);
    }
    let s = state(&f).await;
    assert_eq!(s.tasks[&1].card.state, TaskState::NeedsYou);
    assert_eq!(s.tasks[&1].card.hold.as_ref().unwrap().reason, HoldReason::FailedRestarts);
    assert!(s.waiting().next().unwrap().why.as_ref().unwrap().contains("No network"));
}

#[tokio::test]
async fn what_is_refused_for_good_is_asked_at_once_and_never_tried_again() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    work(&f).await;
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    let taken = f.take_effects().await.unwrap();
    let start = taken.iter().find(|e| matches!(e.kind, EffectKind::StartWork { .. })).unwrap();
    assert_eq!(start.attempts, 1);
    f.refuse_effect(&start.id, "Its commit is gone".into()).await.unwrap();
    let s = state(&f).await;
    assert_eq!(s.tasks[&1].card.state, TaskState::NeedsYou);
    assert!(s.tasks[&1].card.hold.as_ref().unwrap().text.contains("Its commit is gone"));
    assert!(s.waiting().next().unwrap().why.as_ref().unwrap().contains("Its commit is gone"));
    assert!(!f.unfinished().await.unwrap().iter().any(|e| e.id == start.id));
    place.later(24.0 * 3_600_000.0);
    assert!(!f.take_effects().await.unwrap().iter().any(|e| e.id == start.id));
    f.refuse_effect(&start.id, "Once more".into()).await.unwrap();
    assert!(!state(&f).await.tasks[&1].card.hold.as_ref().unwrap().text.contains("Once more"), "it has ended");
}

#[tokio::test]
async fn a_crash_is_reported_with_what_was_kept_and_what_is_done_again() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    work(&f).await;
    f.record(|c| engine::begin_step(c, 1, "Writing the form", Some(4))).await.unwrap();
    drop(f);
    let f = place.open().await;
    let report = state(&f).await.resumed.unwrap();
    assert_eq!(report.tasks.len(), 1);
    assert_eq!(report.tasks[0].cut_off, "Step 1 of 4: Writing the form");
    assert_eq!(report.redone, ["#1: Writing the form"]);
    assert_eq!(state(&f).await.tasks[&1].failed_restarts, 1);
    f.act(Actor::Person, ask("r2", FactoryAction::DismissResumed)).await.unwrap();
    assert!(state(&f).await.resumed.is_none());
    // Three crashes that never let the task get going hold it.
    let mut f = f;
    for _ in 0..3 {
        work(&f).await;
        drop(f);
        f = place.open().await;
    }
    assert_eq!(state(&f).await.tasks[&1].card.state, TaskState::NeedsYou);
}

#[tokio::test]
async fn two_processes_have_one_writer_and_the_other_follows() {
    let place = Place::new();
    let writer = place.activate(setup(vec![])).await;
    let reader = place.open().await;
    assert!(writer.is_writer().await && !reader.is_writer().await);
    let mut news = reader.changed();
    writer.act(lead(), ask("r1", add("One"))).await.unwrap();
    reader.tick().await.unwrap();
    assert_eq!(news.try_recv().unwrap().0, state(&writer).await.revision);
    assert_eq!(state(&reader).await.tasks, state(&writer).await.tasks);
    let error = reader.act(lead(), ask("r2", add("Two"))).await.unwrap_err();
    assert_eq!(error.kind, ErrorKind::Unavailable);
    assert!(reader.take_effects().await.unwrap().is_empty());
    assert!(Factory::activate_at(place.paths(), setup(vec![]), false, place.clock()).await.is_err());
    drop(writer);
    reader.act(lead(), ask("r2", add("Two"))).await.unwrap();
    assert!(reader.is_writer().await);
    assert_eq!(state(&reader).await.tasks.len(), 2);
}

#[tokio::test]
async fn reading_and_being_alive_make_no_revision() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    work(&f).await;
    f.tick().await.unwrap();
    let revision = state(&f).await.revision;
    for _ in 0..5 {
        place.later(5_000.0);
        f.tick().await.unwrap();
        f.snapshot(host()).await.unwrap();
        f.record(|_| Ok(())).await.unwrap();
    }
    assert_eq!(state(&f).await.revision, revision);
}

#[tokio::test]
async fn nobody_hands_over_by_describing_it_and_proof_is_what_was_recorded() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    work(&f).await;
    let s = state(&f).await;
    let hand = || FactoryAction::Handover { task: 1, note: "Done".into(), tests: vec![], person: None };
    assert!(f.act(member(&s, "Builder-1"), ask("r2", hand())).await.is_err());
    f.hand_over(member(&s, "Builder-1"), ask("r3", hand()), facts("c1", &["src/a.ts"])).await.unwrap();
    work(&f).await;
    place.later(1000.0);
    let digest = f.keep_proof(b"all green".to_vec(), "text/plain").await.unwrap();
    assert_eq!(std::fs::read(f.proof_path(&digest).unwrap()).unwrap(), b"all green");
    assert_eq!(f.proof_info(&digest).await.unwrap().unwrap().mime, "text/plain");
    let results = ["c1", "c2"]
        .map(|k| CheckResult {
            check: k.into(),
            state: CheckState::Passed,
            note: None,
            expected: None,
            proof: vec![proof(&digest)],
            cause: None,
        })
        .to_vec();
    let report =
        FactoryAction::Report { task: 1, candidate: "A".into(), results, note: String::new(), defects: vec![] };
    f.act(member(&s, "Tester-1"), ask("r4", report)).await.unwrap();
    work(&f).await;
    let s = state(&f).await;
    assert_eq!((s.tasks[&1].card.state, s.versions.len()), (TaskState::Done, 1));
    assert_eq!(s.tasks[&1].checks[0].proof[0].bytes, 9.0);
    let card = std::fs::read_dir(place.file(".openidea/factory/cards")).unwrap().flatten().next().unwrap();
    assert!(std::fs::read_to_string(card.path()).unwrap().contains("Landed as Version 1"));
    assert!(place.file(".openidea/factory/versions.jsonl").exists());
}

#[tokio::test]
async fn a_corrected_kind_is_in_the_history_and_the_agreement_and_survives_a_restart() {
    let place = Place::new();
    let read = KindFrom::File { path: "web/index.html".into() };
    let f = place.activate(Setup { kind_from: Some(read.clone()), ..setup(vec![]) }).await;
    let set = |kind: &str| FactoryAction::SetKind { kind: kind.into() };
    let agreement = || std::fs::read_to_string(place.file(".openidea/factory/factory.toml")).unwrap();
    let shown = f.snapshot(host()).await.unwrap();
    assert_eq!((shown.kind.id.as_str(), shown.kind_from), ("web", Some(read)));

    let revision = state(&f).await.revision;
    f.act(Actor::Person, ask("r1", set("web"))).await.unwrap();
    assert!(f.act(lead(), ask("r2", set("service"))).await.is_err());
    assert!(f.act(Actor::Person, ask("r3", set("spaceship"))).await.is_err());
    assert_eq!(state(&f).await.revision, revision, "nothing was recorded");
    assert!(agreement().contains("kind = \"web\""), "{}", agreement());

    f.act(Actor::Person, ask("r4", set("service"))).await.unwrap();
    let past = f.events(20).await.unwrap();
    assert_eq!(past.iter().filter(|e| e.what == "setKind").count(), 1);
    assert!(agreement().contains("kind = \"service\""), "{}", agreement());
    f.close().await.unwrap();
    drop(f);
    let f = place.open().await;
    let shown = f.snapshot(host()).await.unwrap();
    assert_eq!((shown.kind.id.as_str(), shown.kind_from), ("service", Some(KindFrom::Person)));
}

#[tokio::test]
async fn a_changed_branch_is_in_the_agreement_and_survives_a_restart() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    let set = |branch: &str| FactoryAction::SetBranch { branch: branch.into() };
    let agreement = || std::fs::read_to_string(place.file(".openidea/factory/factory.toml")).unwrap();
    f.act(lead(), ask("r1", add("Runs"))).await.unwrap();
    // It has begun, and has work of its own.
    f.record(|c| {
        let t = c.state.tasks.get_mut(&1).unwrap();
        (t.workspace.branch, t.start_commit) = (Some("factory/1".into()), Some("c1".into()));
        Ok(())
    })
    .await
    .unwrap();
    assert!(f.act(lead(), ask("r2", set("next"))).await.is_err());
    f.act(Actor::Person, ask("r3", set("next"))).await.unwrap();
    assert_eq!(f.events(20).await.unwrap().iter().filter(|e| e.what == "setBranch").count(), 1);
    assert!(agreement().contains("branch = \"next\""), "{}", agreement());
    f.close().await.unwrap();
    drop(f);
    let f = place.open().await;
    let s = state(&f).await;
    assert_eq!((s.delegation.branch.as_str(), s.branch_of(&s.tasks[&1])), ("next", "main".to_owned()));
}

#[tokio::test]
async fn a_kind_the_project_describes_can_be_chosen_as_soon_as_it_is_there() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    let folder = place.file(".openidea/factory/kinds");
    std::fs::create_dir_all(&folder).unwrap();
    let own = "id = \"firmware\"\ntitle = \"Firmware\"\nsurface = \"terminal\"\nsurface_title = \"Terminal\"\n\
               product_word = \"On the board\"\nstages = [\"Idea\", \"Build\"]\nprover = \"tests\"\n";
    std::fs::write(folder.join("firmware.toml"), own).unwrap();
    f.act(Actor::Person, ask("r1", FactoryAction::SetKind { kind: "firmware".into() })).await.unwrap();
    assert_eq!(f.snapshot(host()).await.unwrap().kind.title, "Firmware");
}

#[test]
fn a_state_from_before_says_nothing_of_what_decided_the_kind() {
    let mut old = serde_json::to_value(project(1, 1)).unwrap();
    assert!(old.as_object_mut().unwrap().remove("kindFrom").is_some());
    assert_eq!(serde_json::from_value::<State>(old).unwrap().kind_from, None);
}

#[tokio::test]
async fn a_hand_edit_of_an_open_card_is_taken_over_and_any_other_is_reported() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    f.act(lead(), ask("r1", add("Runs"))).await.unwrap();
    f.act(lead(), ask("r2", add("Open"))).await.unwrap();
    let open = place.file(".openidea/factory/cards/002-open.md");
    let text = std::fs::read_to_string(&open).unwrap();
    std::fs::write(&open, text.replace("Open works", "Open works offline").replace("It saves", "It saves twice"))
        .unwrap();
    let plan = place.file(".openidea/factory/plan.md");
    std::fs::write(&plan, "my own plan").unwrap();
    // A crash in between loses neither.
    drop(f);
    let f = place.open().await;
    let s = state(&f).await;
    assert_eq!(s.tasks[&2].goal, "Open works offline");
    assert_eq!(s.tasks[&2].checks[1].text, "It saves twice");
    assert_eq!(std::fs::read_to_string(&plan).unwrap(), "my own plan");
    let said = |s: &State| s.messages.iter().filter(|m| m.text.contains("plan.md")).count();
    assert_eq!(said(&s), 1);
    // A started card's checks are locked, whoever edits the file.
    let running = place.file(".openidea/factory/cards/001-runs.md");
    let text = std::fs::read_to_string(&running).unwrap().replace("It saves", "It is fine");
    std::fs::write(&running, &text).unwrap();
    for _ in 0..3 {
        place.later(LOOK_MS + 1.0);
        f.tick().await.unwrap();
    }
    let s = state(&f).await;
    assert_eq!(s.tasks[&1].checks[1].text, "It saves");
    assert_eq!(std::fs::read_to_string(&running).unwrap(), text);
    assert_eq!(said(&s), 1, "said once");
    // Deleting it brings the record's back.
    std::fs::remove_file(&plan).unwrap();
    place.later(LOOK_MS + 1.0);
    f.tick().await.unwrap();
    assert!(std::fs::read_to_string(&plan).unwrap().contains("People can book"));
}

#[tokio::test]
async fn a_line_written_into_a_file_about_a_repository_is_taken_over() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    let source = crate::model::RepositorySource::Address { url: "https://git.example.com/acme/payments".into() };
    let add = FactoryAction::AddRepository { source, name: Some("payments".into()) };
    f.act(Actor::Person, ask("r1", add)).await.unwrap();
    let known = FactoryAction::AddKnowledge { repository: "payments".into(), text: "Dates are in UTC.".into() };
    f.act(Actor::Person, ask("r2", known)).await.unwrap();
    let file = place.file(".openidea/factory/repositories/payments.toml");
    let ours = std::fs::read_to_string(&file).unwrap();
    std::fs::write(&file, format!("{ours}\n[[good]]\ntext = \"Amounts are in cents.\"\n")).unwrap();
    place.later(LOOK_MS + 1.0);
    f.tick().await.unwrap();

    let s = state(&f).await;
    let good = |s: &State| {
        let there = s.network.iter().find(|r| r.id == "payments").unwrap();
        there.good.iter().map(|g| g.text.clone()).collect::<Vec<_>>()
    };
    let said = |s: &State| s.messages.iter().filter(|m| m.text.contains("payments.toml")).count();
    assert_eq!((good(&s), said(&s)), (vec!["Dates are in UTC.".to_owned(), "Amounts are in cents.".to_owned()], 0));
    let written = std::fs::read_to_string(&file).unwrap();
    assert_eq!(written.matches("\nid = \"g").count(), 2, "the new line has its id: {written}");

    // What the factory can't read is left as it is, and said.
    let odd = format!("{written}\ncolour = \"red\"\n");
    std::fs::write(&file, &odd).unwrap();
    place.later(LOOK_MS + 1.0);
    f.tick().await.unwrap();
    let s = state(&f).await;
    assert_eq!((good(&s).len(), said(&s)), (2, 1));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), odd);
}

#[tokio::test]
async fn an_edited_plan_is_in_its_file_and_earlier_updates_survive_a_restart() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    let change = PlanChange { in_scope: Some(vec!["Tables".into()]), ..PlanChange::default() };
    let revision = state(&f).await.plan.revision;
    f.act(Actor::Person, ask("r2", FactoryAction::SetPlan { revision, change })).await.unwrap();
    let text = std::fs::read_to_string(place.file(".openidea/factory/plan.md")).unwrap();
    assert!(text.contains("People can book") && text.contains("- Tables"), "{text}");
    let before = f.snapshot(host()).await.unwrap().earlier_briefings;
    assert!(!before.is_empty());
    drop(f);
    let f = place.open().await;
    let after = f.snapshot(host()).await.unwrap().earlier_briefings;
    assert!(before.iter().all(|b| after.contains(b)));
}

#[tokio::test]
async fn an_earlier_agreement_and_files_of_the_project_are_kept() {
    let place = Place::new();
    let old = place.file(".openidea/factory/cards/001-old.md");
    std::fs::create_dir_all(old.parent().unwrap()).unwrap();
    std::fs::write(&old, "old card").unwrap();
    std::fs::write(place.file("README.md"), "mine").unwrap();
    let mut review = setup(vec![]);
    let file = |path: &str| SetupFile { path: path.into(), text: "theirs".into(), exists: false };
    review.files = vec![file("README.md"), file("docs/new.md"), file("../outside.md")];
    drop(place.activate(review).await);
    assert!(!old.exists());
    let kept = place.paths().data.join("replaced/cards/001-old.md");
    assert_eq!(std::fs::read_to_string(kept).unwrap(), "old card");
    assert_eq!(std::fs::read_to_string(place.file("README.md")).unwrap(), "mine");
    assert_eq!(std::fs::read_to_string(place.file("docs/new.md")).unwrap(), "theirs");
    assert!(!place.dir.path().join("outside.md").exists());
}

#[tokio::test]
async fn a_recap_waits_for_somebody_who_was_away() {
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    place.later(5.0 * HOUR);
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    place.later(1000.0);
    let shown = f.snapshot(host()).await.unwrap();
    assert!(!shown.recap.unwrap().events.is_empty());
    f.act(Actor::Person, ask("r2", FactoryAction::DismissRecap)).await.unwrap();
    assert!(f.snapshot(host()).await.unwrap().recap.is_none());
}

/// Work of every kind, with the process dying at any point: before an effect is done, after it
/// was done and before that is recorded, and with requests sent again because no answer came.
#[tokio::test]
async fn nothing_is_lost_or_done_twice_whenever_it_stops() {
    for seed in 1..=20u64 {
        let mut dice = Dice(seed.wrapping_mul(0xD1B5_4A32_D192_ED03));
        let place = Place::new();
        let mut f = place.activate(setup(vec![])).await;
        // Outside of the factory: commits that really are on the branch, by effect.
        let mut merged: HashMap<String, Landing> = HashMap::new();
        for step in 0..70u32 {
            place.later(2_000.0);
            let before = state(&f).await;
            match dice.roll(6) {
                0 | 1 => {
                    let (actor, action) = anything(&before, &mut dice);
                    let request = ask(&format!("q{step}"), action);
                    let first = f.act(actor.clone(), request.clone()).await;
                    if dice.roll(2) == 0 {
                        drop(f);
                        f = place.open().await;
                    }
                    if let Ok(first) = first {
                        let again = f.act(actor, request).await.unwrap();
                        assert_eq!(again, FactoryReceipt { repeated: true, ..first });
                    }
                }
                2 => {
                    let held = before.tasks.values().find(|t| t.lease.is_some());
                    if let Some(t) = held {
                        let who = member(&before, t.holder().unwrap());
                        let id = t.card.id;
                        if t.card.state == TaskState::Building {
                            let action =
                                FactoryAction::Handover { task: id, note: String::new(), tests: vec![], person: None };
                            let work = facts(&format!("commit{step}"), &["src/a.ts"]);
                            let _ = f.hand_over(who, ask(&format!("q{step}"), action), work).await;
                        } else {
                            let run = f.keep_proof(format!("run {step}").into_bytes(), "text/plain").await.unwrap();
                            let results = t
                                .checks
                                .iter()
                                .map(|k| CheckResult {
                                    check: k.id.clone(),
                                    state: CheckState::Passed,
                                    note: None,
                                    expected: None,
                                    proof: vec![proof(&run)],
                                    cause: None,
                                })
                                .collect();
                            let candidate = t.candidate().unwrap().letter.clone();
                            let action = FactoryAction::Report {
                                task: id,
                                candidate,
                                results,
                                note: String::new(),
                                defects: vec![],
                            };
                            let _ = f.act(who, ask(&format!("q{step}"), action)).await;
                        }
                    }
                }
                3 | 4 => {
                    for effect in f.take_effects().await.unwrap() {
                        assert!(effect.interrupted || !merged.contains_key(&effect.id), "done before and not marked");
                        let outcome = match &effect.kind {
                            EffectKind::StartWork { member } => EffectOutcome::Started {
                                member: member.clone(),
                                session: format!("s{step}"),
                                worktree: None,
                                branch: None,
                            },
                            EffectKind::Integrate { .. } => {
                                let made = landing(&format!("merge-{}", effect.id), effect.at_ms);
                                let landing = merged.entry(effect.id.clone()).or_insert(made).clone();
                                EffectOutcome::Integrated { landing }
                            }
                            EffectKind::RestoreVersion { .. } => {
                                EffectOutcome::Restored { commit: format!("back-{}", effect.id) }
                            }
                            _ => EffectOutcome::Done,
                        };
                        if dice.roll(5) == 0 {
                            break;
                        }
                        f.finish_effect(&effect.id, outcome.clone()).await.unwrap();
                        if dice.roll(3) == 0 {
                            f.finish_effect(&effect.id, outcome).await.unwrap();
                        }
                    }
                }
                _ => {
                    drop(f);
                    f = place.open().await;
                    let after = state(&f).await;
                    assert_eq!(after.versions, before.versions);
                    assert_eq!(after.tasks.len(), before.tasks.len());
                    let text =
                        |s: &State| s.messages.iter().map(|m| (m.id.clone(), m.text.clone())).collect::<Vec<_>>();
                    let (old, new) = (text(&before), text(&after));
                    assert_eq!(old[..], new[..old.len()], "a message is missing");
                    f.tick().await.unwrap();
                }
            }
            check(&state(&f).await);
        }
        // Everything that landed outside is a version here, once.
        drop(f);
        let f = place.open().await;
        for _ in 0..4 {
            place.later(120_000.0);
            for effect in f.take_effects().await.unwrap() {
                let outcome = match &effect.kind {
                    EffectKind::Integrate { .. } => {
                        let made = landing(&format!("merge-{}", effect.id), effect.at_ms);
                        EffectOutcome::Integrated { landing: merged.entry(effect.id.clone()).or_insert(made).clone() }
                    }
                    EffectKind::RestoreVersion { .. } => {
                        EffectOutcome::Restored { commit: format!("back-{}", effect.id) }
                    }
                    _ => EffectOutcome::Done,
                };
                f.finish_effect(&effect.id, outcome).await.unwrap();
            }
        }
        let s = state(&f).await;
        for landing in merged.values() {
            assert_eq!(s.versions.iter().filter(|v| v.commit == landing.commit).count(), 1, "seed {seed}");
        }
    }
}

#[tokio::test]
async fn a_factory_that_was_turned_off_is_kept_and_goes_on_later() {
    let place = Place::new();
    let off = || Factory::turn_off_at(place.paths(), place.clock());
    assert_eq!(off().await.unwrap_err().kind, ErrorKind::NotFound);
    assert!(!place.paths().data.exists(), "looking left a folder behind");
    let f = place.activate(setup(vec![])).await;
    f.act(lead(), ask("r1", add("One"))).await.unwrap();
    work(&f).await;
    assert_eq!(off().await.unwrap_err().kind, ErrorKind::Unavailable, "it is still open");
    drop(f);
    let error = off().await.unwrap_err();
    assert!(error.message.contains("#1") && error.message.contains("Pause"), "{}", error.message);

    let f = place.open().await;
    f.act(Actor::Person, ask("r2", FactoryAction::Pause { reason: None })).await.unwrap();
    f.keep_proof(b"run".to_vec(), "text/plain").await.unwrap();
    let before = state(&f).await;
    f.close().await.unwrap();
    drop(f);
    off().await.unwrap();
    off().await.unwrap();
    assert!(Factory::open_at(place.paths(), place.clock()).await.unwrap().is_none());
    assert!(place.file(".openidea/factory/plan.md").exists());
    let kept = Factory::kept(&place.paths()).await.unwrap().unwrap();
    assert_eq!((kept.title.as_str(), kept.tasks, kept.done), ("root", 1, 0));
    // A new setup doesn't write over it.
    let again = Factory::activate_at(place.paths(), setup(vec![]), false, place.clock()).await.err().unwrap();
    assert!(again.kind == ErrorKind::AlreadyExists && again.message.contains("kept"), "{}", again.message);

    let f = Factory::turn_on_at(place.paths(), place.clock()).await.unwrap();
    let after = state(&f).await;
    assert_eq!((after.tasks[&1].checks.len(), after.paused), (before.tasks[&1].checks.len(), true));
    f.act(Actor::Person, ask("r3", FactoryAction::Resume)).await.unwrap();
    assert!(!f.take_effects().await.unwrap().is_empty());

    f.act(Actor::Person, ask("r4", FactoryAction::Pause { reason: None })).await.unwrap();
    drop(f);
    off().await.unwrap();
    Factory::start_over(&place.paths()).await.unwrap();
    let f = place.activate(setup(vec![])).await;
    assert!(state(&f).await.tasks.is_empty());
    let aside = std::fs::read_dir(place.paths().data.join("replaced")).unwrap().flatten();
    assert!(aside.map(|d| d.path().join(crate::store::DATABASE)).any(|p| p.exists()));
}

#[tokio::test]
async fn a_follower_does_not_take_over_what_was_turned_off() {
    let place = Place::new();
    let stored = async || {
        let loaded = Store::open(&place.paths().data).await.unwrap().unwrap().load().await.unwrap();
        (loaded.state, loaded.closed)
    };
    let writer = place.activate(setup(vec![])).await;
    let reader = place.open().await;
    writer.act(lead(), ask("r1", add("One"))).await.unwrap();
    writer.act(Actor::Person, ask("r2", FactoryAction::Pause { reason: None })).await.unwrap();
    writer.close().await.unwrap();
    drop(writer);
    assert!(!reader.was_turned_off().await);
    Factory::turn_off_at(place.paths(), place.clock()).await.unwrap();
    assert!(reader.was_turned_off().await);

    let before = stored().await;
    place.later(1000.0);
    assert_eq!(reader.tick().await.unwrap_err().kind, ErrorKind::Unavailable);
    let error = reader.act(Actor::Person, ask("r3", FactoryAction::Resume)).await.unwrap_err();
    assert_eq!(error.kind, ErrorKind::Unavailable);
    assert!(!reader.is_writer().await);
    assert_eq!(stored().await, before);

    // The refusals left the lock free: who turns it on writes, and the other follows again.
    let writer = Factory::turn_on_at(place.paths(), place.clock()).await.unwrap();
    assert!(writer.is_writer().await && !reader.was_turned_off().await);
    reader.tick().await.unwrap();
    assert!(!reader.is_writer().await);
    drop(writer);
    reader.act(Actor::Person, ask("r3", FactoryAction::Resume)).await.unwrap();
    assert!(reader.is_writer().await && !state(&reader).await.paused);
}

#[tokio::test]
async fn what_the_person_could_not_tell_is_the_leads_first_question() {
    let place = Place::new();
    let mut review = setup(vec![found("Sign in", FoundState::ToDo), found("Login", FoundState::ToDo)]);
    review.corrections = vec![Correction {
        id: "k".into(),
        kind: CorrectionKind::Merge,
        tasks: vec!["Sign in".into(), "Login".into()],
        question: "Are these the same?".into(),
        evidence: vec!["Both change login.ts".into()],
        required: true,
        answer: None,
        unsure: true,
    }];
    let f = place.activate(review).await;
    let s = state(&f).await;
    let first = s.messages.iter().find(|m| m.deliveries.iter().any(|d| d.member.as_deref() == Some("Lead"))).unwrap();
    assert!(
        first.text.contains("- Are these the same? (#1, #2) What was found: Both change login.ts."),
        "{}",
        first.text
    );
}

#[tokio::test]
async fn work_goes_on_when_another_factory_frees_a_place_and_the_same_news_changes_nothing() {
    use crate::limits::Elsewhere;
    let place = Place::new();
    let f = place.activate(setup(vec![])).await;
    f.elsewhere(Elsewhere { builders: 1, ..Default::default() }).await.unwrap();
    f.act(lead(), ask("1", add("Menu"))).await.unwrap();
    let before = state(&f).await;
    let id = *before.tasks.keys().last().unwrap();
    assert_eq!(before.tasks[&id].card.state, TaskState::Planned);
    f.elsewhere(Elsewhere { builders: 1, ..Default::default() }).await.unwrap();
    assert_eq!(state(&f).await.revision, before.revision, "nothing new, nothing stored");
    f.elsewhere(Elsewhere::default()).await.unwrap();
    assert_eq!(state(&f).await.tasks[&id].card.state, TaskState::Building);

    f.elsewhere(Elsewhere { builders: 4, ..Default::default() }).await.unwrap();
    f.close().await.unwrap();
    drop(f);
    assert_eq!(state(&place.open().await).await.elsewhere, Elsewhere::default(), "it is never stored");
}
