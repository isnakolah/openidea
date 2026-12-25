use super::*;
use crate::brief::{BriefEvidence, BriefEvidenceKind, BriefQuestion, BriefStep};
use crate::engine::mirror::{self, MirroredTicket};
use crate::engine::tests::{check, facts, here, lead, member, new_task, project};
use crate::engine::{SubTaskTry, apply, outcome, settle as settle_all};
use crate::network::{CodePlace, Depth, KnownBy, NetworkChange, NetworkRepository};
use crate::policy;
use crate::repositories::tests::payments;
use crate::state::{Actor, Effect, EffectOutcome};

struct World {
    state: State,
    now: f64,
    effects: Vec<Effect>,
    count: u32,
}

fn known(id: &str) -> NetworkRepository {
    NetworkRepository {
        id: id.into(),
        name: if id == HOME { "orders".into() } else { id.into() },
        remote: Some(format!("https://git.example.com/acme/{id}")),
        home: id == HOME,
        depth: Depth::Full,
        state: ReadState::Read,
        what: None,
        what_by: KnownBy::Rules,
        owner: None,
        owner_by: KnownBy::Rules,
        built_with: vec![],
        provides: vec![],
        places: vec![],
        good: vec![],
        commit: Some("c1".into()),
        read_ms: Some(1.0),
        trouble: None,
        why: None,
    }
}

/// A line the host found.
fn line(repository: &str) -> BriefEvidence {
    BriefEvidence {
        kind: BriefEvidenceKind::File,
        text: "deposits are taken here".into(),
        repository: Some(repository.into()),
        at: Some(CodePlace { path: "src/Charge.cs".into(), line: 27, commit: "c1".into(), digest: "d1".into() }),
        ticket: None,
        task: None,
    }
}

fn row(repository: &str, verdict: Verdict) -> BriefRow {
    let evidence = if verdict == Verdict::Changes { vec![line(repository)] } else { vec![] };
    BriefRow {
        repository: repository.into(),
        name: repository.into(),
        verdict,
        text: "Because of the deposit".into(),
        title: None,
        goal: None,
        evidence,
        needed: verdict == Verdict::Changes,
        without: false,
        by_you: false,
    }
}

fn needed(repository: &str, verdict: Verdict) -> BriefRow {
    BriefRow { needed: true, ..row(repository, verdict) }
}

fn question(id: &str, text: &str) -> BriefQuestion {
    let options = vec![decide::option("o1", "Yes", "", true), decide::option("o2", "No", "", false)];
    BriefQuestion { id: id.into(), text: text.into(), options, answer: None }
}

fn written(rows: Vec<BriefRow>) -> NewBrief {
    NewBrief {
        rows,
        questions: vec![],
        landing: LandingWay::InOrder,
        steps: vec![],
        why: Some("The deposit is taken there.".into()),
        read: 3,
        took_ms: 0.0,
    }
}

impl World {
    /// Home, and `payments` where the team works.
    fn new() -> Self {
        let mut state = project(2, 1);
        let there = payments(&state);
        let mut other = there.clone();
        (other.id, other.name, other.work) = ("notify".into(), "notify".into(), RepositoryWork::ReadOnly);
        state.repositories = vec![there, other];
        state.network = [HOME, "payments", "notify"].map(known).to_vec();
        Self { state, now: 1e12, effects: vec![], count: 0 }
    }

    fn copy(&self) -> Self {
        Self { state: self.state.clone(), now: self.now, effects: self.effects.clone(), count: self.count }
    }

    fn alone() -> Self {
        Self { state: project(2, 1), now: 1e12, effects: vec![], count: 0 }
    }

    fn change(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) -> IdeResult<()> {
        self.now += 1000.0;
        let mut after = self.state.clone();
        let mut c = Change::new(&mut after, actor, self.now);
        c.open.clone_from(&self.effects);
        f(&mut c)?;
        settle_all(&mut c);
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
        settle_all(&mut c);
        assert!(c.effects.is_empty(), "settling again caused {:?}", c.effects);
        assert!(c.tasks.is_empty(), "settling again touched {:?}", c.tasks);
        assert_eq!(again, self.state, "settling again changed something");
        Ok(())
    }

    fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<()> {
        policy::check(&self.state, actor, &action)?;
        self.change(actor, |c| apply(c, action))
    }

    fn you(&mut self, action: FactoryAction) -> IdeResult<()> {
        self.act(&Actor::Person, action)
    }

    /// #1 is CRT-840, which the person hands to the team.
    fn handed(repository: Option<&str>) -> Self {
        let mut w = Self::new();
        w.ticket();
        w.hand(repository);
        w
    }

    fn ticket(&mut self) {
        self.tickets(1);
    }

    /// #1 is CRT-840, #2 is CRT-841, and so on.
    fn tickets(&mut self, count: u32) {
        let ticket = |n: u32| MirroredTicket {
            title: "Give a deposit back".into(),
            url: format!("https://jira.example.org/browse/CRT-{}", 840 + n),
            state: TaskState::Planned,
            mirror: Mirror {
                kind: MirrorKind::Assigned,
                key: format!("CRT-{}", 840 + n),
                status: "To Do".into(),
                category: None,
                issue_type: Some("Story".into()),
                assignee: None,
                updated: None,
                pull_requests: vec![],
                comments: None,
                gone: false,
                parent: None,
            },
            last_comment: None,
        };
        self.change(&Actor::Host, |c| mirror::sync(c, (0..count).map(ticket).collect())).unwrap();
    }

    fn hand(&mut self, repository: Option<&str>) {
        self.you(FactoryAction::HandToTeam { task: 1, repository: repository.map(Into::into) }).unwrap();
        // The Lead writes its checks.
        let revision = self.task().card.revision;
        let change = TaskChange { checks: Some(new_task("x").checks), ..TaskChange::default() };
        self.act(&lead(), FactoryAction::EditTask { task: 1, revision, change }).unwrap();
    }

    fn task(&self) -> &TaskRecord {
        &self.state.tasks[&1]
    }

    fn brief(&self) -> &Brief {
        self.task().brief.as_ref().expect("it has no brief")
    }

    fn is(&self) -> BriefState {
        self.brief().state
    }

    fn hold(&self) -> &str {
        self.task().card.hold.as_ref().map_or("", |h| &h.text)
    }

    fn asked(&self) -> Option<&Decision> {
        self.state.waiting().find(|d| d.kind == DecisionKind::Brief)
    }

    fn writes(&self) -> usize {
        self.effects.iter().filter(|e| is_writing(&e.kind)).count()
    }

    fn write(&mut self, brief: NewBrief) -> IdeResult<()> {
        self.change(&Actor::Host, |c| apply(c, FactoryAction::WriteBrief { task: 1, brief }))
    }

    /// The Architect answers, and its turn ends.
    fn answers(&mut self, brief: NewBrief) {
        // Who answers has been handed the work, so it is not dropped by the answer.
        let writing = self.effects.iter_mut().find(|e| is_writing(&e.kind)).expect("nobody writes");
        writing.started_ms = Some(self.now);
        self.write(brief).unwrap();
        self.end(EffectOutcome::Done);
    }

    fn end(&mut self, how: EffectOutcome) {
        let at = self.effects.iter().position(|e| is_writing(&e.kind)).expect("nobody writes");
        let effect = self.effects.remove(at);
        let gave_up = matches!(how, EffectOutcome::Failed { .. });
        self.change(&Actor::Host, |c| outcome(c, &effect, how, gave_up)).unwrap();
    }

    fn start(&mut self) {
        let is_start = |e: &Effect| matches!(e.kind, EffectKind::StartWork { .. });
        let at = self.effects.iter().position(is_start).expect("nobody starts");
        let effect = self.effects.remove(at);
        let EffectKind::StartWork { member } = effect.kind.clone() else { unreachable!() };
        let how = EffectOutcome::Started {
            member,
            session: "s1".into(),
            worktree: Some(ide_core::IpcPath("/work/payments/CRT-840".into())),
            branch: Some("factory/crt-840".into()),
        };
        self.change(&Actor::Host, |c| outcome(c, &effect, how, false)).unwrap();
    }

    fn correct(&mut self, repository: &str, change: BriefChange) -> IdeResult<()> {
        let revision = self.brief().revision;
        self.you(FactoryAction::ChangeBrief { task: 1, repository: repository.into(), change, revision })
    }

    fn approve(&mut self, answers: &[(&str, &str)]) -> IdeResult<()> {
        let answers = answers.iter().map(|(q, a)| ((*q).into(), (*a).into())).collect();
        let revision = self.brief().revision;
        self.you(FactoryAction::ApproveBrief { task: 1, landing: LandingWay::InOrder, answers, revision })
    }

    fn again(&mut self, not: Option<&str>) -> IdeResult<()> {
        self.you(FactoryAction::PlanAgain { task: 1, not: not.map(Into::into) })
    }
}

fn as_brief(new: NewBrief) -> Brief {
    Brief { rows: new.rows, questions: new.questions, ..Brief::asked(1.0) }
}

#[test]
fn it_starts_by_itself_only_when_nothing_stands_in_the_way() {
    use WhyWaits as W;
    let state = World::new().state;
    let why = |rows: Vec<BriefRow>, questions: Vec<BriefQuestion>| {
        crate::brief::decide(&state, &as_brief(NewBrief { questions, ..written(rows) }))
    };
    let pay = || row("payments", Verdict::Changes);
    assert!(why(vec![pay(), row(HOME, Verdict::Affected), row("notify", Verdict::Unread)], vec![]).is_empty());
    assert!(why(vec![row(HOME, Verdict::Changes)], vec![]).is_empty(), "home needs no agreement");

    let with = |evidence: Vec<BriefEvidence>| BriefRow { evidence, ..pay() };
    let at = |commit: &str, digest: &str| {
        let place = CodePlace { path: "a.cs".into(), line: 1, commit: commit.into(), digest: digest.into() };
        BriefEvidence { at: Some(place), ..line("payments") }
    };
    for (rows, questions, waits) in [
        (vec![], vec![], vec![W::Several(0)]),
        (vec![pay(), row(HOME, Verdict::Changes)], vec![], vec![W::Several(2)]),
        (vec![pay(), needed("notify", Verdict::Unread)], vec![], vec![W::Unread(vec!["notify".into()])]),
        (vec![pay(), needed("guest-mail", Verdict::NoOwner)], vec![], vec![W::NoOwner(vec!["guest-mail".into()])]),
        (vec![pay()], vec![question("q1", "Also for old ones?")], vec![W::Questions(1)]),
        (vec![row("notify", Verdict::Changes)], vec![], vec![W::FirstWork("notify".into())]),
        // Each of these is no line the host has found in that repository.
        (vec![with(vec![])], vec![], vec![W::NoEvidence]),
        (vec![with(vec![line(HOME)])], vec![], vec![W::NoEvidence]),
        (vec![with(vec![at("", "d1")])], vec![], vec![W::NoEvidence]),
        (vec![with(vec![at("c1", "")])], vec![], vec![W::NoEvidence]),
        (vec![with(vec![BriefEvidence { at: None, ..line("payments") }])], vec![], vec![W::NoEvidence]),
        (
            vec![with(vec![BriefEvidence { kind: BriefEvidenceKind::Past, ..line("payments") }])],
            vec![],
            vec![W::NoEvidence],
        ),
        (
            vec![
                BriefRow { evidence: vec![], ..row("notify", Verdict::Changes) },
                needed("shared", Verdict::Unread),
                needed("guest-mail", Verdict::NoOwner),
            ],
            vec![question("q1", "a?"), question("q2", "b?")],
            vec![
                W::Unread(vec!["shared".into()]),
                W::NoOwner(vec!["guest-mail".into()]),
                W::Questions(2),
                W::FirstWork("notify".into()),
                W::NoEvidence,
            ],
        ),
    ] {
        assert_eq!(why(rows, questions), waits);
    }
    let without = BriefRow { without: true, ..needed("notify", Verdict::Unread) };
    assert!(why(vec![pay(), without], vec![]).is_empty());
}

#[test]
fn steps_follow_what_changes_and_a_circle_is_seen() {
    let step = |id: &str, after: &[&str]| BriefStep {
        repository: id.into(),
        after: after.iter().map(|a| (*a).into()).collect(),
        text: String::new(),
    };
    let mut b = as_brief(written(vec![row("payments", Verdict::Changes), row(HOME, Verdict::Changes)]));
    b.steps = vec![step("notify", &[]), step("payments", &["notify"])];
    b.put_steps_in_line();
    assert_eq!(b.steps, [step("payments", &[]), step(HOME, &["payments"])]);
    assert!(!b.goes_round());
    b.steps = vec![step("payments", &[HOME]), step(HOME, &["payments"])];
    assert!(b.goes_round());
}

#[test]
fn one_clear_repository_starts_by_itself() {
    let mut w = World::handed(None);
    assert_eq!((w.is(), w.hold(), w.writes()), (BriefState::Reading, "The Architect is placing it.", 1));
    assert_eq!(w.task().card.state, TaskState::Planned);
    w.state.notices.push(NetworkChange {
        id: "n1".into(),
        kind: NetworkChangeKind::New,
        repository: "notify".into(),
        text: "`notify` joined, read only".into(),
        was: None,
        at_ms: w.now + 1.0,
        seen: false,
        undone: false,
        conflict: false,
    });
    w.answers(written(vec![row("payments", Verdict::Changes), row("notify", Verdict::Affected)]));
    assert_eq!((w.is(), w.task().repository()), (BriefState::Started, Some("payments")));
    assert_eq!(w.task().card.state, TaskState::Building);
    assert!(w.asked().is_none() && w.writes() == 0);
    assert!(w.brief().took_ms > 0.0);
    assert_eq!(w.brief().kept.len(), 1);
    // Taken back in Repositories, the line here says so.
    w.state.notices[0].undone = true;
    w.change(&Actor::Host, |_| Ok(())).unwrap();
    assert!(w.brief().kept[0].undone);
}

#[test]
fn where_the_team_does_not_work_yet_only_that_is_asked() {
    let mut w = World::handed(None);
    w.answers(written(vec![row("notify", Verdict::Changes)]));
    assert_eq!((w.is(), w.task().repository()), (BriefState::Started, Some("notify")));
    assert!(w.asked().is_none());
    let d = w.state.waiting().find(|d| d.kind == DecisionKind::FirstWork).unwrap().clone();
    // Refused there, it is planned again without it.
    w.you(FactoryAction::Decide { decision: d.id, revision: d.revision, option: "refuse".into(), note: None }).unwrap();
    assert_eq!((w.is(), w.writes()), (BriefState::Reading, 1));
    assert!(w.task().ruled_out.contains("notify"));
    assert!(w.write(written(vec![row("notify", Verdict::Changes)])).is_err());
}

#[test]
fn a_brief_that_waits_starts_with_the_persons_yes() {
    let mut w = World::handed(None);
    let brief = NewBrief {
        questions: vec![question("q1", "Also for old ones?")],
        ..written(vec![row("payments", Verdict::Changes), needed("guest-mail", Verdict::NoOwner)])
    };
    w.answers(brief);
    let d = w.asked().unwrap();
    assert_eq!(d.question, "One thing is open in its brief");
    assert_eq!(d.why.as_deref(), Some("Nobody is known to own guest-mail."));
    assert_eq!(w.hold(), "Waits for your answer: One thing is open in its brief");
    assert_eq!(w.task().card.state, TaskState::Planned);
    assert!(w.approve(&[("q1", "o1")]).is_err(), "something is open");

    let old = w.brief().revision;
    w.correct("guest-mail", BriefChange::Owner { repository: "notify".into() }).unwrap();
    let owned = w.brief().rows.iter().find(|r| r.repository == "notify").unwrap();
    assert_eq!((owned.verdict, owned.by_you), (Verdict::Affected, true));
    assert_eq!(w.asked().unwrap().question, "One question is open in its brief");
    // What was read before does not count any more.
    let late =
        FactoryAction::ApproveBrief { task: 1, landing: LandingWay::InOrder, answers: BTreeMap::new(), revision: old };
    assert_eq!(w.you(late).unwrap_err().kind, ide_core::error::ErrorKind::OutOfSync);
    assert!(w.approve(&[]).is_err(), "a question has no answer");
    w.approve(&[("q1", "o2")]).unwrap();
    assert_eq!((w.is(), w.task().repository()), (BriefState::Approved, Some("payments")));
    assert_eq!(w.brief().questions[0].answered(), Some("No"));
    assert_eq!(w.task().card.state, TaskState::Building);
    assert!(w.asked().is_none());
}

#[test]
fn the_question_can_be_answered_itself() {
    let mut w = World::handed(None);
    // Clear, but for a line nobody found.
    w.answers(written(vec![BriefRow { evidence: vec![], ..row("payments", Verdict::Changes) }]));
    let d = w.asked().unwrap().clone();
    assert_eq!(d.question, "Only payments changes. Is the brief right?");
    assert_eq!(d.options[0].label, "Approve, Start in payments");
    let answer = |option: &str, note: Option<&str>| FactoryAction::Decide {
        decision: d.id.clone(),
        revision: d.revision,
        option: option.into(),
        note: note.map(Into::into),
    };
    w.you(answer("open", None)).unwrap();
    assert_eq!((w.is(), w.asked()), (BriefState::Waits, Some(&d)), "it decides nothing");
    let mut other = w.copy();
    other.you(answer("own", Some("Look at the receipts too"))).unwrap();
    assert_eq!((other.is(), other.writes()), (BriefState::Reading, 1));
    assert!(other.state.messages.iter().any(|m| m.text == "Look at the receipts too"));
    w.you(answer("approve", None)).unwrap();
    assert_eq!((w.is(), w.task().repository()), (BriefState::Approved, Some("payments")));
}

#[test]
fn what_the_person_corrected_is_kept_by_a_new_reading() {
    let mut w = World::handed(None);
    let rows =
        || vec![row("payments", Verdict::Changes), row(HOME, Verdict::Changes), needed("notify", Verdict::Unread)];
    w.answers(written(rows()));
    w.correct(HOME, BriefChange::Verdict { verdict: Verdict::NotAffected }).unwrap();
    w.correct("notify", BriefChange::Without).unwrap();
    assert!(w.correct("notify", BriefChange::Add).is_err(), "it is there");
    assert!(w.correct("payments", BriefChange::Without).is_err(), "nothing is open there");
    w.again(None).unwrap();
    assert_eq!(w.is(), BriefState::Reading);
    w.answers(written(rows()));
    let of = |id: &str| w.brief().rows.iter().find(|r| r.repository == id).unwrap();
    assert_eq!((of(HOME).verdict, of(HOME).by_you), (Verdict::NotAffected, true));
    assert!(of("notify").without);
    assert_eq!(w.is(), BriefState::Started, "what they said leaves nothing open");
}

#[test]
fn it_is_planned_again_until_something_was_committed() {
    let mut w = World::handed(None);
    w.answers(written(vec![row("payments", Verdict::Changes)]));
    w.start();
    assert!(w.task().workspace.path.is_some());
    let mut committed = w.copy();

    w.again(Some("payments")).unwrap();
    assert_eq!((w.is(), w.writes()), (BriefState::Reading, 1));
    let t = w.task();
    assert_eq!((t.card.state, t.holder(), t.repository()), (TaskState::Planned, None, None));
    assert_eq!(t.left.len(), 1, "what was written stays");
    assert!(t.ruled_out.contains("payments") && t.workspace.path.is_none());
    assert!(w.write(written(vec![row("payments", Verdict::Changes)])).is_err());
    w.answers(written(vec![row(HOME, Verdict::Changes)]));
    assert_eq!((w.is(), w.task().repository()), (BriefState::Started, None));

    let holder = committed.task().holder().unwrap().to_owned();
    let builder = member(&committed.state, &holder);
    committed
        .change(&builder, |c| {
            c.facts = Some(facts("c9", &["src/a.ts"]));
            apply(c, FactoryAction::Handover { task: 1, note: "Done".into(), tests: vec![], person: None })
        })
        .unwrap();
    let before = committed.state.clone();
    let said = committed.again(None).unwrap_err().message;
    assert_eq!(said, "Something was committed for CRT-840 already, so it stays in payments.");
    assert_eq!(committed.state, before);
}

#[test]
fn an_approval_is_taken_back() {
    let mut w = World::handed(None);
    w.answers(written(vec![BriefRow { evidence: vec![], ..row("payments", Verdict::Changes) }]));
    w.approve(&[]).unwrap();
    w.again(None).unwrap();
    assert_eq!((w.is(), w.writes(), w.task().repository()), (BriefState::Waits, 0, None));
    assert!(w.asked().is_some());
}

#[test]
fn without_a_brief_the_person_chooses() {
    let mut w = World::handed(None);
    w.end(EffectOutcome::Done);
    assert_eq!((w.is(), w.writes()), (BriefState::Reading, 1), "asked once more");
    w.end(EffectOutcome::Done);
    assert_eq!((w.is(), w.writes()), (BriefState::Failed, 0));
    assert_eq!(w.asked().unwrap().question, "The Architect could not place CRT-840.");
    assert_eq!(w.hold(), "Choose the repository of CRT-840.");
    let place = || FactoryAction::SetTaskRepository { task: 1, repository: "payments".into() };
    assert!(w.act(&lead(), place()).is_err(), "it is not the Lead's to place");
    w.you(place()).unwrap();
    assert!(w.task().brief.is_none() && w.asked().is_none());
    assert_eq!(w.task().repository(), Some("payments"));

    let mut w = World::handed(None);
    w.end(EffectOutcome::Failed { reason: "The team has no Architect.".into() });
    assert_eq!((w.is(), w.brief().trouble.as_deref()), (BriefState::Failed, Some("The team has no Architect.")));
    let d = w.asked().unwrap().clone();
    w.you(FactoryAction::Decide { decision: d.id, revision: d.revision, option: "again".into(), note: None }).unwrap();
    assert_eq!((w.is(), w.writes()), (BriefState::Reading, 1));
}

#[test]
fn a_repository_chosen_by_hand_is_what_the_brief_says() {
    let mut w = World::handed(None);
    w.answers(written(vec![row("payments", Verdict::Changes), row(HOME, Verdict::Changes)]));
    assert_eq!(w.asked().unwrap().question, "Two repositories change. Is the brief right?");
    w.you(FactoryAction::SetTaskRepository { task: 1, repository: HOME.into() }).unwrap();
    assert_eq!(w.is(), BriefState::Approved);
    assert_eq!(w.brief().changes().map(|r| r.repository.as_str()).collect::<Vec<_>>(), [HOME]);
    w.you(FactoryAction::UnplaceTask { task: 1 }).unwrap();
    assert_eq!(w.is(), BriefState::Waits);
}

#[test]
fn only_what_the_person_hands_over_without_a_repository_gets_one() {
    let mut w = World::new();
    w.act(&lead(), FactoryAction::AddTask { task: new_task("Tidy the receipts") }).unwrap();
    assert!(w.task().brief.is_none() && w.writes() == 0, "the Lead's own");
    let w = World::handed(Some("payments"));
    assert!(w.task().brief.is_none() && w.writes() == 0, "the person named it");

    let mut w = World::alone();
    w.ticket();
    w.hand(None);
    assert!(w.task().brief.is_none() && w.writes() == 0, "home alone");
    let mut w = World::new();
    w.state.network.iter_mut().filter(|n| !n.home).for_each(|n| n.commit = None);
    w.ticket();
    w.hand(None);
    assert!(w.task().brief.is_none() && w.writes() == 0, "nothing was read");
}

#[test]
fn a_restart_while_it_is_written_asks_once() {
    let mut w = World::handed(None);
    w.state = serde_json::from_str(&serde_json::to_string(&w.state).unwrap()).unwrap();
    w.effects[0].interrupted = true;
    w.change(&Actor::Host, |_| Ok(())).unwrap();
    assert_eq!((w.is(), w.writes()), (BriefState::Reading, 1));
    w.effects.clear();
    w.change(&Actor::Host, |_| Ok(())).unwrap();
    assert_eq!(w.writes(), 1, "asked again when it was lost");
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    assert_eq!(w.hold(), "The factory is paused.");
}

#[test]
fn taken_back_from_the_team_nobody_places_it() {
    let mut w = World::handed(None);
    w.answers(written(vec![row("payments", Verdict::Changes), row(HOME, Verdict::Changes)]));
    assert!(w.asked().is_some());
    w.you(FactoryAction::TakeFromTeam { task: 1 }).unwrap();
    assert!(w.task().is_mirror() && w.task().brief.is_none() && w.asked().is_none());
    assert!(!w.state.book.unplaced.contains(&1));
}

#[test]
fn several_repositories_are_parts_and_their_approval_is_taken_back() {
    let mut w = World::handed(None);
    w.answers(written(vec![row("payments", Verdict::Changes), row(HOME, Verdict::Changes)]));
    let d = w.asked().unwrap();
    assert_eq!(d.options[0].label, "Approve, Make 2 Sub-tasks");
    assert_eq!(d.why.as_deref(), Some("payments first, then home."));
    // Nobody begins, so that there is something to take back.
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    w.approve(&[]).unwrap();
    let parts = w.task().parts.clone();
    assert_eq!(parts.len(), 2);
    let tried = SubTaskTry { known: ["CRT-800".to_owned()].into(), ..SubTaskTry::default() };
    w.change(&Actor::Host, |c| {
        c.state.book.sub_task_tries.extend(parts.iter().map(|p| (*p, tried.clone())));
        sub_task_made(c, parts[0], "CRT-841");
        Ok(())
    })
    .unwrap();
    w.effects.retain(|e| e.kind != EffectKind::MakeSubTask);
    w.again(None).unwrap();
    // The answer about the second one was lost: the host is to look for it.
    let looks =
        |w: &World| w.effects.iter().filter(|e| e.kind == EffectKind::MakeSubTask).map(|e| e.task).collect::<Vec<_>>();
    assert_eq!(looks(&w), [Some(parts[1])]);
    assert_eq!((w.is(), w.task().parts.len()), (BriefState::Waits, 0));
    assert!(parts.iter().all(|p| w.state.tasks[p].is_aside()), "nothing is deleted here");
    let drops = |w: &World| {
        let of = |e: &Effect| match &e.kind {
            EffectKind::DropSubTask { key } => Some(key.clone()),
            _ => None,
        };
        w.effects.iter().filter_map(of).collect::<Vec<_>>()
    };
    assert_eq!(drops(&w), ["CRT-841"], "only what was made for them");
    // One that was on its way goes as well.
    w.change(&Actor::Host, |c| {
        sub_task_made(c, parts[1], "CRT-842");
        not_dropped(c, parts[0], "Jira did not let CRT-841 be deleted. Close it there.");
        Ok(())
    })
    .unwrap();
    assert_eq!(drops(&w), ["CRT-841", "CRT-842"]);
    let said = "Jira did not let CRT-841 be deleted. Close it there.";
    assert!(w.state.messages.iter().any(|m| m.task == Some(1) && m.text == said));
}

#[test]
fn a_sub_task_nobody_asked_for_is_not_the_factorys() {
    let mut w = World::handed(None);
    w.answers(written(vec![row("payments", Verdict::Changes), row(HOME, Verdict::Changes)]));
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    w.approve(&[]).unwrap();
    let parts = w.task().parts.clone();
    // The first was only linked, the second was there before anything was sent.
    let tried = SubTaskTry { known: ["CRT-842".to_owned()].into(), ..SubTaskTry::default() };
    w.change(&Actor::Host, |c| {
        c.state.book.sub_task_tries.insert(parts[1], tried);
        sub_task_made(c, parts[0], "CRT-841");
        sub_task_made(c, parts[1], "CRT-842");
        Ok(())
    })
    .unwrap();
    assert!(w.state.book.sub_tasks.is_empty() && w.state.book.sub_task_tries.is_empty());
    w.again(None).unwrap();
    assert!(!w.effects.iter().any(|e| matches!(e.kind, EffectKind::DropSubTask { .. })));
}

#[test]
fn what_a_part_will_say_is_in_the_brief_before_it_is_approved() {
    let mut w = World::handed(None);
    let own = BriefRow {
        title: Some("Add a refund endpoint".into()),
        goal: Some("### Context\nDeposits".into()),
        ..row("payments", Verdict::Changes)
    };
    w.answers(written(vec![own, row(HOME, Verdict::Changes)]));
    let said = |w: &World| -> Vec<_> { w.brief().changes().map(|r| (r.title.clone(), r.goal.clone())).collect() };
    let shown = said(&w);
    assert_eq!(shown[0], (Some("Add a refund endpoint".into()), Some("### Context\nDeposits".into())));
    // What the Architect left out is filled in now, not only when it is sent.
    assert_eq!(shown[1], (Some("Give a deposit back: home".into()), Some("Because of the deposit".into())));
    w.you(FactoryAction::Pause { reason: None }).unwrap();
    w.approve(&[]).unwrap();
    let of = |id: &u32| (Some(w.state.tasks[id].card.title.clone()), Some(w.state.tasks[id].goal.clone()));
    let made: Vec<_> = w.task().parts.iter().map(of).collect();
    assert_eq!((&made, &said(&w)), (&shown, &shown));
}

/// The tickets of `briefs` wait with one open question each, the Lead asks `questions` more, and one more
/// ticket is handed over where the team works. Answers the state and the number of that ticket.
fn one_more_ticket(briefs: u32, questions: u32) -> (World, u32) {
    let mut w = World::new();
    w.tickets(briefs + 1);
    let hand = |w: &mut World, task: u32, repository: Option<&str>| {
        w.you(FactoryAction::HandToTeam { task, repository: repository.map(Into::into) }).unwrap();
        let revision = w.state.tasks[&task].card.revision;
        let change = TaskChange { checks: Some(new_task("x").checks), ..TaskChange::default() };
        w.act(&lead(), FactoryAction::EditTask { task, revision, change }).unwrap();
    };
    for task in 1..=briefs {
        hand(&mut w, task, None);
        let brief = NewBrief {
            questions: vec![question("q1", "Also for old ones?")],
            ..written(vec![row("payments", Verdict::Changes)])
        };
        w.change(&Actor::Host, |c| apply(c, FactoryAction::WriteBrief { task, brief })).unwrap();
        w.end(EffectOutcome::Done);
    }
    for n in 0..questions {
        let decision = NewDecision {
            kind: DecisionKind::Protected,
            task: None,
            question: format!("Question {n}?"),
            recommendation: None,
            why: None,
            impact: vec![],
            options: vec![decide::option("a", "A", "", true), decide::option("b", "B", "", false)],
            diff: None,
            blocks: vec![],
        };
        w.act(&lead(), FactoryAction::AskPerson { decision }).unwrap();
    }
    assert_eq!(w.state.waiting().count() as u32, briefs + questions);
    hand(&mut w, briefs + 1, Some("payments"));
    (w, briefs + 1)
}

#[test]
fn a_brief_that_waits_holds_up_its_own_ticket_only() {
    for (briefs, questions, starts) in [(3, 0, true), (2, 2, true), (0, 3, false), (1, 3, false)] {
        let (w, task) = one_more_ticket(briefs, questions);
        let is = w.state.tasks[&task].card.state;
        assert_eq!(is == TaskState::Building, starts, "{briefs} briefs, {questions} questions: {is:?}");
        for held in 1..=briefs {
            assert_eq!(w.state.tasks[&held].card.state, TaskState::Planned);
        }
        // The board says the same as the engine does.
        let held = crate::engine::view::snapshot(&w.state, crate::kinds::built_in().remove(0), here(), w.now)
            .columns
            .into_iter()
            .find(|c| c.state == TaskState::Building)
            .unwrap()
            .held;
        assert_eq!(held.is_none(), starts, "{held:?}");
        if let Some(held) = held {
            assert!(held.ends_with("Nothing new starts while three decisions wait."), "{held}");
        }
    }
}
