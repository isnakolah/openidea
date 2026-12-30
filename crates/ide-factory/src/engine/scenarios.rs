//! Many members at different tasks, the person in between, and a host that takes its time.
//!
//! [`Game`] is the engine beside a host whose steps begin and end one by one, as they do outside:
//! a step may end long after the board has moved on. [`assert_invariants`] holds after every
//! single one of them. [`random_games_keep_the_rules`] plays games nobody thought of; a failing
//! one is printed with its seed and with the fewest steps that still fail.

use super::tests::{Dice, anything, check, facts, landing, lead, member, new_task, project, proof};
use super::*;
use crate::change::{CandidateFacts, KeptProof};
use crate::state::{PullRequestReading, ReviewCheckout, ReviewComment, ReviewUpdate};
use ide_core::error::ErrorKind;
use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

/// One factory, its host and the time.
#[derive(Clone)]
struct Game {
    state: State,
    /// The record before the last change, and what that change was.
    before: State,
    what: String,
    /// The one task it was about, when there is one.
    about: Option<u32>,
    now: f64,
    /// Open effects, also those the host has in hand ([`Effect::started_ms`]).
    effects: Vec<Effect>,
    /// What the last change asked of the host.
    caused: Vec<(Option<u32>, EffectKind)>,
    proof: HashMap<String, KeptProof>,
    count: u32,
    /// The ticket the host read for the next change.
    ticket: Option<Ticket>,
    /// Who has a running turn, and on which task and lease.
    running: BTreeMap<String, (u32, u32)>,
    /// Commits that really are on the branch.
    merged: BTreeSet<String>,
}

impl Game {
    fn new(builders: u32, testers: u32) -> Self {
        let mut state = project(builders, testers);
        state.team = crate::setup::default_team()
            .into_iter()
            .filter(|r| r.role <= Role::Tester || r.role == Role::Reviewer)
            .collect();
        for r in &mut state.team {
            r.count = match r.role {
                Role::Builder => builders,
                Role::Tester => testers,
                _ => 1,
            };
        }
        state.members = members_of(&state.team, &state.limits);
        Self {
            before: state.clone(),
            state,
            what: "new".into(),
            about: None,
            now: 1e12,
            effects: vec![],
            caused: vec![],
            proof: HashMap::new(),
            count: 0,
            ticket: None,
            running: BTreeMap::new(),
            merged: BTreeSet::new(),
        }
    }

    /// Finished work goes out as pull requests.
    fn by_pull_request(builders: u32, testers: u32) -> Self {
        let mut g = Self::new(builders, testers);
        g.state.delegation.landing = LandingMode::PullRequest { target: None };
        g
    }

    /// One change as [`crate::Factory`] makes it, then every rule.
    fn change<R>(
        &mut self,
        actor: &Actor,
        what: &str,
        facts: Option<CandidateFacts>,
        f: impl FnOnce(&mut Change<'_>) -> IdeResult<R>,
    ) -> IdeResult<R> {
        self.now += 1000.0;
        let mut after = self.state.clone();
        after.alive_ms = self.now;
        let mut c = Change::new(&mut after, actor, self.now);
        c.proof = Arc::new(self.proof.clone());
        c.open.clone_from(&self.effects);
        c.facts = facts;
        c.ticket = self.ticket.take();
        let result = f(&mut c)?;
        let about = c.task;
        settle(&mut c);
        let (effects, dropped) = (std::mem::take(&mut c.effects), std::mem::take(&mut c.dropped));
        self.effects.retain(|e| !(dropped.contains(&e.id) && e.started_ms.is_none()));
        self.caused.clone_from(&effects);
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
        for (id, record) in &mut after.tasks {
            if let Some(before) = self.state.tasks.get(id) {
                let differs = crate::factory::differs(before, record);
                record.card.revision = before.card.revision + u32::from(differs);
            }
        }
        after.revision += 1;
        self.before = std::mem::replace(&mut self.state, after);
        self.what = what.into();
        let kind = what.split([' ', '{']).take(4).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
        REACHED.with_borrow_mut(|r| *r.entry(kind).or_default() += 1);
        self.about = about;
        assert_invariants(self);
        Ok(result)
    }

    fn host(&mut self, what: &str, f: impl FnOnce(&mut Change<'_>)) {
        self.change(&Actor::Host, what, None, |c| {
            f(c);
            Ok(())
        })
        .unwrap();
    }

    fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<Option<String>> {
        policy::check(&self.state, actor, &action)?;
        let what = name_of(&action);
        self.change(actor, &what, None, |c| {
            apply(c, action)?;
            Ok(c.made.clone())
        })
    }

    fn you(&mut self, action: FactoryAction) -> IdeResult<Option<String>> {
        self.act(&Actor::Person, action)
    }

    fn by(&mut self, name: &str, action: FactoryAction) -> IdeResult<Option<String>> {
        let actor = member(&self.state, name);
        self.act(&actor, action)
    }

    fn add(&mut self, title: &str) -> u32 {
        self.add_task(new_task(title))
    }

    fn add_task(&mut self, task: NewTask) -> u32 {
        // During a pause only the person adds one.
        let action = FactoryAction::AddTask { task };
        let made = if self.state.paused { self.you(action) } else { self.by("Lead", action) };
        made.unwrap().unwrap().parse().unwrap()
    }

    fn task(&self, id: u32) -> &TaskRecord {
        &self.state.tasks[&id]
    }

    fn is(&self, id: u32) -> TaskState {
        self.task(id).card.state
    }

    fn holder(&self, id: u32) -> Option<&str> {
        self.task(id).holder()
    }

    fn questions(&self, id: u32) -> Vec<Decision> {
        self.state.waiting().filter(|d| d.task == Some(id)).cloned().collect()
    }

    fn question(&self, id: u32) -> Decision {
        let mut all = self.questions(id);
        assert_eq!(all.len(), 1, "#{id} should ask one question: {all:?}");
        all.remove(0)
    }

    fn answer(&mut self, d: &Decision, option: &str) -> IdeResult<Option<String>> {
        self.you(decide(d, option))
    }

    // The host

    /// The host takes the first waiting effect like this in hand.
    fn begin(&mut self, like: impl Fn(&Effect) -> bool) -> Option<Effect> {
        let now = self.now;
        let e = self.effects.iter_mut().find(|e| e.started_ms.is_none() && like(e))?;
        e.started_ms = Some(now);
        e.attempts += 1;
        Some(e.clone())
    }

    /// How [`crate::Factory::finish_effect`] takes in the end of an effect.
    fn end(&mut self, effect: &Effect, outcome: EffectOutcome) {
        let Some(at) = self.effects.iter().position(|e| e.id == effect.id) else { return };
        let effect = self.effects[at].clone();
        if let EffectOutcome::Integrated { landing } = &outcome {
            self.merged.insert(landing.commit.clone());
        }
        let failed = matches!(outcome, EffectOutcome::Failed { .. });
        let again = failed && effect.attempts < crate::factory::tries(&effect.kind);
        let what = format!("end of {:?} for {:?}: {outcome:?}", effect.kind, effect.task);
        // What happened outside is so whatever the record makes of it.
        let started = matches!(outcome, EffectOutcome::Started { .. });
        if let (EffectKind::StartWork { member }, true, Some(task)) = (&effect.kind, started, effect.task)
            && let Some(l) = self.state.tasks.get(&task).and_then(|t| t.lease.as_ref()).filter(|l| l.member == *member)
        {
            self.running.insert(member.clone(), (task, l.generation));
        }
        if effect.kind == EffectKind::ResumeAll && !failed {
            self.everybody_runs();
        }
        let taken = self.change(&Actor::Host, &what, None, |c| {
            super::outcome(c, &effect, outcome, failed && !again)?;
            c.task = c.task.or(effect.task);
            Ok(())
        });
        match taken {
            Ok(()) => {}
            Err(e) if matches!(e.kind, ErrorKind::NotFound | ErrorKind::InvalidInput | ErrorKind::OutOfSync) => {}
            Err(e) => panic!("{what} can't be recorded: {}", e.message),
        }
        if again {
            for e in self.effects.iter_mut().filter(|e| e.id == effect.id) {
                e.started_ms = None;
                e.interrupted = true;
            }
        } else {
            self.effects.retain(|e| e.id != effect.id);
        }
        assert_invariants(self);
    }

    fn everybody_runs(&mut self) {
        for m in self.state.members.iter().filter(|m| m.state != MemberState::Gone) {
            if let Some(t) = m.task
                && let Some(l) = self.state.tasks[&t].lease.as_ref().filter(|l| l.member == m.name)
            {
                self.running.insert(m.name.clone(), (t, l.generation));
            }
        }
    }

    /// How a step goes when nothing is in its way.
    fn done(&mut self, effect: &Effect) -> EffectOutcome {
        self.count += 1;
        let n = self.count;
        let wanted = |member: &String| {
            !self.state.paused
                && effect.task.and_then(|t| self.state.tasks.get(&t)).is_some_and(|t| t.holder() == Some(member))
        };
        match &effect.kind {
            // The host looks once more before it starts anybody.
            EffectKind::StartWork { member } if !wanted(member) => EffectOutcome::Done,
            EffectKind::StartWork { member } => EffectOutcome::Started {
                member: member.clone(),
                session: format!("s{n}"),
                worktree: None,
                branch: None,
            },
            EffectKind::Integrate { .. } => {
                EffectOutcome::Integrated { landing: landing(&format!("landed{n}"), self.now) }
            }
            EffectKind::RestoreVersion { .. } => EffectOutcome::Restored { commit: format!("back{n}") },
            EffectKind::DescribePullRequest { .. } => EffectOutcome::Described { diff: format!("+++ b/src/{n}.ts\n") },
            EffectKind::OpenPullRequest { candidate } => {
                EffectOutcome::PullRequestOpened { pull_request: pull_request(1000 + n, candidate), note: None }
            }
            EffectKind::PushUpdate { .. } => EffectOutcome::Pushed { commit: format!("pushed{n}") },
            EffectKind::FindTicket { keys } => EffectOutcome::TicketFound { ticket: ticket(&keys[0]) },
            EffectKind::PrepareReview { .. } => EffectOutcome::ReviewPrepared {
                reading: Box::new(reading(PullRequestState::Open)),
                checkout: ReviewCheckout {
                    workspace: Workspace {
                        state: WorkspaceState::Ready,
                        path: Some(ide_core::IpcPath("/copies/pr".into())),
                        branch: Some("feature/theirs".into()),
                        note: None,
                        running: None,
                        on: None,
                    },
                    base: None,
                    files: 1,
                    added: 1,
                    removed: 0,
                },
            },
            EffectKind::SendReview => EffectOutcome::ReviewSent { reading: Box::new(reading(PullRequestState::Open)) },
            EffectKind::PrepareTry { .. } => {
                EffectOutcome::Prepared { folder: ide_core::IpcPath("/copies/try".into()) }
            }
            EffectKind::DropWork => {
                EffectOutcome::WorkDropped { tip: Some(format!("tip{n}")), saved: Some(format!("saved{n}")) }
            }
            EffectKind::BringWorkBack => EffectOutcome::Workspace {
                workspace: Workspace {
                    state: WorkspaceState::Ready,
                    path: Some(ide_core::IpcPath("/copies/back".into())),
                    branch: Some("factory/back".into()),
                    note: None,
                    running: None,
                    on: None,
                },
            },
            EffectKind::PrepareRepository { repository } => EffectOutcome::RepositoryReady {
                repository: repository.clone(),
                root: ide_core::IpcPath(format!("/copies/{repository}").into()),
                cloned: true,
                tried: Vec::new(),
            },
            _ => EffectOutcome::Done,
        }
    }

    /// The host does everything it was asked, except landing and what is `kept`.
    fn work_off(&mut self, kept: impl Fn(&Effect) -> bool) {
        while let Some(e) = self.begin(|e| !kept(e)) {
            let how = self.done(&e);
            self.end(&e, how);
        }
    }

    fn start_all(&mut self) {
        self.work_off(|e| {
            matches!(
                e.kind,
                EffectKind::Integrate { .. }
                    | EffectKind::OpenPullRequest { .. }
                    | EffectKind::PushUpdate { .. }
                    | EffectKind::RestoreVersion { .. }
            )
        });
    }

    fn land(&mut self, id: u32) {
        let e = self.begin(|e| e.task == Some(id) && is_merge(e)).expect("nothing of it is merged");
        let how = self.done(&e);
        self.end(&e, how);
    }

    /// What is on its way to the pull request gets there.
    fn goes_out(&mut self) {
        let out = |e: &Effect| matches!(e.kind, EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. });
        let e = self.begin(out).expect("nothing goes out");
        let how = self.done(&e);
        self.end(&e, how);
    }

    fn fail_for_good(&mut self, effect: &Effect) {
        for e in self.effects.iter_mut().filter(|e| e.id == effect.id) {
            e.attempts = crate::factory::tries(&e.kind);
        }
        self.end(effect, EffectOutcome::Failed { reason: "No network".into() });
    }

    /// The process dies and another one takes over.
    fn crash(&mut self, closed: bool) {
        for e in self.effects.iter_mut().filter(|e| e.started_ms.is_some()) {
            e.started_ms = None;
            e.interrupted = true;
        }
        self.running.clear();
        self.host("resume", |c| resume(c, closed));
    }

    fn tick(&mut self, later: f64) {
        self.now += later;
        self.host("tick", tick);
    }

    // Members

    fn hand_over(&mut self, id: u32, files: &[&str]) -> IdeResult<()> {
        let name = self.holder(id).expect("nobody builds it").to_owned();
        self.hand_over_as(&name, id, files)
    }

    fn hand_over_as(&mut self, name: &str, id: u32, files: &[&str]) -> IdeResult<()> {
        self.count += 1;
        let facts = facts(&format!("commit{}", self.count), files);
        let actor = member(&self.state, name);
        let action = FactoryAction::Handover { task: id, note: String::new(), tests: vec![], person: None };
        policy::check(&self.state, &actor, &action)?;
        self.change(&actor, "handover", Some(facts), |c| apply(c, action))
    }

    fn results(&mut self, id: u32, failed: &[usize]) -> FactoryAction {
        self.count += 1;
        self.now += 1000.0;
        let digest = format!("d{}", self.count);
        self.proof.insert(digest.clone(), KeptProof { mime: "text/plain".into(), bytes: 1.0, at_ms: self.now });
        let task = self.task(id);
        let results = task.checks.iter().enumerate().map(|(i, k)| CheckResult {
            check: k.id.clone(),
            state: if failed.contains(&i) { CheckState::Failed } else { CheckState::Passed },
            note: failed.contains(&i).then(|| "It broke".into()),
            expected: None,
            proof: vec![proof(&digest)],
            cause: None,
        });
        FactoryAction::Report {
            task: id,
            candidate: task.candidate().expect("nothing is built").letter.clone(),
            results: results.collect(),
            note: String::new(),
            defects: vec![],
        }
    }

    fn report(&mut self, id: u32, failed: &[usize]) -> IdeResult<()> {
        let name = self.holder(id).expect("nobody tests it").to_owned();
        let action = self.results(id, failed);
        self.by(&name, action).map(drop)
    }

    /// Built and with a Tester.
    fn built(&mut self, id: u32) {
        self.start_all();
        self.hand_over(id, &["src/a.ts"]).unwrap();
        self.start_all();
    }

    /// Built, tested and waiting to be merged or for the person.
    fn passed(&mut self, id: u32) {
        self.built(id);
        self.report(id, &[]).unwrap();
        self.start_all();
    }

    fn finish(&mut self, id: u32) {
        self.passed(id);
        self.land(id);
        self.start_all();
    }

    // Outside

    fn jira(&mut self, tickets: Vec<mirror::MirroredTicket>) {
        self.change(&Actor::Host, "jira", None, |c| mirror::sync(c, tickets)).unwrap();
    }

    fn of_ticket(&self, key: &str) -> u32 {
        let of = |t: &&TaskRecord| {
            t.card.mirror.as_ref().is_some_and(|m| m.key == key) || t.card.ticket.as_deref() == Some(key)
        };
        self.state.tasks.values().find(of).expect("no card for it").card.id
    }

    /// The Lead found the ticket of a task, or that there is none.
    fn finds_ticket(&mut self, task: u32, found: bool) -> IdeResult<Option<String>> {
        let why = "It is about the same table".to_owned();
        if !found {
            return self.by("Lead", FactoryAction::NoTicket { task, why });
        }
        let key = format!("ORD-{}", 700 + task);
        self.ticket = Some(ticket(&key));
        let done = self.by("Lead", FactoryAction::LinkTicket { task, ticket: key, why });
        self.ticket = None;
        done
    }

    fn review_seen(&mut self, id: u32, update: ReviewUpdate) {
        self.change(&Actor::Host, "pull request", None, |c| {
            super::review_seen(c, id, update)?;
            c.task = Some(id);
            Ok(())
        })
        .unwrap();
    }

    fn snapshot(&self) -> FactorySnapshot {
        snapshot(&self.state, self.now)
    }

    /// The Lead has read everything and answers it.
    fn lead_reads(&mut self) {
        for id in open_deliveries(&self.state, "Lead") {
            let _ = self.by("Lead", FactoryAction::PickUp { delivery: id.clone() });
            let of = |m: &&Message| m.deliveries.iter().any(|d| d.id == id && talk::is_open(d.state));
            let Some((reply_to, task)) = self.state.messages.iter().find(of).map(|m| (Some(m.id.clone()), m.task))
            else {
                continue;
            };
            let answer = FactoryAction::Post { task, text: "Done.".into(), reply_to, proof: vec![], pin: None };
            let _ = self.by("Lead", answer);
        }
    }
}

fn open_deliveries(state: &State, member: &str) -> Vec<String> {
    let all = state.messages.iter().flat_map(|m| &m.deliveries);
    all.filter(|d| d.member.as_deref() == Some(member) && talk::is_open(d.state)).map(|d| d.id.clone()).collect()
}

fn snapshot(state: &State, now: f64) -> FactorySnapshot {
    let host = FactoryHost {
        kind: HostKind::ThisComputer,
        name: "here".into(),
        connected: true,
        as_of_ms: 0.0,
        enforces_limits: false,
        note: None,
        uncontained: None,
        machine: None,
    };
    view::snapshot(state, crate::kinds::built_in().remove(0), host, now)
}

fn name_of(action: &FactoryAction) -> String {
    let value = serde_json::to_value(action).unwrap();
    value["type"].as_str().unwrap().to_owned()
}

fn is_merge(e: &Effect) -> bool {
    matches!(e.kind, EffectKind::Integrate { .. })
}

fn is_start(e: &Effect) -> bool {
    matches!(e.kind, EffectKind::StartWork { .. })
}

fn decide(d: &Decision, option: &str) -> FactoryAction {
    let note = matches!(option, "own" | "changes").then(|| "Rounder corners".to_owned());
    FactoryAction::Decide { decision: d.id.clone(), revision: d.revision, option: option.into(), note }
}

fn aside(task: u32) -> FactoryAction {
    FactoryAction::SetAside { task, reason: "Later".into() }
}

fn say(task: u32, text: &str) -> FactoryAction {
    FactoryAction::Post { task: Some(task), text: text.into(), reply_to: None, proof: vec![], pin: None }
}

fn access(task: u32, target: &str) -> FactoryAction {
    FactoryAction::AskAccess { task, action: "Edit".into(), target: target.into(), why: "The flow changes".into() }
}

fn ticket(key: &str) -> Ticket {
    Ticket { key: key.into(), title: "Store the round table".into(), kind: Some("Story".into()), url: None }
}

fn pull_request(id: u32, candidate: &str) -> PullRequest {
    PullRequest {
        provider: "azureDevOps".into(),
        id,
        url: None,
        title: "Round table".into(),
        source: "feature/ours".into(),
        target: "main".into(),
        state: PullRequestState::Open,
        approvals: 0,
        rejections: 0,
        checks: None,
        threads: 0,
        candidate: candidate.into(),
        pushed: format!("commit-{id}"),
        merge_commit: None,
        opened_ms: 0.0,
        checked_ms: None,
        required: None,
        build: None,
        build_url: None,
        repository: None,
    }
}

fn update(state: PullRequestState, comments: &[u32]) -> ReviewUpdate {
    let comment = |thread: &u32| ReviewComment {
        thread: *thread,
        author: "Noor Bakr".into(),
        text: format!("Please rename {thread}"),
        place: Some("src/a.ts:12".into()),
    };
    ReviewUpdate {
        state,
        approvals: 1,
        rejections: 0,
        checks: None,
        threads: comments.len() as u32,
        comments: comments.iter().map(comment).collect(),
        merge_commit: None,
        note: None,
        conflict: None,
        required: None,
        build: None,
        build_url: None,
    }
}

fn reading(state: PullRequestState) -> PullRequestReading {
    PullRequestReading {
        url: "https://example.test/pr".into(),
        title: "Show allergens".into(),
        author: "Noor Bakr".into(),
        description: String::new(),
        source: "feature/theirs".into(),
        target: "main".into(),
        commit: Some("c1".into()),
        state,
        ticket: None,
        ticket_status: None,
        reviewers: vec![],
        approvals_needed: 1,
        build: None,
        work_item: None,
        threads: vec![],
    }
}

fn mirrored(key: &str, status: &str, state: TaskState) -> mirror::MirroredTicket {
    mirror::MirroredTicket {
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

/// Gives the task a sorted hand-over: one commit with two files, and three files that were left out
/// for different reasons, none of which waits for the person.
pub(crate) fn with_sheet(state: &mut State, task: u32) {
    let file = |path: &str, state: CommitFileState, added: u32, removed: u32| SheetFile {
        path: path.into(),
        from: None,
        state,
        added,
        removed,
    };
    let left = |file: SheetFile, reason: LeftReason, why: &str, by: Option<&str>, can_discard: bool| LeftFile {
        file,
        reason,
        why: why.into(),
        by: by.map(Into::into),
        secrets: vec![],
        decision: None,
        can_discard,
        moved_to: None,
    };
    let record = state.tasks.get_mut(&task).unwrap();
    let candidate = record.candidate();
    record.sheet = Some(CommitSheet {
        state: CommitState::Ready,
        candidate: candidate.map(|k| k.letter.clone()),
        commits: vec![SheetCommit {
            commit: candidate.map_or_else(|| "commit".into(), |k| k.commit.clone()),
            subject: "Refuse orders once the shop has closed".into(),
            body: None,
            files: vec![
                file("src/Orders/OrderService.cs", CommitFileState::Modified, 12, 3),
                file("tests/Orders.Tests/OrderServiceShould.cs", CommitFileState::Added, 40, 0),
            ],
            pushed: false,
        }],
        left: vec![
            left(
                file("tmp/refused-order.png", CommitFileState::Added, 0, 0),
                LeftReason::Made,
                "A picture of a trial",
                Some("Builder-1"),
                true,
            ),
            left(
                file("src/Orders/OrderMapper.cs", CommitFileState::Modified, 8, 8),
                LeftReason::NotPartOfTask,
                "Only reformatted",
                Some("Builder-1"),
                true,
            ),
            left(
                file("src/Orders/Shop.cs", CommitFileState::Modified, 1, 1),
                LeftReason::Yours,
                "You changed it yourself",
                None,
                false,
            ),
        ],
        sorting: vec![],
        adding: vec![],
        decision: None,
        note: None,
        undo: None,
        pushed: false,
        at_ms: record.card.since_ms,
    });
}

// ---------------------------------------------------------------------------------------------
// What always holds

macro_rules! rule {
    ($holds:expr, $($said:tt)+) => {
        let holds: bool = $holds;
        if !holds {
            return Err(format!($($said)+));
        }
    };
}

/// Every rule of the board, for the record as it is and for the step that led to it.
#[track_caller]
fn assert_invariants(g: &Game) {
    check(&g.state);
    let broken = columns(g)
        .and_then(|()| members(g))
        .and_then(|()| questions(g))
        .and_then(|()| requests(g))
        .and_then(|()| starts(g))
        .and_then(|()| steps(g))
        .and_then(|()| reloaded(g));
    if let Err(why) = broken {
        panic!("after “{}”: {why}", g.what);
    }
}

fn at_work(state: &State) -> usize {
    let builds =
        |t: &&TaskRecord| t.card.state == TaskState::Building && !work::is_held(t) && !t.is_aside() && !t.is_mirror();
    state.tasks.values().filter(builds).count()
}

fn at_test(state: &State) -> usize {
    state.tasks.values().filter(|t| t.card.state == TaskState::Testing && t.lease.is_some()).count()
}

/// A task is in one column or set aside, and what is not worked on is nobody's.
fn columns(g: &Game) -> Result<(), String> {
    let shown = g.snapshot();
    let mut seen = BTreeSet::new();
    for card in shown.cards.iter().chain(&shown.set_aside) {
        rule!(seen.insert(card.id), "#{} is on the board twice", card.id);
        rule!(card.state == g.is(card.id), "#{} is shown in another column than it is in", card.id);
    }
    rule!(seen.len() == g.state.tasks.len(), "a task is nowhere on the board");
    for t in g.state.tasks.values() {
        let id = t.card.id;
        let on_it = g.state.members.iter().any(|m| m.task == Some(id));
        if t.is_aside() || t.card.state == TaskState::Done || t.is_mirror() {
            rule!(t.lease.is_none() && !on_it, "#{id} is set aside, done or a ticket and somebody has it");
            let waits = g.effects.iter().find(|e| {
                e.task == Some(id)
                    && e.started_ms.is_none()
                    && !e.interrupted
                    && (is_start(e)
                        || is_merge(e)
                        || matches!(e.kind, EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. }))
            });
            rule!(waits.is_none(), "#{id} is over or set aside and the host still gets {:?}", waits.unwrap().kind);
        }
        // A result that passed is on its way, or somebody was asked.
        let passed = t.candidate().is_some_and(|k| k.state == CandidateState::Passed);
        if t.card.state == TaskState::Testing && passed && !t.is_aside() && !t.is_mirror() {
            let on_its_way = g.effects.iter().any(|e| {
                e.task == Some(id)
                    && (is_merge(e)
                        || matches!(e.kind, EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. }))
            });
            // The end of the step that is being recorded right now is taken off after it.
            rule!(on_its_way, "#{id} passed and nothing merges it");
        }
        if t.card.state == TaskState::Review && !t.is_mirror() && !t.is_aside() && !t.is_review() {
            rule!(
                t.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Open),
                "#{id} waits for a review of nothing"
            );
        }
    }
    Ok(())
}

/// A member has one task at a time, a task one member, and whoever has one was started.
fn members(g: &Game) -> Result<(), String> {
    let mut names = BTreeSet::new();
    for m in &g.state.members {
        rule!(names.insert(&m.name), "two members are called {}", m.name);
        if g.state.paused && m.role != Role::Lead {
            let still = matches!(m.state, MemberState::Paused | MemberState::Gone | MemberState::NotAnswering);
            rule!(still, "{} is {:?} while the factory is paused", m.name, m.state);
        }
        let Some(id) = m.task else { continue };
        let t = g.task(id);
        let Some(lease) = &t.lease else { return Err(format!("{} works on #{id} without holding it", m.name)) };
        rule!(lease.member == m.name, "{} works on #{id}, which is {}'s", m.name, lease.member);
        let role = if t.card.state == TaskState::Testing { Role::Tester } else { Role::Builder };
        rule!(m.role == role || m.role == Role::Specialist, "a {:?} has #{id} in {:?}", m.role, t.card.state);
        let started = g.running.get(&m.name) == Some(&(id, lease.generation));
        let starts = g.effects.iter().any(|e| {
            e.kind == EffectKind::ResumeAll
                || e.task == Some(id) && e.kind == EffectKind::StartWork { member: m.name.clone() }
                || matches!(&e.kind, EffectKind::Wake { member, .. } if *member == m.name)
        });
        // Whoever waits for the Lead's word is woken by it.
        rule!(g.state.paused || started || starts || work::is_held(t), "{} has #{id} and nobody starts it", m.name);
    }
    for t in g.state.tasks.values() {
        let Some(name) = t.holder() else { continue };
        let there = g.state.member(name).is_some_and(|m| m.state != MemberState::Gone);
        rule!(there, "#{} is held by {name}, who is gone", t.card.id);
    }
    Ok(())
}

/// Every number of open questions counts the same ones, and each still has a point.
fn questions(g: &Game) -> Result<(), String> {
    let shown = g.snapshot();
    let open: Vec<&Decision> = shown.decisions.iter().filter(|d| d.state == DecisionState::Waiting).collect();
    rule!(open.len() == g.state.waiting().count(), "the window counts other questions than there are");
    let mut ids = BTreeSet::new();
    for d in &g.state.decisions {
        rule!(ids.insert(&d.id), "two questions are called {}", d.id);
        rule!(
            (d.state == DecisionState::Answered) == d.answer.is_some(),
            "“{}” is {:?} with the answer {:?}",
            d.question,
            d.state,
            d.answer
        );
    }
    for d in open {
        let Some(task) = d.task else { continue };
        let t = g.task(task);
        // Asked about something finished or put aside is fine; left over from before is not.
        if let Some(done) = t.done_ms.filter(|_| t.card.state == TaskState::Done) {
            rule!(
                d.asked_ms >= done || d.kind == DecisionKind::Publish,
                "#{task} is done and still asks “{}”",
                d.question
            );
        }
        if let Some(hold) = t.card.hold.as_ref().filter(|_| t.is_aside()) {
            rule!(d.asked_ms >= hold.since_ms, "#{task} is set aside and still asks “{}”", d.question);
        }
    }
    for t in g.state.tasks.values().filter(|t| t.card.state == TaskState::NeedsYou && !t.is_aside() && !t.is_mirror()) {
        let publishes = t.card.hold.as_ref().is_some_and(|h| h.text.starts_with("You said yes. Publishing"));
        let asks = g.state.waiting().any(|d| d.task == Some(t.card.id));
        rule!(asks || publishes, "#{} waits for the person and asks nothing", t.card.id);
    }
    for r in &g.state.grants {
        let question = decide::grant_decision(&r.id);
        let asked = g.state.waiting().any(|d| d.id == question);
        rule!(
            // One that is set aside asks again when it is taken back.
            asked == (r.state == GrantState::Escalated && !g.task(r.task).is_aside()),
            "the request to {} {} in #{} is {:?} and its question {}",
            r.action,
            r.target,
            r.task,
            r.state,
            if asked { "waits" } else { "does not wait" }
        );
        if g.is(r.task) == TaskState::Done {
            rule!(
                !matches!(r.state, GrantState::Active | GrantState::Waiting)
                    || g.task(r.task).done_ms.is_some_and(|d| r.asked_ms >= d),
                "#{} is done and access to {} is still {:?}",
                r.task,
                r.target,
                r.state
            );
        }
    }
    Ok(())
}

/// Nobody is kept at work by a task somebody else has, or nobody.
fn requests(g: &Game) -> Result<(), String> {
    for m in g.state.messages.iter().filter(|m| m.author == "Factory" && m.kind == MessageKind::Handoff) {
        let Some(t) = m.task.map(|t| g.task(t)).filter(|t| !t.is_review()) else { continue };
        for d in m.deliveries.iter().filter(|d| d.state == DeliveryState::PickedUp) {
            let has = d.member.as_deref() == t.holder();
            rule!(has, "{:?} still has the request for #{}, which is {:?}'s", d.member, t.card.id, t.holder());
        }
    }
    Ok(())
}

/// Nothing new begins while paused or past a limit.
fn starts(g: &Game) -> Result<(), String> {
    let (before, after) = (&g.before, &g.state);
    let began: Vec<u32> = after
        .tasks
        .values()
        .filter(|t| t.card.state == TaskState::Building && !t.is_mirror())
        .filter(|t| before.tasks.get(&t.card.id).is_none_or(|b| b.card.state == TaskState::Planned && !b.is_mirror()))
        .map(|t| t.card.id)
        .collect();
    if after.paused {
        rule!(began.is_empty(), "#{began:?} began while paused");
        let started = g.caused.iter().find(|(_, k)| matches!(k, EffectKind::StartWork { .. }));
        rule!(started.is_none(), "{:?} while paused", started.unwrap());
    }
    if !began.is_empty() {
        let (now, most) = (at_work(after), after.limits.builders as usize);
        rule!(now <= most, "#{began:?} began: {now} tasks are built and {most} may be");
        let waiting = policy::holding_starts(before).min(policy::holding_starts(after));
        rule!(waiting < policy::MAX_WAITING, "#{began:?} began while {waiting} questions wait");
        rule!(limits::stop(after).is_none(), "#{began:?} began past a limit");
        for id in &began {
            let open = after.tasks[id].card.after.iter().find(|a| after.tasks[a].card.state != TaskState::Done);
            rule!(open.is_none(), "#{id} began before #{}", open.unwrap());
            let at = after.tasks[id].repository();
            let works = at.is_none_or(|at| after.repository(Some(at)).is_some_and(|r| r.work == RepositoryWork::Works));
            rule!(works && !after.book.unplaced.contains(id), "#{id} began in {at:?}, where nobody may work");
            let builds = |t: &&TaskRecord| t.card.state == TaskState::Building && !work::is_held(t) && !t.is_mirror();
            let there = after.tasks.values().filter(builds).filter(|t| !t.is_aside() && t.repository() == at).count();
            let most = after.terms(at).builders as usize;
            rule!(there <= most, "#{id} began in {at:?}: {there} tasks are built there and {most} may be");
        }
    }
    let seated = after.tasks.values().filter(|t| t.card.state == TaskState::Testing).filter_map(|t| {
        let was = before.tasks.get(&t.card.id).and_then(|b| b.lease.as_ref()).map(|l| l.generation);
        t.lease.as_ref().filter(|l| Some(l.generation) != was).map(|_| t.card.id)
    });
    let seated: Vec<u32> = seated.collect();
    if !seated.is_empty() && at_test(after) > at_test(before) {
        let (now, most) = (at_test(after), after.limits.testers.max(1) as usize);
        rule!(now <= most, "#{seated:?} went to a Tester: {now} are tested and {most} may be");
        for at in seated.iter().map(|id| after.tasks[id].repository()) {
            let tested = |t: &&TaskRecord| t.card.state == TaskState::Testing && t.lease.is_some();
            let there = |s: &State| s.tasks.values().filter(tested).filter(|t| t.repository() == at).count();
            let most = after.terms(at).testers.max(1) as usize;
            let holds = there(after) <= most || there(after) <= there(before);
            rule!(holds, "{} are tested in {at:?} and {most} may be", there(after));
        }
    }
    Ok(())
}

/// What one step may do to what was there.
fn steps(g: &Game) -> Result<(), String> {
    let (before, after, what) = (&g.before, &g.state, g.what.as_str());
    for d in &before.decisions {
        let Some(now) = after.decisions.iter().find(|n| n.id == d.id) else {
            return Err(format!("“{}” is gone from the record", d.question));
        };
        rule!(now.revision >= d.revision, "“{}” went back to an older revision", d.question);
        let same = now.revision == d.revision;
        rule!(
            !same || (now.state, &now.answer, &now.options) == (d.state, &d.answer, &d.options),
            "“{}” changed under its revision",
            d.question
        );
    }
    let answered =
        before.waiting().filter(|d| after.decisions.iter().any(|n| n.id == d.id && n.state == DecisionState::Answered));
    let answers = ["decide", "approveWork", "refuseWork"].contains(&what);
    rule!(answered.count() <= usize::from(answers), "more than one question was answered");
    for t in before.tasks.values() {
        let id = t.card.id;
        let Some(now) = after.tasks.get(&id) else { return Err(format!("#{id} is gone")) };
        if t.is_aside() && !now.is_aside() {
            let back = ["takeBack", "undoChange", "startReview", "restart", "handToTeam", "markDone"].contains(&what);
            rule!(back, "#{id} was set aside and came back by itself");
        }
        if t.card.state == TaskState::Done && now.card.state != TaskState::Done && !t.is_mirror() {
            let round = ["sendPins", "commentSend", "passToTeam", "post", "decide", "askLead", "reopen", "undoChange"]
                .contains(&what);
            rule!(round, "#{id} was done and is {:?} again", now.card.state);
        }
        if let Some(about) = g.about.filter(|a| *a != id) {
            let work = |t: &TaskRecord| (t.goal.clone(), t.checks.clone(), t.candidates.clone(), t.comments.clone());
            let ends = |t: &TaskRecord| (t.conflict.clone(), t.landing.clone(), t.ticket.clone());
            // Its first round begins when it starts, in a place that came free.
            let rounds = t.rounds == now.rounds || t.card.state == TaskState::Planned;
            let same = rounds && work(t) == work(now) && ends(t) == ends(now);
            rule!(same, "what happened to #{about} changed #{id}");
        }
        rule!(now.candidates.len() >= t.candidates.len(), "#{id} lost a candidate");
        rule!(now.card.revision >= t.card.revision, "#{id} went back to an older revision");
        for (k, n) in t.candidates.iter().zip(&now.candidates) {
            rule!((&k.letter, &k.commit) == (&n.letter, &n.commit), "candidate {} of #{id} is another one", k.letter);
            rule!(
                k.state != CandidateState::Integrated || n.state == CandidateState::Integrated,
                "candidate {} of #{id} was merged and is {:?}",
                k.letter,
                n.state
            );
        }
    }
    rule!(after.messages.len() >= before.messages.len(), "a message is gone");
    for v in &before.versions {
        let kept = after.versions.iter().any(|n| (n.number, &n.commit, n.task) == (v.number, &v.commit, v.task));
        rule!(kept, "Version {} is gone or another one", v.number);
    }
    for m in &after.members {
        let at = m.task.map(|t| after.tasks[&t].card.repository.clone());
        rule!(at.is_none_or(|at| at == m.repository), "{} is shown in another repository than its task", m.name);
    }
    let mut commits = BTreeSet::new();
    for v in &after.versions {
        rule!(commits.insert(&v.commit), "{} is two versions", v.commit);
    }
    for commit in g.merged.iter().filter(|_| !g.effects.iter().any(|e| e.started_ms.is_some())) {
        rule!(commits.contains(commit), "{commit} was merged and is no version");
    }
    Ok(())
}

/// Read back from what is stored it is the same factory.
fn reloaded(g: &Game) -> Result<(), String> {
    let text = serde_json::to_string(&g.state).unwrap();
    let read: State = serde_json::from_str(&text).unwrap();
    if read != g.state {
        let words = |s: &State| format!("{s:#?}").lines().map(|l| l.trim().to_owned()).collect::<Vec<_>>();
        // The average of some times may lose its last digit in writing.
        let number = |text: &str| text.trim_end_matches(',').rsplit(' ').next()?.parse::<f64>().ok();
        let same = |a: &str, b: &str| {
            a == b || number(a).zip(number(b)).is_some_and(|(a, b)| (a - b).abs() <= a.abs() * 1e-14)
        };
        let (kept, read) = (words(&g.state), words(&read));
        rule!(kept.len() == read.len(), "stored and read again the record has other parts");
        let differs = kept.iter().zip(&read).find(|(a, b)| !same(a, b));
        rule!(differs.is_none(), "stored and read again the record differs: {differs:?}");
    } else {
        rule!(snapshot(&read, g.now) == g.snapshot(), "stored and read again the board differs");
    }
    // Letting the board flow once more finds nothing to do.
    let mut again = g.state.clone();
    let mut c = Change::new(&mut again, &Actor::Host, g.now);
    c.open.clone_from(&g.effects);
    settle(&mut c);
    let (caused, dropped) = (c.effects.clone(), c.dropped.clone());
    rule!(caused.is_empty() && dropped.is_empty(), "looking again causes {caused:?} and drops {dropped:?}");
    rule!(again == g.state, "looking again changes the record");
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Games nobody thought of

/// Something the person or the Lead does about the repository beside home, or a task in it.
fn about_a_repository(g: &mut Game, dice: &mut Dice, task: u32) {
    let Some(r) = g.state.repositories.first().cloned() else { return };
    let (repository, revision) = (r.id.clone(), r.revision);
    let mut terms = r.terms;
    let who = if dice.roll(3) == 0 { lead() } else { Actor::Person };
    let action = match dice.roll(8) {
        0 => FactoryAction::SetTaskRepository { task, repository },
        1 => FactoryAction::SetTaskRepository { task, repository: HOME.into() },
        2 => FactoryAction::UnplaceTask { task },
        3 => FactoryAction::RefuseWork { repository, task: Some(task) },
        4 => FactoryAction::RefuseWork { repository, task: None },
        5 => FactoryAction::StopWork { repository },
        6 => FactoryAction::ApproveWork { repository, terms, revision },
        _ => {
            terms.builders = 1 + dice.roll(2) as u32;
            FactoryAction::EditTerms { repository, terms, revision, also: vec![], undo: false }
        }
    };
    if g.act(&who, action.clone()).is_ok() && dice.roll(2) == 0 {
        g.once_more(&who, action);
    }
}

/// One thing that happens, chosen by `dice`. Whatever is refused changes nothing.
fn happens(g: &mut Game, dice: &mut Dice) {
    let held: Vec<u32> = g.state.tasks.values().filter(|t| t.lease.is_some()).map(|t| t.card.id).collect();
    let all: Vec<u32> = g.state.tasks.keys().copied().collect();
    let task = dice.pick(&all).copied().unwrap_or(1);
    // Those with one repository stay the same games.
    if g.state.has_others() && dice.roll(10) == 0 {
        return about_a_repository(g, dice, task);
    }
    match dice.roll(32) {
        0..=3 => {
            let (actor, action) = anything(&g.state, dice);
            // From a second window, or sent again with another id.
            if g.act(&actor, action.clone()).is_ok() && dice.roll(3) == 0 {
                g.once_more(&actor, action);
            }
        }
        // Whoever holds a task gets on with it.
        4..=8 => {
            let Some(id) = dice.pick(&held).copied() else { return };
            let name = g.holder(id).unwrap().to_owned();
            if g.is(id) == TaskState::Building {
                let _ = match dice.roll(8) {
                    0 => g.by(&name, FactoryAction::Stuck { task: id, reason: "No idea".into() }).map(drop),
                    1 => g.by(&name, access(id, "config/a.toml")).map(drop),
                    2 => g.by(&name, access(id, "flows/a.http")).map(drop),
                    _ => g.hand_over(id, &["src/a.ts"]),
                };
            } else {
                let failed: &[usize] = if dice.roll(3) == 0 { &[1] } else { &[] };
                let action = g.results(id, failed);
                let first = g.by(&name, action.clone());
                if first.is_ok() && dice.roll(3) == 0 {
                    assert!(g.by(&name, action).is_err(), "one report was taken twice");
                }
            }
        }
        // The host begins a step.
        9 | 10 => {
            let waiting: Vec<String> =
                g.effects.iter().filter(|e| e.started_ms.is_none()).map(|e| e.id.clone()).collect();
            if let Some(id) = dice.pick(&waiting).cloned() {
                g.begin(|e| e.id == id);
            }
        }
        // A step it has in hand ends.
        11..=14 => {
            let busy: Vec<Effect> = g.effects.iter().filter(|e| e.started_ms.is_some()).cloned().collect();
            let Some(e) = dice.pick(&busy).cloned() else { return };
            match dice.roll(12) {
                0 => g.end(&e, EffectOutcome::Failed { reason: "No network".into() }),
                1 => g.fail_for_good(&e),
                2 if is_merge(&e) || matches!(e.kind, EffectKind::OpenPullRequest { .. }) => {
                    g.end(&e, EffectOutcome::Unclear { reason: "It was cut off".into() });
                }
                3 | 4 if is_merge(&e) => {
                    let conflict = dice.roll(2) == 0;
                    let files = if conflict { vec!["src/a.ts".to_owned()] } else { vec![] };
                    let reason = "Suite".into();
                    let (fault, failed) = (None, None);
                    g.end(&e, EffectOutcome::Rejected { reason, proof: vec![], conflict, files, fault, failed });
                }
                _ => {
                    let how = g.done(&e);
                    g.end(&e, how.clone());
                    // Told twice, as by a host that did not hear the answer.
                    g.end(&e, how);
                }
            }
        }
        15 => g.tick([1000.0, PICKUP_MS, LEASE_MS, 50.0 * MINUTE][dice.roll(4)]),
        // Somebody who no longer has the task still sends what it made of it.
        16 => {
            let names: Vec<String> = g.state.members.iter().map(|m| m.name.clone()).collect();
            let name = dice.pick(&names).unwrap().clone();
            if !all.contains(&task) || g.holder(task) == Some(&name) {
                return;
            }
            let revision = g.state.revision;
            let taken = if dice.roll(2) == 0 || g.task(task).candidate().is_none() {
                g.hand_over_as(&name, task, &["src/late.ts"])
            } else {
                let action = g.results(task, &[]);
                g.by(&name, action).map(drop)
            };
            assert!(taken.is_err() && g.state.revision == revision, "{name} does not have #{task} and was heard");
        }
        // Whatever waits is answered, by whichever button.
        17 | 18 => {
            let open: Vec<Decision> = g.state.waiting().cloned().collect();
            let Some(d) = dice.pick(&open).cloned() else { return };
            let option = dice.pick(&d.options).unwrap().id.clone();
            if g.answer(&d, &option).is_ok() && option != "open" {
                assert!(g.answer(&d, &option).is_err(), "“{}” was answered twice", d.question);
            }
        }
        19 => {
            let mut tickets = vec![];
            for key in ["ORD-1", "ORD-2", "ORD-3"] {
                let (status, state) = *dice
                    .pick(&[
                        ("ToDo", TaskState::Planned),
                        ("In Progress", TaskState::Building),
                        ("Blocked", TaskState::NeedsYou),
                        ("Done", TaskState::Done),
                    ])
                    .unwrap();
                if dice.roll(4) > 0 {
                    tickets.push(mirrored(key, status, state));
                }
            }
            g.jira(tickets);
        }
        20 => {
            let ours = g.state.tasks.values().filter(|t| t.is_mirror() && !t.is_review()).map(|t| t.card.id);
            let ours: Vec<u32> = ours.collect();
            if let Some(id) = dice.pick(&ours).copied() {
                let action = match dice.roll(3) {
                    0 => aside(id),
                    _ => FactoryAction::HandToTeam { task: id, repository: None },
                };
                let _ = g.you(action);
                let revision = g.task(id).card.revision;
                let checks = Some(vec!["It opens".to_owned()]);
                let change = TaskChange { checks, ..TaskChange::default() };
                let _ = g.by("Lead", FactoryAction::EditTask { task: id, revision, change });
            }
        }
        21 => {
            let out = g.state.tasks.values().filter(|t| t.card.pull_request.is_some()).map(|t| t.card.id);
            let out: Vec<u32> = out.collect();
            if let Some(id) = dice.pick(&out).copied() {
                let thread = dice.roll(30) as u32;
                let news = match dice.roll(5) {
                    0 => ReviewUpdate {
                        merge_commit: Some(format!("merged-{id}")),
                        ..update(PullRequestState::Merged, &[])
                    },
                    1 => update(PullRequestState::Abandoned, &[]),
                    2 => {
                        let conflict = g.task(id).card.pull_request.as_ref().map(|p| p.pushed.clone());
                        ReviewUpdate { conflict, ..update(PullRequestState::Open, &[]) }
                    }
                    _ => update(PullRequestState::Open, &[thread]),
                };
                g.review_seen(id, news);
            }
        }
        22 => {
            let mut limits = g.state.limits.clone();
            match dice.roll(3) {
                0 => limits.builders = 1 + dice.roll(3) as u32,
                1 => limits.testers = 1 + dice.roll(2) as u32,
                _ => limits.spend_usd = dice.pick(&[None, Some(5.0), Some(500.0)]).copied().flatten(),
            }
            let _ = g.you(FactoryAction::SetLimits { limits });
        }
        23 => {
            let Some(id) = dice.pick(&held).copied() else { return };
            let name = g.holder(id).unwrap().to_owned();
            match dice.roll(5) {
                0 => g.host("lost", |c| lost_session(c, &name)),
                1 => g.host("unreachable", |c| unreachable(c, &name, "Its provider is down")),
                2 => g.host("step", |c| begin_step(c, id, "Writes the form", Some(4)).unwrap()),
                3 => {
                    // A sum that survives being written down.
                    let total = (g.now / 1e12 * (1.0 + dice.roll(4) as f64) * 64.0).round() / 64.0;
                    g.host("spent", |c| {
                        limits::spent(
                            c,
                            limits::SpendReport {
                                session: format!("s-{name}"),
                                run: "r".into(),
                                member: name.clone(),
                                task: Some(id),
                                model: None,
                                total_usd: Some(total),
                            },
                        );
                    });
                }
                _ => g.host("alive", |c| renew(c, &name, Some("Reads".into()))),
            }
        }
        24 => match dice.roll(4) {
            0 | 1 => g.crash(dice.roll(3) == 0),
            2 => {
                let open = health::open(&g.state, g.now);
                if let Some(found) = dice.pick(&open) {
                    let answer = *dice.pick(&[SuggestionAnswer::Accept, SuggestionAnswer::PutOff]).unwrap();
                    let suggestion = found.suggestion.id.clone();
                    let _ = g.you(FactoryAction::AnswerSuggestion { suggestion, answer });
                } else {
                    let found = health::one_more(&g.state, Role::Tester, g.now);
                    let _ = g.change(&Actor::Person, "answerSuggestion", None, |c| heal::accept(c, found));
                }
            }
            _ => {
                let rules: Vec<String> = g.state.book.health.rules.iter().map(|r| r.id.clone()).collect();
                if let Some(change) = dice.pick(&rules).cloned() {
                    let _ = g.you(FactoryAction::UndoChange { change });
                }
            }
        },
        // What the person and the Lead do about the very card they look at.
        28..=30 => {
            let Some(t) = g.state.tasks.get(&task) else { return };
            let state = t.card.state;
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
            let role = if state == TaskState::Testing { Role::Tester } else { Role::Builder };
            let able: Vec<String> = g
                .state
                .members
                .iter()
                .filter(|m| m.role == role && m.state != MemberState::Gone)
                .map(|m| m.name.clone())
                .collect();
            let (actor, action) = match dice.roll(6) {
                _ if t.is_aside() => (Actor::Person, FactoryAction::TakeBack { task }),
                0 => (Actor::Person, aside(task)),
                1 => (
                    Actor::Person,
                    FactoryAction::SendPins { task, pins: vec![PinDraft { text: "Nicer".into(), pin }] },
                ),
                2 => (Actor::Person, FactoryAction::RunChecks { task, checks: vec![] }),
                3 => (Actor::Person, FactoryAction::AddCriterion { task, text: "Offline".into(), message: None }),
                4 => (Actor::Person, FactoryAction::Restart { task }),
                _ => match dice.pick(&able) {
                    Some(member) => (lead(), FactoryAction::Assign { task, member: member.clone() }),
                    None => return,
                },
            };
            if g.act(&actor, action.clone()).is_ok() && dice.roll(3) == 0 {
                g.once_more(&actor, action);
            }
        }
        // Somebody else's pull request, and what is said on the team's own.
        27 => {
            let theirs = reviewing::card_of(&g.state, 8790);
            let _ = match (dice.roll(4), theirs) {
                (0, _) | (_, None) => g.you(FactoryAction::StartReview { pull_request: 8790 }),
                (1, Some(task)) => g.you(FactoryAction::StopReview { task }),
                (2, Some(task)) => g.you(FactoryAction::SendReview { task }),
                (_, Some(id)) => {
                    let state = *dice.pick(&[PullRequestState::Open, PullRequestState::Merged]).unwrap();
                    let seen =
                        g.change(&Actor::Host, "their pull request", None, |c| reviewing::seen(c, id, reading(state)));
                    seen.map(|_| None)
                }
            };
        }
        // It was done elsewhere, and then it was not.
        26 => {
            let mark = |tasks| match g.is(task) {
                TaskState::Done => FactoryAction::Reopen { tasks, message: None },
                _ => FactoryAction::MarkDone { tasks, message: None },
            };
            if all.contains(&task) {
                let action = mark(vec![task]);
                let _ = g.you(action);
            }
        }
        25 => {
            if g.finds_ticket(task, dice.roll(2) == 0).is_ok() && dice.roll(3) == 0 {
                let change = g.state.changes.last().unwrap().id.clone();
                let _ = g.you(FactoryAction::UndoChange { change });
            }
        }
        _ => {
            let mut order: Vec<u32> =
                g.state.tasks.values().filter(|t| t.card.state == TaskState::Planned).map(|t| t.card.id).collect();
            order.reverse();
            let kind = *dice.pick(&[DecisionKind::Stuck, DecisionKind::Protected, DecisionKind::Publish]).unwrap();
            let action = match dice.roll(4) {
                0 => FactoryAction::AskPerson {
                    decision: NewDecision {
                        kind,
                        task: Some(task),
                        question: format!("May I, for the {}th time?", dice.roll(9)),
                        recommendation: None,
                        why: None,
                        impact: vec![],
                        options: vec![],
                        diff: None,
                        blocks: if dice.roll(2) == 0 { vec![task] } else { vec![] },
                    },
                },
                1 => FactoryAction::Stuck { task, reason: "I can't solve it either".into() },
                2 => FactoryAction::AddCriterion { task, text: format!("Edge {}", dice.roll(5)), message: None },
                _ => FactoryAction::OrderPlanned { tasks: order },
            };
            let _ = g.act(&lead(), action);
        }
    }
}

/// Once the person answers and nothing fails any more, everything that can be done gets done.
fn comes_to_an_end(g: &mut Game) {
    for _ in 0..600 {
        let limits = Limits { spend_usd: None, builders: 2, testers: 2, ..g.state.limits.clone() };
        if g.state.limits != limits {
            g.you(FactoryAction::SetLimits { limits }).unwrap();
        }
        if g.state.paused {
            g.you(FactoryAction::Resume).unwrap();
        }
        let gone: Vec<String> =
            g.state.members.iter().filter(|m| m.state == MemberState::NotAnswering).map(|m| m.name.clone()).collect();
        gone.iter().for_each(|name| g.host("back", |c| renew(c, name, None)));
        for e in g.effects.clone() {
            if let Some(e) = g.begin(|o| o.id == e.id).or(e.started_ms.map(|_| e)) {
                let how = g.done(&e);
                g.end(&e, how);
            }
        }
        for held in g.state.book.held.keys().cloned().collect::<Vec<_>>() {
            let _ = g.you(FactoryAction::HoldMember { member: held, hold: false });
        }
        g.lead_reads();
        for task in g.state.book.unplaced.clone() {
            let _ = g.you(FactoryAction::SetTaskRepository { task, repository: HOME.into() });
        }
        for r in g.state.repositories.clone().into_iter().filter(|r| r.work == RepositoryWork::Stopped) {
            g.you(FactoryAction::ApproveWork { repository: r.id, terms: r.terms, revision: r.revision }).unwrap();
        }
        let waiting = g.state.waiting().next().cloned();
        if let Some(d) = waiting {
            let last = ["builder", "keep", "allow", "retry", "raise", "open"];
            let option = last.iter().find(|l| d.options.iter().any(|o| o.id == **l) && !d.id.starts_with("merge-"));
            let option = option.copied().unwrap_or("takeBranch");
            let option = if d.options.iter().any(|o| o.id == option) { option } else { d.options[0].id.as_str() };
            g.answer(&d, option).unwrap();
        }
        for id in g.state.tasks.keys().copied().collect::<Vec<_>>() {
            let t = g.task(id);
            if t.is_mirror() || t.is_aside() {
                continue;
            }
            if review::needs_ticket(&g.state, t) && t.started_ms.is_none() {
                g.finds_ticket(id, true).unwrap();
                continue;
            }
            if work::is_held(t) && matches!(t.card.state, TaskState::Building | TaskState::Testing) {
                let _ = g.by("Lead", FactoryAction::TakeBack { task: id });
            }
            let Some(name) = g.holder(id) else {
                if g.is(id) == TaskState::Review {
                    let merge_commit = Some(format!("merged-{id}-{}", g.count));
                    g.review_seen(id, ReviewUpdate { merge_commit, ..update(PullRequestState::Merged, &[]) });
                }
                continue;
            };
            if g.state.member(name).is_some_and(|m| m.task == Some(id)) {
                match g.is(id) {
                    TaskState::Building if g.task(id).finds => {}
                    TaskState::Building => g.hand_over(id, &["src/a.ts"]).unwrap(),
                    _ => g.report(id, &[]).unwrap(),
                }
            }
        }
        g.tick(1000.0);
        if g.state.tasks.values().all(|t| is_over(g, t)) && g.state.waiting().count() == 0 {
            // Nobody is left at work on nothing.
            g.start_all();
            g.tick(LEASE_MS + MINUTE);
            let works = |m: &&Member| m.role != Role::Lead && m.state == MemberState::Working && m.task.is_none();
            let left: Vec<&String> = g.state.members.iter().filter(works).map(|m| &m.name).collect();
            assert!(left.is_empty(), "all is over and {left:?} still work");
            return;
        }
    }
    let left: Vec<String> = g
        .state
        .tasks
        .values()
        .filter(|t| !is_over(g, t))
        .map(|t| format!("#{} {:?} of {:?}, {:?}", t.card.id, t.card.state, t.holder(), t.card.hold))
        .collect();
    let asked: Vec<&String> = g.state.waiting().map(|d| &d.question).collect();
    panic!("the board stands still: {left:?}, asking {asked:?}");
}

/// Done, or waiting for something nobody here gives it.
fn is_over(g: &Game, t: &TaskRecord) -> bool {
    let waits = |id: &u32| g.state.tasks.get(id).is_some_and(|o| o.card.state != TaskState::Done && is_over(g, o));
    t.card.state == TaskState::Done
        || t.is_aside()
        || t.is_mirror()
        || t.checks.is_empty()
        || t.card.after.iter().any(waits)
        || t.card.state == TaskState::NeedsYou && g.state.waiting().all(|d| d.task != Some(t.card.id))
}

/// The setups the games are played in.
fn table(seed: u64) -> Game {
    let (builders, testers) = (1 + (seed % 3) as u32, 1 + (seed / 3 % 2) as u32);
    let mut g =
        if seed.is_multiple_of(4) { Game::by_pull_request(builders, testers) } else { Game::new(builders, testers) };
    g.state.delegation.by_request = vec!["config/**".into()];
    if seed.is_multiple_of(5) {
        g.state.delegation.auto_land = false;
    }
    if seed % 4 == 1 {
        let mut payments = crate::repositories::tests::payments(&g.state);
        if seed % 8 == 5 {
            payments.work = RepositoryWork::ReadOnly;
        }
        g.state.repositories.push(payments);
    }
    g
}

const STEPS: usize = 90;
/// The threads the games are played in.
const PLAYERS: &str = "random games";

thread_local! {
    /// How often each kind of step changed something.
    static REACHED: std::cell::RefCell<BTreeMap<String, usize>> = const { std::cell::RefCell::new(BTreeMap::new()) };
}

/// What goes wrong in a game is caught and told once, with the steps that led to it.
fn quietly() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let usual = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            let plays = std::thread::current().name().is_some_and(|n| n == PLAYERS);
            if !plays {
                usual(info);
            }
        }));
    });
}

/// Plays these steps and says how it went wrong. Each step has dice of its own, so that it stays
/// the same step when others are left out.
fn play(seed: u64, steps: &[u64]) -> Result<(), String> {
    quietly();
    catch_unwind(AssertUnwindSafe(|| {
        let mut g = table(seed);
        for step in steps {
            happens(&mut g, &mut Dice(*step));
        }
        comes_to_an_end(&mut g);
    }))
    .map_err(|e| {
        let text = e.downcast_ref::<String>().cloned();
        text.or_else(|| e.downcast_ref::<&str>().map(|s| (*s).to_owned())).unwrap_or_default()
    })
}

/// The fewest of these steps that still go wrong.
fn fewest(seed: u64, mut steps: Vec<u64>) -> Vec<u64> {
    let mut size = steps.len() / 2;
    while size > 0 {
        let mut at = 0;
        while at < steps.len() {
            let mut fewer = steps.clone();
            fewer.drain(at..(at + size).min(steps.len()));
            if play(seed, &fewer).is_err() {
                steps = fewer;
            } else {
                at += size;
            }
        }
        size /= 2;
    }
    steps
}

/// What each step of a game was.
fn story(seed: u64, steps: &[u64]) -> String {
    let mut g = table(seed);
    let mut lines = Vec::new();
    for step in steps {
        let revision = g.state.revision;
        let went = catch_unwind(AssertUnwindSafe(|| happens(&mut g, &mut Dice(*step)))).is_ok();
        let changed = if g.state.revision == revision { "changed nothing" } else { g.what.as_str() };
        let now: Vec<String> = g
            .state
            .tasks
            .values()
            .map(|t| format!("#{} {:?}{}", t.card.id, t.card.state, if t.is_aside() { " aside" } else { "" }))
            .collect();
        lines.push(format!("  {step:#x} {changed}{} → {}", if went { "" } else { " (fails)" }, now.join(", ")));
    }
    let asked = |d: &Decision| format!("  asked: {} of {:?} {:?} {:?}", d.id, d.task, d.state, d.answer);
    lines.extend(g.state.decisions.iter().map(asked));
    lines.join("\n")
}

/// `SCENARIO_SEEDS=5000` plays more of them, `SCENARIO_SEED=7` one, and `SCENARIO_ALL=1` goes on
/// after a failure and shows one of each kind.
#[test]
fn random_games_keep_the_rules() {
    let of = |name: &str| std::env::var(name).ok().and_then(|v| v.parse::<u64>().ok());
    let seeds = match of("SCENARIO_SEED") {
        Some(seed) => seed..=seed,
        None => 1..=of("SCENARIO_SEEDS").unwrap_or(300),
    };
    let next = AtomicU64::new(*seeds.start());
    let goes_on = of("SCENARIO_ALL").is_some();
    let found: Mutex<BTreeMap<String, (usize, String)>> = Mutex::default();
    let reached: Mutex<BTreeMap<String, usize>> = Mutex::default();
    let games = || {
        loop {
            let seed = next.fetch_add(1, Ordering::Relaxed);
            if seed > *seeds.end() || !goes_on && !found.lock().unwrap().is_empty() {
                break;
            }
            let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15));
            let steps: Vec<u64> = (0..STEPS)
                .map(|_| {
                    dice.roll(2);
                    dice.0
                })
                .collect();
            let Err(why) = play(seed, &steps) else { continue };
            let kind: String = why.chars().filter(|c| !c.is_ascii_digit()).take(160).collect();
            if let Some((times, _)) = found.lock().unwrap().get_mut(&kind) {
                *times += 1;
                continue;
            }
            let steps = fewest(seed, steps);
            let last = play(seed, &steps).err().unwrap_or(why);
            let told = format!("seed {seed} fails with {} steps:\n{}\n{last}", steps.len(), story(seed, &steps));
            found.lock().unwrap().entry(kind).or_insert((1, told));
        }
        let mut all = reached.lock().unwrap();
        for (kind, times) in REACHED.with_borrow(Clone::clone) {
            *all.entry(kind).or_default() += times;
        }
    };
    std::thread::scope(|s| {
        for _ in 0..std::thread::available_parallelism().map_or(2, |n| n.get().div_ceil(2)) {
            std::thread::Builder::new().name(PLAYERS.into()).spawn_scoped(s, games).unwrap();
        }
    });
    if goes_on {
        println!("{:?}", reached.lock().unwrap());
    }
    let found = found.into_inner().unwrap();
    let all: Vec<String> = found.into_values().map(|(times, told)| format!("{times}× {told}")).collect();
    assert!(all.is_empty(), "{}", all.join("\n\n"));
}

// ---------------------------------------------------------------------------------------------
// Many members at once

#[test]
fn two_builders_go_on_side_by_side_and_nothing_of_one_shows_on_the_other() {
    let mut g = Game::new(2, 2);
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    assert_eq!((g.holder(a), g.holder(b)), (Some("Builder-1"), Some("Builder-2")));
    g.start_all();
    g.host("step", |c| begin_step(c, a, "Writes the form", Some(4)).unwrap());
    g.host("step", |c| begin_step(c, b, "Reads the index", Some(2)).unwrap());
    let shown = g.snapshot();
    let line = |id: u32| shown.cards.iter().find(|c| c.id == id).unwrap().line.clone();
    assert_eq!((line(a).as_str(), line(b).as_str()), ("Writes the form", "Reads the index"));
    let working = |m: &&Member| m.state == MemberState::Working;
    assert_eq!(shown.members.iter().filter(working).count(), 2);

    let other = g.task(b).clone();
    g.hand_over(a, &["src/a.ts"]).unwrap();
    g.start_all();
    g.report(a, &[]).unwrap();
    g.land(a);
    assert_eq!(g.is(a), TaskState::Done);
    let same =
        TaskRecord { card: TaskCard { revision: other.card.revision, ..g.task(b).card.clone() }, ..other.clone() };
    assert_eq!(*g.task(b), same, "the end of one task changed the other");
    let of = |id: u32| g.state.messages.iter().filter(move |m| m.task == Some(id)).map(|m| m.author.clone());
    assert!(of(b).all(|who| who != "Builder-1" && who != "Tester-1"));
    assert!(of(a).all(|who| who != "Builder-2" && who != "Tester-2"));
    g.finish(b);
    assert_eq!(g.state.versions.iter().map(|v| v.task).collect::<Vec<_>>(), [Some(a), Some(b)]);
}

/// Two tasks changed the same lines; the second is asked about after its Builder joined it twice.
fn collided() -> (Game, u32, u32) {
    let mut g = Game::new(2, 1);
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    g.start_all();
    for _ in 0..3 {
        g.passed(b);
        let e = g.begin(|e| e.task == Some(b) && is_merge(e)).unwrap();
        let files = vec!["src/a.ts".to_owned()];
        assert!(g.questions(b).is_empty(), "the Builder joins them first");
        let reason = "Both changed it".into();
        let (fault, failed) = (None, None);
        g.end(&e, EffectOutcome::Rejected { reason, proof: vec![], conflict: true, files, fault, failed });
    }
    (g, a, b)
}

#[test]
fn the_second_to_land_asks_which_lines_stay_and_is_checked_again() {
    for (option, words) in [("takeBranch", "keep what main has"), ("takeTask", "keep what #2 has"), ("open", "")] {
        let (mut g, a, b) = collided();
        let other = g.task(a).clone();
        assert_eq!(g.is(b), TaskState::NeedsYou);
        let d = g.question(b);
        assert!(g.questions(a).is_empty());
        g.answer(&d, option).unwrap();
        if option == "open" {
            let open = g.question(b);
            assert_eq!((open.id.as_str(), open.revision), (d.id.as_str(), d.revision + 1), "one question, not two");
            assert_eq!(g.is(b), TaskState::NeedsYou, "nobody builds while the person merges");
            assert_eq!(g.answer(&d, "takeTask").unwrap_err().kind, ErrorKind::OutOfSync);
            g.answer(&open, "merged").unwrap();
        }
        assert!(g.questions(b).is_empty());
        assert_eq!(g.is(b), TaskState::Building);
        let said = g.state.messages.iter().rev().find(|m| m.task == Some(b) && m.author == "Factory").unwrap();
        assert!(said.text.contains(words), "{}", said.text);
        assert_eq!(g.task(a).candidates, other.candidates);
        assert_eq!((g.is(a), g.holder(a)), (other.card.state, other.holder()));
        g.start_all();
        assert!(!g.effects.iter().any(is_merge), "it is not merged before it is checked");
        g.finish(b);
        assert_eq!(g.is(b), TaskState::Done);
    }
}

#[test]
fn one_comes_back_while_another_passes_and_a_third_is_reviewed() {
    let mut g = Game::by_pull_request(3, 2);
    let ids = [g.add("Sign in"), g.add("Search"), g.add("Bills")];
    for id in ids {
        g.finds_ticket(id, false).unwrap();
    }
    let [a, b, c] = ids;
    g.start_all();
    g.passed(c);
    g.answer(&g.question(c), "open").unwrap();
    let e = g.begin(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).unwrap();
    let how = g.done(&e);
    g.end(&e, how);
    g.built(a);
    g.built(b);
    assert_eq!([a, b, c].map(|id| g.is(id)), [TaskState::Testing, TaskState::Testing, TaskState::Review]);
    let (who_a, who_b) = (g.holder(a).unwrap().to_owned(), g.holder(b).unwrap().to_owned());
    assert_ne!(who_a, who_b);
    // The report of one is not taken for the other.
    let wrong = g.results(b, &[]);
    assert_eq!(g.by(&who_a, wrong).unwrap_err().kind, ErrorKind::OutOfSync);
    g.report(a, &[1]).unwrap();
    g.report(b, &[]).unwrap();
    assert_eq!([a, b, c].map(|id| g.is(id)), [TaskState::Building, TaskState::NeedsYou, TaskState::Review]);
    assert_eq!([a, b, c].map(|id| g.task(id).card.returns), [1, 0, 0]);
    assert_eq!([a, b, c].map(|id| g.task(id).card.checks_failed), [1, 0, 0]);
    // A comment on the one that is reviewed starts a round of that one only.
    g.review_seen(c, update(PullRequestState::Open, &[4]));
    assert_eq!([a, b, c].map(|id| g.task(id).rounds.len()), [1, 1, 2]);
    assert!(g.task(a).comments.is_empty() && g.task(b).comments.is_empty());
}

#[test]
fn planned_work_starts_in_order_while_the_order_changes() {
    let mut g = Game::new(1, 1);
    let first = g.add("One");
    let rest: Vec<u32> = ["Two", "Three", "Four"].iter().map(|t| g.add(t)).collect();
    // The host is still starting the Builder of the first one.
    let start = g.begin(is_start).unwrap();
    g.you(FactoryAction::OrderPlanned { tasks: vec![rest[2], rest[0]] }).unwrap();
    g.you(aside(rest[0])).unwrap();
    g.you(aside(first)).unwrap();
    assert_eq!(g.holder(rest[2]), Some("Builder-1"), "the next in the new order takes the place");
    let how = EffectOutcome::Started { member: "Builder-1".into(), session: "s".into(), worktree: None, branch: None };
    g.end(&start, how);
    assert!(g.task(first).is_aside() && g.holder(first).is_none(), "a late start brings nothing back");
    let urgent = g.add("Five");
    g.you(FactoryAction::OrderPlanned { tasks: vec![urgent] }).unwrap();
    g.finish(rest[2]);
    assert_eq!((g.is(urgent), g.is(rest[1])), (TaskState::Building, TaskState::Planned));
    // An order that names what has started meanwhile is refused whole.
    let stale = g.you(FactoryAction::OrderPlanned { tasks: vec![rest[1], urgent] }).unwrap_err();
    assert_eq!(stale.kind, ErrorKind::OutOfSync);
    g.finish(urgent);
    g.finish(rest[1]);
    assert!(g.task(rest[0]).is_aside());
}

#[test]
fn what_waits_for_another_starts_when_that_one_is_done_and_not_before() {
    let mut g = Game::new(2, 1);
    let a = g.add("Tables");
    let b = g.add_task(NewTask { after: vec![a], ..new_task("Booking") });
    let line = |g: &Game| g.snapshot().cards.iter().find(|c| c.id == b).unwrap().line.clone();
    let waits = |g: &Game| g.is(b) == TaskState::Planned && g.holder(b).is_none();
    assert!(waits(&g));
    assert_eq!(line(&g), format!("Once #{a} is done."));
    g.built(a);
    g.report(a, &[0]).unwrap();
    assert!(waits(&g), "it was sent back");
    g.you(aside(a)).unwrap();
    assert!(waits(&g));
    g.you(FactoryAction::TakeBack { task: a }).unwrap();
    assert!(waits(&g));
    g.passed(a);
    let e = g.begin(is_merge).unwrap();
    g.fail_for_good(&e);
    assert!(waits(&g) && g.is(a) == TaskState::NeedsYou, "it could not be merged");
    let d = g.question(a);
    assert_eq!(d.blocks, [b]);
    g.answer(&d, "retry").unwrap();
    g.land(a);
    assert_eq!(g.is(b), TaskState::Building);

    // The person needs only the second one: it no longer waits.
    let c = g.add("Menu");
    let d = g.add_task(NewTask { after: vec![c], ..new_task("Photos") });
    g.you(aside(c)).unwrap();
    let revision = g.task(d).card.revision;
    g.you(FactoryAction::EditTask {
        task: d,
        revision,
        change: TaskChange { after: Some(vec![]), ..TaskChange::default() },
    })
    .unwrap();
    assert_eq!(g.is(d), TaskState::Building);
}

#[test]
fn a_permission_a_question_and_a_finished_task_in_the_same_second() {
    let mut g = Game::new(3, 1);
    g.state.delegation.auto_land = false;
    let [a, b, c] = [g.add("Sign in"), g.add("Search"), g.add("Bills")];
    g.start_all();
    g.hand_over(c, &["src/a.ts"]).unwrap();
    g.start_all();
    let (who_a, now) = (g.holder(a).unwrap().to_owned(), g.now);
    g.by(&who_a, access(a, ".env")).unwrap();
    g.now = now;
    g.by("Lead", asks(DecisionKind::Protected, b, &[b])).unwrap();
    g.now = now;
    g.report(c, &[]).unwrap();
    assert_eq!([a, b, c].map(|id| g.questions(id).len()), [1, 1, 1]);
    assert_eq!(g.state.waiting().count(), 3);
    assert_eq!(g.is(a), TaskState::Building, "it goes on without the access");
    assert_eq!((g.is(b), g.is(c)), (TaskState::NeedsYou, TaskState::NeedsYou));
    let d = g.add("Later");
    assert_eq!(g.is(d), TaskState::Planned, "three wait, so nothing new starts");
    for (id, option) in [(b, "allow"), (a, "decline"), (c, "keep")] {
        let others: Vec<usize> = [a, b, c].iter().filter(|o| **o != id).map(|o| g.questions(*o).len()).collect();
        g.answer(&g.question(id), option).unwrap();
        let after: Vec<usize> = [a, b, c].iter().filter(|o| **o != id).map(|o| g.questions(*o).len()).collect();
        assert_eq!((g.questions(id).len(), after), (0, others));
    }
    assert_eq!((g.is(a), g.is(b)), (TaskState::Building, TaskState::Building));
}

fn asks(kind: DecisionKind, task: u32, blocks: &[u32]) -> FactoryAction {
    FactoryAction::AskPerson {
        decision: NewDecision {
            kind,
            task: Some(task),
            question: format!("May I change the payment terms in #{task}?"),
            recommendation: None,
            why: None,
            impact: vec![],
            options: vec![],
            diff: None,
            blocks: blocks.to_vec(),
        },
    }
}

fn set(g: &mut Game, f: impl FnOnce(&mut Limits)) {
    let mut limits = g.state.limits.clone();
    f(&mut limits);
    g.you(FactoryAction::SetLimits { limits }).unwrap();
}

#[test]
fn a_lower_limit_stops_nobody_and_a_higher_one_starts_the_next() {
    let mut g = Game::new(3, 2);
    let ids: Vec<u32> = (0..5).map(|n| g.add(&format!("Task {n}"))).collect();
    g.start_all();
    let building = |g: &Game| ids.iter().filter(|id| g.is(**id) == TaskState::Building).count();
    assert_eq!(building(&g), 3);
    set(&mut g, |l| l.builders = 1);
    assert_eq!(building(&g), 3, "whoever is at work finishes");
    g.finish(ids[0]);
    g.finish(ids[1]);
    assert_eq!(building(&g), 1, "nothing starts until there is room");
    set(&mut g, |l| l.builders = 2);
    assert_eq!(building(&g), 2);
    // Testers the same way.
    g.start_all();
    let at_it: Vec<u32> = ids.iter().copied().filter(|id| g.is(*id) == TaskState::Building).collect();
    set(&mut g, |l| l.testers = 1);
    for id in &at_it {
        g.start_all();
        g.hand_over(*id, &["src/a.ts"]).unwrap();
    }
    assert_eq!(at_test(&g.state), 1);
    let waits = at_it.iter().copied().find(|id| g.holder(*id).is_none()).unwrap();
    // Nobody gets round the limit by asking for it by name.
    let free =
        g.state.members.iter().find(|m| m.role == Role::Tester && m.task.is_none() && m.state != MemberState::Gone);
    if let Some(free) = free.map(|m| m.name.clone()) {
        assert!(g.by(&free, FactoryAction::Take { task: waits }).is_err());
        assert!(g.by("Lead", FactoryAction::Assign { task: waits, member: free }).is_err());
    }
    set(&mut g, |l| l.testers = 2);
    assert_eq!(at_test(&g.state), 2);
}

fn costs(g: &mut Game, id: u32, usd: f64) {
    let member = g.holder(id).unwrap().to_owned();
    g.host("spent", |c| {
        let session = format!("s-{member}");
        let report =
            limits::SpendReport { session, run: "r".into(), member, task: Some(id), model: None, total_usd: Some(usd) };
        limits::spent(c, report);
    });
}

#[test]
fn at_the_spend_limit_all_of_them_pause_and_a_higher_one_brings_them_back() {
    let mut g = Game::new(2, 1);
    set(&mut g, |l| l.spend_usd = Some(10.0));
    let (a, b, next) = (g.add("Sign in"), g.add("Search"), g.add("Bills"));
    g.start_all();
    costs(&mut g, a, 6.0);
    assert!(!g.state.paused);
    costs(&mut g, b, 5.0);
    g.tick(1000.0);
    assert!(g.state.paused && g.state.paused_reason.as_ref().unwrap().contains("spend limit"));
    assert_eq!((g.holder(a), g.holder(b)), (Some("Builder-1"), Some("Builder-2")), "they keep their work");
    assert!(g.you(FactoryAction::Resume).is_err(), "there is nothing to go on with");
    // What was under way when it stopped still counts.
    g.hand_over(a, &["src/a.ts"]).unwrap();
    assert_eq!((g.is(a), g.holder(a)), (TaskState::Testing, None));
    set(&mut g, |l| l.spend_usd = Some(100.0));
    assert!(!g.state.paused && g.is(b) == TaskState::Building);
    assert_eq!((g.holder(a), g.is(next)), (Some("Tester-1"), TaskState::Building));
    assert_eq!(g.state.waiting().count(), 0, "the question about the limit has its answer");
}

#[test]
fn one_member_falls_silent_while_the_others_work() {
    let mut g = Game::new(3, 1);
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    g.start_all();
    let quiet = g.holder(a).unwrap().to_owned();
    let busy = g.holder(b).unwrap().to_owned();
    for _ in 0..4 {
        for _ in 0..2 {
            g.host("alive", |c| renew(c, &busy, None));
            g.tick(LEASE_MS / 2.0 + 1.0);
        }
        g.start_all();
    }
    assert_eq!(
        (g.is(a), g.is(b)),
        (TaskState::NeedsYou, TaskState::Building),
        "after three restarts it is asked about"
    );
    assert_eq!(g.holder(b), Some(busy.as_str()));
    let d = g.question(a);
    // The Lead gives it to somebody else: that answers it.
    g.by("Lead", FactoryAction::Assign { task: a, member: "Builder-3".into() }).unwrap();
    assert_eq!((g.is(a), g.holder(a)), (TaskState::Building, Some("Builder-3")));
    assert!(g.questions(a).is_empty());
    assert_eq!(g.answer(&d, "retry").unwrap_err().kind, ErrorKind::OutOfSync);
    // It wakes up and hands over what it made.
    assert_eq!(g.hand_over_as(&quiet, a, &["src/late.ts"]).unwrap_err().kind, ErrorKind::OutOfSync);
    assert_eq!(check_lease(&g.state, a, &quiet, 1).unwrap_err().kind, ErrorKind::OutOfSync);
    assert_eq!(g.holder(a), Some("Builder-3"));
}

#[test]
fn a_member_that_was_replaced_is_not_heard() {
    let mut g = Game::new(2, 1);
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    g.start_all();
    let old = g.holder(a).unwrap().to_owned();
    let actor = member(&g.state, &old);
    g.host("step", |c| begin_step(c, a, "Writes the form", Some(4)).unwrap());
    let new =
        g.by("Lead", FactoryAction::ReplaceMember { member: old.clone(), reason: "Slow".into() }).unwrap().unwrap();
    assert_eq!(g.holder(a), Some(new.as_str()));
    assert_eq!(g.task(a).step.as_ref().unwrap().text, "Writes the form", "it goes on from the last step");
    let revision = g.state.revision;
    let late = FactoryAction::Handover { task: a, note: String::new(), tests: vec![], person: None };
    assert_eq!(g.act(&actor, late).unwrap_err().kind, ErrorKind::PermissionDenied);
    assert_eq!(g.act(&actor, say(a, "Done")).unwrap_err().kind, ErrorKind::PermissionDenied);
    assert_eq!(g.state.revision, revision);
    // The other one never noticed. A Lead that starts again doesn't stop the Builders either.
    g.host("unreachable", |c| unreachable(c, "Lead", "Its provider is down"));
    assert_eq!(g.state.member("Lead").unwrap().state, MemberState::NotAnswering);
    let next = FactoryAction::AddTask { task: new_task("Bills") };
    let next: u32 = g.you(next).unwrap().unwrap().parse().unwrap();
    g.start_all();
    g.hand_over(b, &["src/b.ts"]).unwrap();
    g.start_all();
    g.report(b, &[]).unwrap();
    g.land(b);
    assert_eq!((g.is(b), g.is(next)), (TaskState::Done, TaskState::Planned), "running work ends, nothing new starts");
    g.host("back", |c| renew(c, "Lead", None));
    assert_eq!(g.is(next), TaskState::Building);
}

#[test]
fn what_the_lead_does_about_one_task_stays_in_that_one() {
    let mut g = Game::new(2, 1);
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    g.start_all();
    let about = |id: u32| {
        Some(TalkAbout {
            label: format!("#{id}"),
            task: Some(id),
            ticket: None,
            file: None,
            quote: None,
            place: None,
            of: None,
        })
    };
    let mut asked = vec![];
    for (id, text) in [(a, "Can it be blue?"), (b, "Can it be faster?")] {
        g.you(FactoryAction::AskLead { text: text.into(), about: about(id), proof: vec![] }).unwrap();
        asked.push(g.state.messages.last().unwrap().id.clone());
    }
    let waits = g.add("Bills");
    // It takes them in the other order.
    for (id, message) in [(b, &asked[1]), (a, &asked[0])] {
        let other = if id == a { b } else { a };
        let count = |g: &Game, id: u32| g.state.messages.iter().filter(|m| m.task == Some(id)).count();
        let before = count(&g, other);
        let text = format!("@Builder The person asks about #{id}");
        g.by("Lead", FactoryAction::PassToTeam { task: id, text, message: message.clone() }).unwrap();
        assert_eq!(count(&g, other), before, "what is for #{id} is said in #{other}");
        let to: Vec<Option<String>> = g
            .state
            .messages
            .iter()
            .rev()
            .find(|m| m.task == Some(id))
            .unwrap()
            .deliveries
            .iter()
            .map(|d| d.member.clone())
            .collect();
        assert!(to.contains(&g.holder(id).map(str::to_owned)), "{to:?}");
    }
    g.lead_reads();
    g.start_all();
    assert_eq!((g.is(a), g.is(b), g.is(waits)), (TaskState::Building, TaskState::Building, TaskState::Planned));
}

/// The host is done with everything, and time passes without a word from anybody.
fn quiet_for(g: &mut Game, minutes: u32) {
    for _ in 0..minutes {
        g.start_all();
        g.tick(MINUTE);
    }
    g.start_all();
}

fn state_of(g: &Game, name: &str) -> (MemberState, Option<u32>) {
    let m = g.state.member(name).unwrap();
    (m.state, m.task)
}

/// One way a task leaves the member that has it.
type Taking = fn(&mut Game, u32);

#[test]
fn a_member_whose_task_is_taken_away_is_not_at_work() {
    let taken: [(&str, Taking); 4] = [
        ("set aside", |g, id| drop(g.you(aside(id)).unwrap())),
        ("set aside after it was stuck", |g, id| {
            g.by("Builder-1", FactoryAction::Stuck { task: id, reason: "Two prices".into() }).unwrap();
            g.by("Lead", aside(id)).unwrap();
        }),
        ("asked about", |g, id| drop(g.by("Lead", asks(DecisionKind::Protected, id, &[id])).unwrap())),
        ("closed", |g, id| drop(g.you(FactoryAction::MarkDone { tasks: vec![id], message: None }).unwrap())),
    ];
    for (how, take) in taken {
        let mut g = Game::new(2, 1);
        let (a, b) = (g.add("Sign in"), g.add("Search"));
        g.start_all();
        take(&mut g, a);
        assert_eq!(state_of(&g, "Builder-1"), (MemberState::Idle, None), "{how}");
        assert!(g.effects.iter().any(|e| e.kind == EffectKind::Release { member: "Builder-1".into() }), "{how}");
        assert_eq!(state_of(&g, "Builder-2"), (MemberState::Working, Some(b)), "{how}");
        // The tool call that was still open says so after the task is gone.
        g.host("late", |c| renew(c, "Builder-1", Some("board_built".into())));
        assert_eq!(g.state.member("Builder-1").unwrap().activity, None, "{how}");
        assert_eq!(state_of(&g, "Builder-1"), (MemberState::Idle, None), "{how}");
    }
}

/// What an earlier version stored: the task is set aside and its Builder has the request for it
/// open for ever.
#[test]
fn a_member_that_was_left_at_work_is_free_when_the_factory_opens() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.start_all();
    g.you(aside(id)).unwrap();
    g.start_all();
    for d in g.state.messages.iter_mut().flat_map(|m| &mut m.deliveries) {
        if d.member.as_deref() == Some("Builder-1") {
            d.state = DeliveryState::PickedUp;
        }
    }
    let m = g.state.member_mut("Builder-1").unwrap();
    (m.state, m.activity) = (MemberState::Working, Some("board_built".into()));
    g.state.book.heard.clear();
    g.now += 5.0 * 60.0 * MINUTE;
    g.crash(false);
    assert_eq!(state_of(&g, "Builder-1"), (MemberState::Idle, None));
    assert_eq!(g.state.member("Builder-1").unwrap().activity, None);
    let woken = |e: &&Effect| matches!(&e.kind, EffectKind::Wake { member, .. } if member == "Builder-1");
    assert!(!g.effects.iter().any(|e| woken(&e)), "nobody is woken for what was set aside");
    assert!(g.task(id).is_aside());
    let next = g.add("Search");
    g.finish(next);
}

#[test]
fn a_member_that_fell_silent_over_a_question_is_freed_and_the_others_work_on() {
    let mut g = Game::new(3, 1);
    let work = g.add("Sign in");
    g.start_all();
    let ask = |to: &str| {
        let text = format!("@{to} Which port does it listen on?");
        FactoryAction::Post { task: None, text, reply_to: None, proof: vec![], pin: None }
    };
    for name in ["Builder-2", "Builder-3"] {
        g.by("Lead", ask(name)).unwrap();
        g.start_all();
        for delivery in open_deliveries(&g.state, name) {
            g.by(name, FactoryAction::PickUp { delivery }).unwrap();
        }
        assert_eq!(state_of(&g, name), (MemberState::Working, None));
    }
    let lines = |g: &Game| g.state.messages.iter().filter(|m| m.text.contains("gave no sign of life for")).count();
    // One of them runs a long command: the host hears it. So does whoever builds.
    for _ in 0..7 {
        for name in ["Builder-1", "Builder-3"] {
            g.host("alive", |c| renew(c, name, None));
        }
        quiet_for(&mut g, 5);
    }
    assert_eq!(state_of(&g, "Builder-2"), (MemberState::Idle, None));
    assert!(open_deliveries(&g.state, "Builder-2").is_empty());
    assert!(!g.state.book.running.contains("Builder-2"), "its session was stopped");
    assert_eq!(lines(&g), 1, "it is said once");
    assert_eq!(state_of(&g, "Builder-3"), (MemberState::Working, None), "it is at work and stays");
    assert_eq!(state_of(&g, "Builder-1"), (MemberState::Working, Some(work)));
    g.host("alive", |c| renew(c, "Builder-1", None));
    let ran = g.running.get("Builder-1").copied();
    quiet_for(&mut g, 25);
    assert_eq!((lines(&g), g.running.get("Builder-1").copied()), (2, ran), "a task has its own way to be found silent");
}

/// The hours the app was closed are no silence: it is asked again and has its time to answer.
#[test]
fn a_member_with_an_open_question_is_asked_again_after_a_long_night() {
    let mut g = Game::new(1, 1);
    let text = "@Builder-1 Which port does it listen on?".to_owned();
    g.by("Lead", FactoryAction::Post { task: None, text, reply_to: None, proof: vec![], pin: None }).unwrap();
    g.start_all();
    let delivery = open_deliveries(&g.state, "Builder-1").pop().unwrap();
    g.by("Builder-1", FactoryAction::PickUp { delivery: delivery.clone() }).unwrap();
    g.now += 9.0 * 60.0 * MINUTE;
    g.crash(true);
    g.start_all();
    g.tick(MINUTE);
    assert_eq!(open_deliveries(&g.state, "Builder-1"), [delivery]);
    assert_eq!(state_of(&g, "Builder-1"), (MemberState::Working, None));
    quiet_for(&mut g, 31);
    assert_eq!(state_of(&g, "Builder-1"), (MemberState::Idle, None));
}

// ---------------------------------------------------------------------------------------------
// Questions

#[test]
fn a_task_with_two_questions_goes_on_after_both() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.start_all();
    g.by("Lead", asks(DecisionKind::Protected, id, &[id])).unwrap();
    let FactoryAction::AskPerson { mut decision } = asks(DecisionKind::Protected, id, &[id]) else { unreachable!() };
    decision.question = "And the footer?".into();
    g.by("Lead", FactoryAction::AskPerson { decision }).unwrap();
    let both = g.questions(id);
    assert_eq!((both.len(), g.is(id)), (2, TaskState::NeedsYou));
    g.answer(&both[1], "allow").unwrap();
    assert_eq!((g.questions(id).len(), g.is(id)), (1, TaskState::NeedsYou), "the first one still waits");
    assert!(g.holder(id).is_none());
    g.answer(&both[0], "allow").unwrap();
    assert_eq!((g.questions(id).len(), g.is(id)), (0, TaskState::Building));
}

/// The person closes what the Lead is about to land.
#[test]
fn what_was_marked_done_is_not_landed_after_all() {
    let mut g = Game::new(1, 1);
    g.state.delegation.auto_land = false;
    let id = g.add("Sign in");
    g.passed(id);
    g.you(FactoryAction::MarkDone { tasks: vec![id], message: None }).unwrap();
    let before = g.state.clone();
    let refused = g.by("Lead", FactoryAction::Land { task: id }).unwrap_err();
    assert!(refused.message.contains("is done"), "{}", refused.message);
    assert_eq!(changed(&before, &g.state), [""; 0]);
    assert_eq!(g.is(id), TaskState::Done);
}

/// "Decline" sets the task aside, which can't be done in the middle of its merge.
#[test]
fn a_decline_during_the_merge_is_refused_and_the_question_waits() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.passed(id);
    let merge = g.begin(|e| matches!(e.kind, EffectKind::Integrate { .. })).expect("it is being merged");
    g.by("Lead", asks(DecisionKind::Protected, id, &[id])).unwrap();
    let asked = g.question(id);
    let no = decide(&asked, "decline");
    let refused = g.you(no.clone()).unwrap_err();
    assert!(refused.message.contains("being merged"), "{}", refused.message);
    assert_eq!((g.is(id), g.question(id).id), (TaskState::NeedsYou, asked.id));
    g.fail_for_good(&merge);
    g.you(no).unwrap();
    assert!(g.task(id).is_aside());
}

/// The task was closed and opened again while it was aside; its request for access ended with that.
#[test]
fn a_task_taken_back_asks_for_no_access_that_has_ended() {
    let mut g = Game::new(1, 1);
    g.state.delegation.by_request = vec!["config/**".into()];
    let id = g.add("Sign in");
    g.start_all();
    let grant = g.by("Builder-1", access(id, "config/a.toml")).unwrap().unwrap();
    let revision = g.state.grants.last().unwrap().revision;
    g.by("Lead", FactoryAction::AnswerAccess { grant, revision, answer: GrantAnswer::Escalate, note: None }).unwrap();
    g.question(id);
    g.you(aside(id)).unwrap();
    g.you(FactoryAction::MarkDone { tasks: vec![id], message: None }).unwrap();
    g.you(FactoryAction::Reopen { tasks: vec![id], message: None }).unwrap();
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!(g.questions(id), []);
    assert_eq!(g.is(id), TaskState::Building);
}

#[test]
fn a_question_answered_twice_at_once_has_one_answer() {
    let mut g = Game::new(1, 1);
    g.state.delegation.auto_land = false;
    let id = g.add("Sign in");
    g.passed(id);
    let d = g.question(id);
    g.answer(&d, "keep").unwrap();
    let kept = g.state.clone();
    // The other window read the same question and says something else.
    for option in ["changes", "stop", "keep"] {
        assert_eq!(g.answer(&d, option).unwrap_err().kind, ErrorKind::OutOfSync, "{option}");
    }
    let now = Decision { revision: d.revision + 1, ..d.clone() };
    assert_eq!(g.answer(&now, "stop").unwrap_err().kind, ErrorKind::InvalidInput, "also when it read it again");
    assert_eq!(g.state, kept);
    assert_eq!(g.effects.iter().filter(|e| is_merge(e)).count(), 1);
    g.land(id);
    assert_eq!(g.state.versions.len(), 1);
}

#[test]
fn an_answer_to_what_the_task_no_longer_asks_is_refused() {
    let mut g = Game::new(1, 1);
    g.state.delegation.auto_land = false;
    let id = g.add("Sign in");
    g.passed(id);
    let d = g.question(id);
    // The person has it checked again from the task page; the card's answer comes late.
    g.you(FactoryAction::RunChecks { task: id, checks: vec![] }).unwrap();
    assert_eq!(g.answer(&d, "keep").unwrap_err().kind, ErrorKind::OutOfSync);
    assert_eq!(g.is(id), TaskState::Testing);
    g.start_all();
    g.report(id, &[]).unwrap();
    let again = g.question(id);
    assert_eq!(again.id, d.id);
    assert_eq!(g.answer(&d, "keep").unwrap_err().kind, ErrorKind::OutOfSync, "it is asked about another result");
    g.answer(&again, "keep").unwrap();
    g.land(id);
}

#[test]
fn a_new_check_takes_back_the_question_about_the_pull_request() {
    let mut g = Game::by_pull_request(1, 1);
    let id = g.add("Sign in");
    g.finds_ticket(id, false).unwrap();
    g.passed(id);
    let d = g.question(id);
    assert_eq!(d.kind, DecisionKind::PullRequest);
    g.you(FactoryAction::AddCriterion { task: id, text: "It works offline".into(), message: None }).unwrap();
    assert_eq!((g.is(id), g.questions(id).len()), (TaskState::Testing, 0), "it isn't ready any more");
    assert!(g.answer(&d, "open").is_err());
    g.start_all();
    g.report(id, &[]).unwrap();
    assert_eq!(g.question(id).id, d.id);
}

#[test]
fn a_finished_task_asks_nothing_and_gives_nothing() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.start_all();
    g.by("Builder-1", access(id, ".env")).unwrap();
    g.by("Lead", asks(DecisionKind::Protected, id, &[])).unwrap();
    let asked = g.questions(id);
    assert_eq!(asked.len(), 2);
    g.finish(id);
    assert_eq!(g.is(id), TaskState::Done);
    assert_eq!(g.state.waiting().count(), 0, "nobody needs the answers any more");
    for d in &asked {
        assert_eq!(g.answer(d, "allow").unwrap_err().kind, ErrorKind::OutOfSync);
    }
    assert!(g.state.grants.iter().all(|r| r.state == GrantState::Ended), "{:?}", g.state.grants);
}

#[test]
fn a_finished_task_is_not_said_to_be_stuck() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.finish(id);
    assert!(g.by("Lead", asks(DecisionKind::Stuck, id, &[])).is_err());
    // Something else about it can still be asked, and moves nothing.
    g.by("Lead", asks(DecisionKind::Publish, id, &[id])).unwrap();
    assert_eq!(g.is(id), TaskState::Done);
    g.answer(&g.question(id), "allow").unwrap();
    assert_eq!(g.is(id), TaskState::Done);
}

#[test]
fn a_standing_access_answers_the_requests_that_already_wait() {
    let mut g = Game::new(3, 1);
    g.state.delegation.by_request = vec!["flows/**".into()];
    let ids = [g.add("Menu"), g.add("Tables"), g.add("Orders")];
    g.start_all();
    let request = |g: &mut Game, id: u32, target: &str| {
        let who = g.holder(id).unwrap().to_owned();
        g.by(&who, access(id, target)).unwrap().unwrap()
    };
    let escalate = |g: &mut Game, grant: &str| {
        let revision = g.state.grants.iter().find(|r| r.id == grant).unwrap().revision;
        let answer = GrantAnswer::Escalate;
        g.by("Lead", FactoryAction::AnswerAccess { grant: grant.into(), revision, answer, note: None }).unwrap();
    };
    for (n, id) in ids.iter().enumerate() {
        let grant = request(&mut g, *id, &format!("flows/{n}.http"));
        escalate(&mut g, &grant);
        g.answer(&g.question(*id), "allow").unwrap();
    }
    let found = health::open(&g.state, g.now).remove(0).suggestion;
    assert!(matches!(found.about, HealthAbout::Asked { .. }));
    // Three more wait: two for the person, one for the Lead. And one of another kind.
    let more = ids.map(|id| request(&mut g, id, &format!("flows/more-{id}.http")));
    escalate(&mut g, &more[0]);
    escalate(&mut g, &more[1]);
    let secret = request(&mut g, ids[2], ".env");
    assert_eq!(g.state.waiting().count(), 3);
    let allow = FactoryAction::AnswerSuggestion { suggestion: found.id, answer: SuggestionAnswer::Accept };
    g.you(allow).unwrap();
    let made = g.state.changes.last().unwrap().id.clone();
    let state = |g: &Game, id: &str| g.state.grants.iter().find(|r| r.id == id).unwrap().state;
    assert_eq!([0, 1, 2].map(|n| state(&g, &more[n])), [GrantState::Active; 3]);
    assert_eq!(state(&g, &secret), GrantState::Escalated);
    assert_eq!(g.state.waiting().map(|d| d.task).collect::<Vec<_>>(), [Some(ids[2])]);
    // Taken back, it is over for them as well.
    g.you(FactoryAction::UndoChange { change: made }).unwrap();
    assert_eq!([0, 1, 2].map(|n| state(&g, &more[n])), [GrantState::Revoked; 3]);
}

#[test]
fn a_tester_comes_and_goes_while_the_others_test() {
    let mut g = Game::new(3, 1);
    let ids = [g.add("Menu"), g.add("Tables"), g.add("Orders")];
    g.start_all();
    for id in ids {
        g.hand_over(id, &["src/a.ts"]).unwrap();
    }
    g.start_all();
    assert_eq!(at_test(&g.state), 1);
    let found = health::one_more(&g.state, Role::Tester, g.now);
    g.change(&Actor::Person, "answerSuggestion", None, |c| heal::accept(c, found)).unwrap();
    assert_eq!(at_test(&g.state), 2, "the new one takes what waits");
    g.start_all();
    let made = g.state.changes.last().unwrap().id.clone();
    g.you(FactoryAction::UndoChange { change: made }).unwrap();
    assert_eq!((g.state.limits.testers, at_test(&g.state)), (1, 2), "nobody at work is taken off");
    let at_it: Vec<u32> = ids.into_iter().filter(|id| g.holder(*id).is_some()).collect();
    g.report(at_it[0], &[]).unwrap();
    assert_eq!(at_test(&g.state), 1);
    g.report(at_it[1], &[]).unwrap();
    assert_eq!(at_test(&g.state), 1, "the third has its turn");
    let there = |m: &&Member| m.role == Role::Tester && m.state != MemberState::Gone;
    assert_eq!(g.state.members.iter().filter(there).count(), 1);
}

// ---------------------------------------------------------------------------------------------
// Jira and pull requests

#[test]
fn a_ticket_changes_while_its_task_is_built() {
    let mut g = Game::new(2, 1);
    let two = |status: &str| {
        vec![mirrored("ORD-1", status, TaskState::Planned), mirrored("ORD-2", "ToDo", TaskState::Planned)]
    };
    g.jira(two("ToDo"));
    let ids = [g.of_ticket("ORD-1"), g.of_ticket("ORD-2")];
    for id in ids {
        g.you(FactoryAction::HandToTeam { task: id, repository: None }).unwrap();
        assert!(g.you(FactoryAction::HandToTeam { task: id, repository: None }).is_err(), "it is handed over once");
        let change = TaskChange { checks: Some(vec!["It opens".into()]), ..TaskChange::default() };
        let revision = g.task(id).card.revision;
        g.by("Lead", FactoryAction::EditTask { task: id, revision, change }).unwrap();
    }
    assert_eq!(ids.map(|id| g.is(id)), [TaskState::Building; 2]);
    g.start_all();
    let holders = ids.map(|id| g.holder(id).map(str::to_owned));
    g.jira(two("ToDo"));
    g.jira(two("In Review"));
    assert_eq!(g.state.tasks.len(), 2, "a ticket the team has gets no second card");
    assert!(g.task(ids[0]).card.update.is_some() && g.task(ids[1]).card.update.is_none());
    // Jira does not know them for a while, and then again.
    g.jira(vec![]);
    g.jira(two("Done"));
    assert_eq!(ids.map(|id| g.is(id)), [TaskState::Building; 2], "the team's work goes its own way");
    assert_eq!(ids.map(|id| g.holder(id).map(str::to_owned)), holders);
    g.you(aside(ids[0])).unwrap();
    g.jira(two("ToDo"));
    assert!(g.task(ids[0]).is_aside() && g.state.tasks.len() == 2);
}

#[test]
fn a_ticket_that_is_not_followed_is_handed_over_whole() {
    let mut g = Game::new(1, 1);
    g.jira(vec![mirrored("ORD-1", "ToDo", TaskState::Planned)]);
    let id = g.of_ticket("ORD-1");
    g.you(aside(id)).unwrap();
    g.you(FactoryAction::HandToTeam { task: id, repository: None }).unwrap();
    assert!(!g.task(id).is_aside(), "the team has it, so it is on the board");
    assert_eq!(g.is(id), TaskState::Planned);
}

/// A task whose pull request is open.
fn out_for_review() -> (Game, u32) {
    let mut g = Game::by_pull_request(1, 1);
    let id = g.add("Sign in");
    g.finds_ticket(id, false).unwrap();
    g.passed(id);
    g.answer(&g.question(id), "open").unwrap();
    let e = g.begin(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).unwrap();
    let how = g.done(&e);
    g.end(&e, how);
    assert_eq!(g.is(id), TaskState::Review);
    (g, id)
}

#[test]
fn a_task_set_aside_stays_aside_whatever_its_pull_request_does() {
    let (mut g, id) = out_for_review();
    g.you(aside(id)).unwrap();
    g.review_seen(id, update(PullRequestState::Open, &[3]));
    assert!(g.task(id).is_aside() && g.task(id).rounds.len() == 1);
    let conflict = g.task(id).card.pull_request.as_ref().map(|p| p.pushed.clone());
    g.review_seen(id, ReviewUpdate { conflict, ..update(PullRequestState::Open, &[]) });
    assert!(g.task(id).is_aside() && g.questions(id).is_empty());
    // Back on the board, the comment is still there to be worked on.
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!(g.is(id), TaskState::Review);
    g.review_seen(id, update(PullRequestState::Open, &[3]));
    assert_eq!((g.is(id), g.task(id).rounds.len()), (TaskState::Building, 2));
}

#[test]
fn a_pull_request_abandoned_while_its_task_is_aside_is_asked_about_when_it_is_back() {
    let (mut g, id) = out_for_review();
    g.you(aside(id)).unwrap();
    g.review_seen(id, update(PullRequestState::Abandoned, &[]));
    assert!(g.task(id).is_aside() && g.questions(id).is_empty());
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!(g.is(id), TaskState::NeedsYou);
    assert!(g.question(id).id.starts_with("abandoned-"));
    assert!(
        !g.effects.iter().any(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })),
        "nobody said open it again"
    );
    g.answer(&g.question(id), "stop").unwrap();
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert!(g.question(id).id.starts_with("abandoned-"), "it is asked again and nothing is opened");
}

#[test]
fn a_pull_request_that_opens_after_its_task_was_set_aside_brings_nothing_back() {
    let mut g = Game::by_pull_request(1, 1);
    let id = g.add("Sign in");
    g.finds_ticket(id, false).unwrap();
    g.passed(id);
    g.answer(&g.question(id), "open").unwrap();
    let e = g.begin(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).unwrap();
    g.you(aside(id)).unwrap();
    let how = g.done(&e);
    g.end(&e, how);
    assert!(g.task(id).is_aside() && g.task(id).card.pull_request.is_some(), "it is on the record");
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!(g.is(id), TaskState::Review);
    // And when it fails instead, nobody is asked about what they put away.
    let mut g = Game::by_pull_request(1, 1);
    let id = g.add("Sign in");
    g.finds_ticket(id, false).unwrap();
    g.passed(id);
    g.answer(&g.question(id), "open").unwrap();
    let e = g.begin(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).unwrap();
    g.you(aside(id)).unwrap();
    g.fail_for_good(&e);
    assert!(g.task(id).is_aside() && g.questions(id).is_empty());
}

#[test]
fn a_pull_request_abandoned_while_a_new_round_is_pushed_to_it_is_asked_about() {
    let (mut g, id) = out_for_review();
    g.review_seen(id, update(PullRequestState::Open, &[1]));
    g.built(id);
    g.report(id, &[]).unwrap();
    let push = g.begin(|e| matches!(e.kind, EffectKind::PushUpdate { .. })).unwrap();
    g.review_seen(id, update(PullRequestState::Abandoned, &[1]));
    let how = g.done(&push);
    g.end(&push, how);
    assert_eq!(g.is(id), TaskState::NeedsYou);
    assert!(g.question(id).id.starts_with("abandoned-"));
    g.answer(&g.question(id), "open").unwrap();
    g.goes_out();
    assert_eq!(g.is(id), TaskState::Review);
}

#[test]
fn what_is_pushed_to_a_pull_request_that_was_merged_meanwhile_gets_its_own() {
    let (mut g, id) = out_for_review();
    g.review_seen(id, update(PullRequestState::Open, &[1]));
    g.built(id);
    g.report(id, &[]).unwrap();
    let push = g.begin(|e| matches!(e.kind, EffectKind::PushUpdate { .. })).unwrap();
    let merge_commit = Some("merged-a".to_owned());
    g.review_seen(id, ReviewUpdate { merge_commit, ..update(PullRequestState::Merged, &[1]) });
    let how = g.done(&push);
    g.end(&push, how);
    assert_eq!(g.task(id).card.pull_request.as_ref().unwrap().candidate, "A");
    assert_eq!(g.question(id).id, decide::pull_request_id(id, "B"));
    g.answer(&g.question(id), "open").unwrap();
    g.goes_out();
    assert_eq!(g.is(id), TaskState::Review);
    assert_eq!(g.task(id).card.pull_request.as_ref().unwrap().candidate, "B");
}

/// The person changes their mind while the pull request opens, and the next round is done first.
#[test]
fn a_pull_request_that_opens_late_gets_what_was_built_since() {
    let mut g = Game::by_pull_request(1, 1);
    let id = g.add("Sign in");
    g.finds_ticket(id, false).unwrap();
    g.passed(id);
    g.answer(&g.question(id), "open").unwrap();
    let e = g.begin(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).unwrap();
    let how = g.done(&e);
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
    g.you(FactoryAction::SendPins { task: id, pins: vec![PinDraft { text: "Rounder".into(), pin }] }).unwrap();
    g.hand_over(id, &["src/a.ts"]).unwrap();
    let start = g.begin(is_start).unwrap();
    let started = g.done(&start);
    g.end(&start, started);
    g.report(id, &[]).unwrap();
    assert_eq!(g.question(id).id, decide::pull_request_id(id, "B"));
    g.end(&e, how);
    assert_eq!(g.questions(id), [], "it was agreed to go out");
    assert!(g.effects.iter().any(|e| e.kind == EffectKind::PushUpdate { candidate: "B".into() }));
    g.goes_out();
    assert_eq!(g.is(id), TaskState::Review);
    assert_eq!(g.task(id).card.pull_request.as_ref().unwrap().candidate, "B");
}

#[test]
fn a_colleagues_pull_request_and_the_teams_tasks_keep_apart() {
    let (mut g, own) = out_for_review();
    g.you(FactoryAction::StartReview { pull_request: 8790 }).unwrap();
    g.you(FactoryAction::StartReview { pull_request: 8790 }).unwrap();
    let theirs = reviewing::card_of(&g.state, 8790).unwrap();
    g.start_all();
    assert_eq!(g.state.tasks.len(), 2, "asked for twice, it is one card");
    let thread = |id: u32| PullRequestThread {
        id,
        state: TaskThreadStatus::Active,
        path: None,
        line: None,
        url: String::new(),
        comments: vec![PullRequestComment { id: 1, author: "Ida".into(), me: false, text: "Look".into(), at_ms: None }],
    };
    let read = PullRequestReading { threads: vec![thread(3)], ..reading(PullRequestState::Open) };
    g.change(&Actor::Host, "their pull request", None, |c| reviewing::seen(c, theirs, read)).unwrap();
    assert!(g.task(own).comments.is_empty() && g.task(theirs).comments.len() == 1);
    // A thread with the same number on the team's own pull request is another thread.
    let before = g.task(theirs).clone();
    g.review_seen(own, update(PullRequestState::Open, &[3]));
    assert_eq!((g.is(own), g.is(theirs)), (TaskState::Building, TaskState::Review));
    assert_eq!(g.task(theirs).comments, before.comments);
    assert!(g.state.messages.iter().filter(|m| m.task == Some(theirs)).all(|m| !m.text.contains("Please rename")));
    let next = g.add("Bills");
    assert!(g.you(FactoryAction::HandToTeam { task: theirs, repository: None }).is_err() && g.holder(theirs).is_none());
    let _ = next;
}

// ---------------------------------------------------------------------------------------------
// Set aside, paused, undone, stored

#[test]
fn set_aside_and_back_is_as_it_was() {
    // Somebody builds it.
    let mut g = Game::new(2, 1);
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    g.start_all();
    g.you(aside(b)).unwrap();
    assert!(g.holder(b).is_none() && g.snapshot().set_aside.iter().any(|c| c.id == b));
    g.you(aside(b)).unwrap();
    g.you(FactoryAction::TakeBack { task: b }).unwrap();
    g.you(FactoryAction::TakeBack { task: b }).unwrap();
    assert_eq!((g.is(b), g.holder(b)), (TaskState::Building, Some("Builder-2")));
    assert_eq!(g.holder(a), Some("Builder-1"));

    // It asks the person what only they can say: the question comes back with it.
    g.by("Lead", asks(DecisionKind::Protected, a, &[a])).unwrap();
    let d = g.question(a);
    g.you(aside(a)).unwrap();
    assert_eq!(g.state.waiting().count(), 0);
    assert_eq!(g.answer(&d, "allow").unwrap_err().kind, ErrorKind::OutOfSync);
    g.you(FactoryAction::TakeBack { task: a }).unwrap();
    assert_eq!((g.is(a), g.holder(a)), (TaskState::NeedsYou, None), "nobody goes on without the answer");
    assert_eq!((g.question(a).id, g.question(a).question), (d.id.clone(), d.question.clone()));
    assert_eq!(g.answer(&d, "allow").unwrap_err().kind, ErrorKind::OutOfSync, "that one was read before");
    g.answer(&g.question(a), "allow").unwrap();
    assert_eq!(g.is(a), TaskState::Building);
}

#[test]
fn a_merge_that_waits_for_the_person_still_does_after_an_undo() {
    let (mut g, _, b) = collided();
    let d = g.question(b);
    g.you(aside(b)).unwrap();
    g.you(FactoryAction::TakeBack { task: b }).unwrap();
    assert_eq!((g.is(b), g.question(b).id), (TaskState::NeedsYou, d.id));
    g.answer(&g.question(b), "takeBranch").unwrap();
    g.finish(b);
}

#[test]
fn a_request_for_access_can_be_answered_after_an_undo() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.start_all();
    g.by("Builder-1", access(id, ".env")).unwrap();
    g.you(aside(id)).unwrap();
    assert_eq!(g.state.waiting().count(), 0);
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!(g.is(id), TaskState::Building, "it goes on while that waits");
    let d = g.question(id);
    g.answer(&d, "allow").unwrap();
    assert_eq!(g.state.grants[0].state, GrantState::Active);
}

#[test]
fn work_that_could_not_be_started_asks_again_after_an_undo_and_can_be_given_to_another() {
    let mut g = Game::new(2, 1);
    let id = g.add("Sign in");
    let e = g.begin(is_start).unwrap();
    g.fail_for_good(&e);
    let d = g.question(id);
    g.you(aside(id)).unwrap();
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert_eq!((g.is(id), g.question(id).id), (TaskState::NeedsYou, d.id));
    g.by("Lead", FactoryAction::Assign { task: id, member: "Builder-2".into() }).unwrap();
    assert_eq!((g.is(id), g.holder(id), g.questions(id).len()), (TaskState::Building, Some("Builder-2"), 0));
}

#[test]
fn a_step_that_fails_late_says_nothing_about_who_has_the_task_now() {
    // The host fails to start somebody who no longer has the task.
    let mut g = Game::new(2, 1);
    let id = g.add("Sign in");
    let e = g.begin(is_start).unwrap();
    g.by("Lead", FactoryAction::Assign { task: id, member: "Builder-2".into() }).unwrap();
    g.start_all();
    g.fail_for_good(&e);
    assert_eq!((g.is(id), g.holder(id)), (TaskState::Building, Some("Builder-2")));
    assert_eq!(g.state.waiting().count(), 0);
    // And of one that was set aside.
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    let e = g.begin(is_start).unwrap();
    g.you(aside(id)).unwrap();
    g.end(&e, EffectOutcome::Unclear { reason: "It was cut off".into() });
    assert!(g.task(id).is_aside() && g.state.waiting().count() == 0);
    // A merge that fails after the person asked for something else doesn't stop the new round.
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.passed(id);
    let e = g.begin(is_merge).unwrap();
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
    g.you(FactoryAction::SendPins { task: id, pins: vec![PinDraft { text: "Nicer".into(), pin }] }).unwrap();
    g.start_all();
    g.fail_for_good(&e);
    assert_eq!((g.is(id), g.state.waiting().count()), (TaskState::Building, 0));
}

#[test]
fn a_task_set_aside_or_asking_already_is_not_said_to_be_stuck() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.start_all();
    g.you(aside(id)).unwrap();
    let stuck = FactoryAction::Stuck { task: id, reason: "I can't solve it".into() };
    assert!(g.by("Lead", stuck.clone()).is_err());
    assert!(g.by("Lead", asks(DecisionKind::Stuck, id, &[])).is_err());
    assert!(g.task(id).is_aside() && g.state.waiting().count() == 0);
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    g.by("Lead", asks(DecisionKind::Protected, id, &[id])).unwrap();
    assert!(g.by("Lead", stuck).is_err());
    assert_eq!(g.questions(id).len(), 1);
}

#[test]
fn three_pause_and_go_on_from_where_they_were() {
    let mut g = Game::new(3, 1);
    let ids = [g.add("Menu"), g.add("Tables"), g.add("Orders")];
    g.start_all();
    let next = g.add("Bills");
    let holders = ids.map(|id| g.holder(id).map(str::to_owned));
    g.you(FactoryAction::Pause { reason: None }).unwrap();
    g.you(FactoryAction::Pause { reason: None }).unwrap();
    assert_eq!(g.effects.iter().filter(|e| e.kind == EffectKind::PauseAll).count(), 1);
    // The person moves work while nothing runs. Nobody starts before they say so, and the Lead leaves
    // the board alone.
    g.you(aside(ids[2])).unwrap();
    let assign = FactoryAction::Assign { task: ids[1], member: holders[2].clone().unwrap() };
    assert_eq!(g.by("Lead", assign.clone()).unwrap_err().message, policy::PAUSED);
    g.you(assign).unwrap();
    g.tick(3.0 * LEASE_MS);
    assert!(g.state.tasks.values().all(|t| t.failed_restarts == 0), "a pause is nobody's silence");
    assert_eq!(g.is(next), TaskState::Planned);
    g.crash(false);
    assert!(g.state.paused);
    g.you(FactoryAction::Resume).unwrap();
    g.you(FactoryAction::Resume).unwrap();
    assert_eq!(g.effects.iter().filter(|e| e.kind == EffectKind::ResumeAll).count(), 1);
    assert_eq!((g.holder(ids[0]), g.holder(ids[1])), (holders[0].as_deref(), holders[2].as_deref()));
    assert_eq!(g.is(next), TaskState::Building, "there is a place now");
    g.start_all();
    [ids[0], ids[1], next].iter().for_each(|id| g.finish(*id));
}

#[test]
fn a_task_taken_back_while_paused_waits_for_the_resume() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.start_all();
    g.you(aside(id)).unwrap();
    g.you(FactoryAction::Pause { reason: None }).unwrap();
    g.you(FactoryAction::TakeBack { task: id }).unwrap();
    assert!(!g.effects.iter().any(is_start));
    let _ = g.by("Lead", FactoryAction::Assign { task: id, member: "Builder-1".into() });
    assert!(!g.effects.iter().any(is_start), "nobody starts while it is paused");
    g.you(FactoryAction::Resume).unwrap();
    g.finish(id);
}

#[test]
fn an_undone_order_leaves_what_the_person_ordered_since() {
    let mut g = Game::new(1, 1);
    let first = g.add("One");
    let [a, b, c] = [g.add("Two"), g.add("Three"), g.add("Four")];
    g.by("Lead", FactoryAction::OrderPlanned { tasks: vec![c, b, a] }).unwrap();
    let change = g.state.changes.last().unwrap().id.clone();
    let order = |g: &Game| {
        let planned = |t: &&TaskCard| t.state == TaskState::Planned;
        g.snapshot().cards.iter().filter(planned).map(|t| t.id).collect::<Vec<_>>()
    };
    // Something new came and one started: the rest goes back to what it was.
    let mut early = g.clone();
    let d = early.add("Five");
    early.finish(first);
    assert_eq!(order(&early), [b, a, d]);
    early.you(FactoryAction::UndoChange { change: change.clone() }).unwrap();
    assert_eq!(order(&early), [a, b, d]);
    // The person ordered them since: that stands, and the Undo says so.
    g.you(FactoryAction::OrderPlanned { tasks: vec![b, c, a] }).unwrap();
    assert!(g.you(FactoryAction::UndoChange { change }).is_err());
    assert_eq!(order(&g), [b, c, a]);
}

#[test]
fn a_landing_told_late_makes_no_second_version() {
    let mut g = Game::new(1, 1);
    let id = g.add("Sign in");
    g.passed(id);
    let e = g.begin(is_merge).unwrap();
    let first = landing("first", g.now);
    g.end(&e, EffectOutcome::Integrated { landing: first.clone() });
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
    g.you(FactoryAction::SendPins { task: id, pins: vec![PinDraft { text: "Nicer".into(), pin }] }).unwrap();
    g.finish(id);
    assert_eq!(g.state.versions.len(), 2);
    g.host("late", |c| super::outcome(c, &e, EffectOutcome::Integrated { landing: first }, false).unwrap());
    assert_eq!(g.state.versions.len(), 2);
    assert_eq!(g.task(id).card.version, Some(2));
}

// ---------------------------------------------------------------------------------------------
// The same thing twice

/// What a second delivery of the same action does when it has a request id of its own. The same id
/// gives the first answer again, whatever the action (`factory::tests`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Twice {
    /// It is refused, or finds nothing left to do.
    Nothing,
    /// It is said, written or made once more: nobody could tell it from a new one.
    More,
}

/// Every kind of action is one or the other. A new kind does not compile before somebody decides.
fn twice(action: &FactoryAction) -> Twice {
    use FactoryAction as A;
    match action {
        // What is said, asked, noted or made is there twice.
        A::StandupAsk { .. }
        | A::StandupWrite { .. }
        | A::OverviewAsk { .. }
        // It swaps the words with those before.
        | A::OverviewUndo { .. }
        | A::OverviewWrite { .. }
        | A::ProposeRule { .. }
        | A::CleanUp { .. }
        | A::Post { .. }
        | A::AskLead { .. }
        | A::AskInTask { .. }
        | A::PassToTeam { .. }
        | A::SendPins { .. }
        | A::AddCriterion { .. }
        | A::Tell { .. }
        | A::CommentReply { .. }
        | A::CommentWrite { .. }
        | A::CommentPostNow { .. }
        | A::CommentSend { .. }
        | A::CommentOnLine { .. }
        | A::CommentAnswer { .. }
        | A::CommentCheck { .. }
        | A::CommentReport { .. }
        | A::AddTask { .. }
        | A::Restart { .. }
        | A::RunChecks { .. }
        | A::AskAboutTicket { .. }
        | A::DraftComment { .. }
        | A::NoteTouches { .. }
        | A::ReadReviewAgain { .. }
        | A::DraftReview { .. }
        | A::AddFinding { .. }
        | A::RestoreVersion { .. }
        | A::AssignEdit { .. }
        | A::RecreateWorkspace { .. }
        | A::RecordChange { .. }
        | A::AddSpecialist { .. }
        | A::ReplaceMember { .. }
        | A::FinishGoal { .. }
        | A::Remember { .. }
        | A::UpdateSkill { .. }
        | A::RollBackSkill { .. }
        | A::ChooseSkill { .. }
        | A::DesignPageAdd { .. }
        // A change of what the host stored: it is told again.
        | A::DesignDraw { .. }
        | A::DesignComment { .. }
        | A::DesignReply { .. }
        | A::DesignMix { .. }
        | A::DesignOffer { .. }
        | A::DesignCompare { .. }
        | A::DesignEntrySave { .. }
        | A::DesignAdd { .. } => Twice::More,
        A::Pause { .. }
        | A::Resume
        | A::Decide { .. }
        | A::UndoChange { .. }
        | A::SetLimits { .. }
        | A::SetDelegation { .. }
        | A::SetTeam { .. }
        | A::SetKind { .. }
        | A::SetBranch { .. }
        | A::SetPlan { .. }
        | A::AnswerProposal { .. }
        | A::ReopenProposal { .. }
        | A::AnswerSuggestion { .. }
        | A::PutBack { .. }
        | A::AnswerRule { .. }
        | A::ReopenRule { .. }
        | A::RewordRule { .. }
        | A::UndoWording { .. }
        | A::OverviewFirst { .. }
        // Asked a moment ago it is still on its way.
        | A::AskAgain { .. }
        | A::StopAnswer { .. }
        | A::CommitInclude { .. }
        | A::CommitLeaveOut { .. }
        | A::CommitDiscard { .. }
        | A::CommitMoveToTask { .. }
        | A::CommitMessage { .. }
        | A::CommitNotSecret { .. }
        | A::CommitUndo { .. }
        | A::PutBackWork { .. }
        | A::GiveBackAccess { .. }
        | A::DismissRecap
        | A::DismissResumed
        | A::StandupRefresh { .. }
        | A::StandupForm { .. }
        | A::StandupForget { .. }
        | A::StandupRemoveNote { .. }
        | A::EditMessage { .. }
        | A::ResolvePin { .. }
        | A::WaiveDefect { .. }
        | A::PickUp { .. }
        | A::PassOn { .. }
        | A::BlockDelivery { .. }
        | A::CommentPost { .. }
        | A::CommentDiscard { .. }
        | A::CommentThread { .. }
        | A::CommentLike { .. }
        | A::CommentEdit { .. }
        | A::CommentDelete { .. }
        | A::EditTask { .. }
        | A::OrderPlanned { .. }
        | A::SetAside { .. }
        | A::TakeBack { .. }
        | A::MarkDone { .. }
        | A::Reopen { .. }
        | A::TakeMerge { .. }
        | A::HandToTeam { .. }
        | A::AddRepository { .. }
        | A::SetTaskRepository { .. }
        | A::ChangeBrief { .. }
        | A::ApproveBrief { .. }
        | A::PlanAgain { .. }
        | A::WriteBrief { .. }
        | A::SayWrongRepository { .. }
        | A::MoveTask { .. }
        | A::NeedsBoth { .. }
        | A::StayHere { .. }
        | A::MakeSubTaskAgain { .. }
        | A::ReadRepositories { .. }
        | A::StopReading
        | A::GoOnReading
        | A::CorrectRepository { .. }
        | A::CorrectConnection { .. }
        | A::LeaveOut { .. }
        | A::TakeIn { .. }
        | A::AddKnowledge { .. }
        | A::TakeOutKnowledge { .. }
        | A::KnowledgeSeen { .. }
        | A::UndoKnowledge { .. }
        | A::NoticeAnswered { .. }
        | A::UnplaceTask { .. }
        | A::ApproveWork { .. }
        | A::EditTerms { .. }
        | A::RefuseWork { .. }
        | A::StopWork { .. }
        | A::TakeFromTeam { .. }
        | A::MarkSeen { .. }
        | A::DropDraft { .. }
        | A::LinkTicket { .. }
        | A::NoTicket { .. }
        | A::StartReview { .. }
        | A::StopReview { .. }
        | A::EditFinding { .. }
        | A::SetReviewVote { .. }
        | A::SendReview { .. }
        | A::HoldMember { .. }
        | A::Link { .. }
        | A::Unlink { .. }
        | A::Assign { .. }
        | A::Take { .. }
        | A::Stuck { .. }
        | A::Handover { .. }
        | A::Report { .. }
        | A::Land { .. }
        | A::SetTaskServers { .. }
        | A::AskAccess { .. }
        | A::AnswerAccess { .. }
        | A::RevokeAccess { .. }
        | A::AskPerson { .. }
        | A::SetModel { .. }
        | A::ForgetLesson { .. }
        | A::SetSkill { .. }
        | A::DesignPageChange { .. }
        | A::DesignPageRemove { .. }
        | A::DesignPagesOrder { .. }
        | A::DesignGroups { .. }
        | A::DesignFramesMove { .. }
        | A::DesignFrameChange { .. }
        | A::DesignFrameRemove { .. }
        | A::DesignPutBack { .. }
        | A::DesignMakeTask { .. }
        | A::DesignStory { .. }
        | A::DesignApprove { .. }
        | A::DesignTakeBack { .. }
        | A::DesignEntryFrom { .. }
        | A::DesignHold { .. }
        | A::DesignResolve { .. }
        | A::DesignChoose { .. }
        | A::DesignAccept { .. }
        | A::DesignBuiltBySet { .. }
        | A::DesignSampleAdd { .. } => Twice::Nothing,
    }
}

/// What of the record is another one, besides the count of changes and when somebody was last heard.
fn changed(before: &State, after: &State) -> Vec<String> {
    let of = |s: &State| {
        let mut s = s.clone();
        (s.revision, s.alive_ms, s.seen_ms) = (0, 0.0, Default::default());
        s.book.heard.clear();
        for t in s.tasks.values_mut() {
            t.card.revision = 0;
            t.lease.iter_mut().for_each(|l| l.until_ms = 0.0);
        }
        serde_json::to_value(s).unwrap()
    };
    let (before, after) = (of(before), of(after));
    let differs = |(k, v): (&String, &serde_json::Value)| {
        (before.get(k) != Some(v)).then(|| {
            let inner = v.as_object().map(|o| o.iter().filter(|(i, n)| before[k].get(i) != Some(n)).map(|(i, _)| i));
            inner.map_or_else(|| k.clone(), |i| format!("{k}: {}", i.cloned().collect::<Vec<_>>().join(", ")))
        })
    };
    after.as_object().unwrap().iter().filter_map(differs).collect()
}

impl Game {
    /// Does it, and once more as a second window or another try would.
    #[track_caller]
    fn twice(&mut self, actor: &Actor, action: FactoryAction) -> Option<String> {
        let what = name_of(&action);
        let made = self.act(actor, action.clone()).unwrap_or_else(|e| panic!("{what}: {}", e.message));
        self.once_more(actor, action);
        made
    }

    #[track_caller]
    fn once_more(&mut self, actor: &Actor, action: FactoryAction) {
        // It is back with the question it had, and taking it back now means "try again".
        if matches!(action, FactoryAction::TakeBack { task } if self.is(task) == TaskState::NeedsYou) {
            return;
        }
        let (before, effects) = (self.state.clone(), self.effects.len());
        let refused = self.act(actor, action.clone()).is_err();
        if refused || twice(&action) == Twice::Nothing {
            let changed = changed(&before, &self.state);
            let what = name_of(&action);
            assert!(changed.is_empty(), "{what} did something twice: {changed:?}");
            assert_eq!(self.effects.len(), effects, "{what} has the host do something twice");
        }
    }
}

#[test]
fn what_the_person_does_twice_happens_once() {
    let person = Actor::Person;
    let mut g = Game::new(2, 1);
    g.state.delegation.auto_land = false;
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    let rest = [g.add("Bills"), g.add("Menu"), g.add("Photos")];
    g.start_all();
    g.twice(&person, FactoryAction::Pause { reason: Some("Lunch".into()) });
    g.twice(&person, FactoryAction::Resume);
    g.start_all();
    g.twice(&person, FactoryAction::OrderPlanned { tasks: vec![rest[2], rest[0]] });
    g.twice(&person, aside(rest[0]));
    g.twice(&person, FactoryAction::TakeBack { task: rest[0] });
    g.twice(&person, FactoryAction::HoldMember { member: "Builder-1".into(), hold: true });
    g.twice(&person, FactoryAction::HoldMember { member: "Builder-1".into(), hold: false });
    let limits = Limits { builders: 1, ..g.state.limits.clone() };
    g.twice(&person, FactoryAction::SetLimits { limits });
    let delegation = Delegation { by_request: vec!["flows/**".into()], ..g.state.delegation.clone() };
    g.twice(&person, FactoryAction::SetDelegation { delegation });
    let revision = g.task(rest[1]).card.revision;
    let change = TaskChange { goal: Some("One page".into()), ..TaskChange::default() };
    g.twice(&person, FactoryAction::EditTask { task: rest[1], revision, change });
    g.twice(&person, FactoryAction::Link { task: a, kind: LinkKind::Related, to: b, message: None, note: None });
    let link = g.task(a).links[0].id.clone();
    g.twice(&person, FactoryAction::Unlink { task: a, link });
    g.twice(&person, FactoryAction::MarkSeen { tasks: vec![a, b] });
    g.twice(&person, FactoryAction::DismissRecap);
    g.twice(&person, FactoryAction::DismissResumed);
    let form = FactoryAction::StandupForm { section: None, short: Some(true), people: None };
    g.twice(&person, form);

    g.twice(&person, FactoryAction::MarkDone { tasks: vec![rest[1]], message: None });
    g.twice(&person, FactoryAction::Reopen { tasks: vec![rest[1]], message: None });

    g.passed(a);
    let d = g.question(a);
    g.twice(&person, decide(&d, "keep"));
    g.land(a);
    assert_eq!(g.state.versions.len(), 1);
    g.passed(b);
    let d = g.question(b);
    g.twice(&person, decide(&d, "stop"));
    assert!(g.task(b).is_aside());
}

#[test]
fn what_a_member_does_twice_happens_once() {
    let mut g = Game::new(2, 1);
    g.state.delegation.by_request = vec!["flows/**".into()];
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    g.start_all();
    let (builder, other) = (member(&g.state, "Builder-1"), member(&g.state, "Builder-2"));
    g.twice(&builder, FactoryAction::Take { task: a });
    let grant = g.twice(&builder, access(a, "flows/a.http")).unwrap();
    let allow = |g: &Game, id: &str| FactoryAction::AnswerAccess {
        grant: id.into(),
        revision: g.state.grants.iter().find(|r| r.id == id).unwrap().revision,
        answer: GrantAnswer::ApproveForTask,
        note: None,
    };
    let action = allow(&g, &grant);
    g.twice(&lead(), action);
    g.twice(&lead(), FactoryAction::RevokeAccess { grant });
    g.twice(&other, FactoryAction::Stuck { task: b, reason: "Two prices".into() });
    let delivery = open_deliveries(&g.state, "Lead").pop().unwrap();
    g.twice(&lead(), FactoryAction::PickUp { delivery });
    g.twice(&lead(), FactoryAction::TakeBack { task: b });
    g.start_all();
    g.twice(&lead(), asks(DecisionKind::Protected, b, &[b]));
    g.answer(&g.question(b), "allow").unwrap();
    g.start_all();

    // The answer to a handover or a report got lost, so it is sent again.
    let facts = facts("commit-a", &["src/a.ts"]);
    let action = FactoryAction::Handover { task: a, note: String::new(), tests: vec![], person: None };
    let hands = |g: &mut Game| g.change(&builder, "handover", Some(facts.clone()), |c| apply(c, action.clone()));
    hands(&mut g).unwrap();
    let before = g.state.clone();
    assert!(hands(&mut g).is_err() || changed(&before, &g.state).is_empty());
    assert_eq!(g.task(a).candidates.len(), 1);
    g.start_all();
    let tester = member(&g.state, "Tester-1");
    let action = g.results(a, &[0]);
    g.twice(&tester, action);
    assert_eq!((g.task(a).card.returns, g.task(a).card.checks_failed), (1, 1));
    g.start_all();
    g.hand_over(a, &["src/a.ts"]).unwrap();
    g.start_all();
    let action = g.results(a, &[]);
    g.twice(&tester, action);
    g.once_more(&lead(), FactoryAction::Land { task: a });
    assert_eq!(g.effects.iter().filter(|e| is_merge(e)).count(), 1);
    g.land(a);
    g.once_more(&lead(), FactoryAction::Land { task: a });
    g.twice(&lead(), FactoryAction::Assign { task: b, member: g.holder(b).unwrap().to_owned() });
    let to = if g.holder(b) == Some("Builder-1") { "Builder-2" } else { "Builder-1" };
    g.twice(&lead(), FactoryAction::Assign { task: b, member: to.into() });
}

#[test]
fn what_is_done_to_a_ticket_twice_happens_once() {
    let person = Actor::Person;
    let mut g = Game::by_pull_request(1, 1);
    g.jira(vec![mirrored("ORD-1", "ToDo", TaskState::Planned), mirrored("ORD-2", "ToDo", TaskState::Planned)]);
    let id = g.of_ticket("ORD-1");
    let text = "I look at it today.".to_owned();
    g.twice(&lead(), FactoryAction::DraftComment { ticket: "ORD-2".into(), text });
    g.twice(&person, FactoryAction::DropDraft { ticket: "ORD-2".into() });
    let files = vec!["src/a.ts".to_owned()];
    g.twice(&lead(), FactoryAction::NoteTouches { ticket: "ORD-2".into(), endpoints: vec![], files });
    g.twice(&person, FactoryAction::HandToTeam { task: id, repository: None });
    // The only Builder is busy, so the next task is linked and waits.
    let busy = g.add("Sign in");
    g.finds_ticket(busy, true).unwrap();
    let started = g.state.changes.last().unwrap().id.clone();
    assert_eq!(g.holder(busy), Some("Builder-1"));
    let new = g.add("Bills");
    let link = FactoryAction::LinkTicket { task: new, ticket: "ORD-3".into(), why: "The same table".into() };
    g.ticket = Some(ticket("ORD-3"));
    g.twice(&lead(), link);
    g.ticket = None;
    let change = g.state.changes.last().unwrap().id.clone();
    assert_eq!(g.is(new), TaskState::Planned);
    g.twice(&person, FactoryAction::UndoChange { change });
    assert_eq!(g.task(new).ticket, None);
    g.twice(&lead(), FactoryAction::NoTicket { task: new, why: "None is about it".into() });
    // The branch of what has started carries the key of its ticket.
    let refused = g.you(FactoryAction::UndoChange { change: started }).unwrap_err();
    assert!(refused.message.contains("started on the ticket's branch"), "{}", refused.message);
    assert!(g.task(busy).ticket.is_some());
    // What Jira says twice is said once.
    let tickets =
        vec![mirrored("ORD-1", "In Progress", TaskState::Building), mirrored("ORD-2", "Done", TaskState::Done)];
    g.jira(tickets.clone());
    let before = g.state.clone();
    g.jira(tickets);
    assert_eq!(changed(&before, &g.state), [""; 0]);
}

#[test]
fn what_is_done_in_a_review_twice_happens_once() {
    let person = Actor::Person;
    let mut g = Game::by_pull_request(1, 1);
    g.twice(&person, FactoryAction::StartReview { pull_request: 8790 });
    let id = reviewing::card_of(&g.state, 8790).unwrap();
    g.start_all();
    let finding = NewFinding { path: None, line: None, text: "Say why".into(), tag: ReviewTag::Question, why: None };
    g.you(FactoryAction::AddFinding { task: id, finding }).unwrap();
    let finding = g.task(id).review.as_ref().unwrap().findings[0].id.clone();
    let change = FindingChange { keep: Some(true), text: Some("Say why, please".into()), tag: None };
    g.twice(&person, FactoryAction::EditFinding { task: id, finding, change });
    g.twice(&person, FactoryAction::SetReviewVote { task: id, vote: ReviewVote::Approve });
    g.twice(&person, FactoryAction::SendReview { task: id });
    assert_eq!(g.effects.iter().filter(|e| e.kind == EffectKind::SendReview).count(), 1);
    g.start_all();
    g.once_more(&person, FactoryAction::SendReview { task: id });
    g.twice(&person, FactoryAction::StopReview { task: id });
}

#[test]
fn what_is_done_to_a_comment_twice_happens_once() {
    let person = Actor::Person;
    let (mut g, id) = out_for_review();
    let number = g.task(id).card.pull_request.as_ref().unwrap().id;
    let comment = comments::thread_id(number, 3, 1);
    let found = comments::Found {
        id: comment.clone(),
        author: "Noor Bakr".into(),
        text: "Please add a case".into(),
        at_ms: Some(g.now),
        thread: Some(TaskThreadStatus::Active),
        ..comments::Found::default()
    };
    let read = |g: &mut Game| {
        g.host("comments", |c| comments::sync(c, id, TaskCommentSource::PullRequest, vec![found.clone()]).unwrap());
    };
    read(&mut g);
    let before = g.state.clone();
    read(&mut g);
    assert_eq!(changed(&before, &g.state), [""; 0], "read again it is the same comment");
    g.twice(&person, FactoryAction::CommentLike { task: id, comment: comment.clone(), liked: true });
    let status = TaskThreadStatus::Pending;
    g.twice(&person, FactoryAction::CommentThread { task: id, comment: comment.clone(), status });
    g.you(FactoryAction::CommentReply { task: id, comment: comment.clone(), text: "It has one".into() }).unwrap();
    g.twice(&person, FactoryAction::CommentPost { task: id, comment: comment.clone(), resolve: false });
    let (mut other, comment) = (g.clone(), comment);
    other.you(FactoryAction::CommentReply { task: id, comment: comment.clone(), text: "Later".into() }).ok();
    if other.act(&person, FactoryAction::CommentDiscard { task: id, comment: comment.clone() }).is_ok() {
        other.once_more(&person, FactoryAction::CommentDiscard { task: id, comment });
    }
}

#[test]
fn what_health_suggests_is_done_and_taken_back_once() {
    let person = Actor::Person;
    let mut g = Game::new(3, 1);
    let ids = [g.add("Menu"), g.add("Tables"), g.add("Orders")];
    g.state.delegation.by_request = vec!["flows/**".into()];
    g.start_all();
    for id in ids {
        let who = g.holder(id).unwrap().to_owned();
        let grant = g.by(&who, access(id, &format!("flows/{id}.http"))).unwrap().unwrap();
        let revision = g.state.grants.iter().find(|r| r.id == grant).unwrap().revision;
        g.by("Lead", FactoryAction::AnswerAccess { grant, revision, answer: GrantAnswer::Escalate, note: None })
            .unwrap();
        g.answer(&g.question(id), "allow").unwrap();
    }
    let suggestion = health::open(&g.state, g.now).remove(0).suggestion.id;
    let answer = |answer| FactoryAction::AnswerSuggestion { suggestion: suggestion.clone(), answer };
    g.twice(&person, answer(SuggestionAnswer::PutOff));
    g.twice(&person, answer(SuggestionAnswer::BringBack));
    g.twice(&person, answer(SuggestionAnswer::Accept));
    let rule = g.state.book.health.rules[0].id.clone();
    g.twice(&person, FactoryAction::UndoChange { change: rule.clone() });
    g.twice(&person, FactoryAction::PutBack { rule });
    assert_eq!(g.state.book.health.rules.len(), 1);
}

/// Every action that names what it read, sent after that changed.
#[test]
fn what_was_read_before_it_changed_is_refused_whole() {
    let mut g = Game::new(2, 1);
    g.state.delegation.by_request = vec!["flows/**".into()];
    let (a, b) = (g.add("Sign in"), g.add("Search"));
    let planned = g.add("Bills");
    g.start_all();
    let stale = |g: &mut Game, actor: &Actor, action: FactoryAction| {
        let (before, what) = (g.state.clone(), name_of(&action));
        let refused = g.act(actor, action).expect_err(&what);
        assert_eq!(refused.kind, ErrorKind::OutOfSync, "{what}: {}", refused.message);
        assert_eq!(g.state, before);
    };
    let person = Actor::Person;

    let read = g.task(planned).card.revision;
    let edit = |goal: &str, revision| {
        let change = TaskChange { goal: Some(goal.into()), ..TaskChange::default() };
        FactoryAction::EditTask { task: planned, revision, change }
    };
    g.act(&lead(), edit("Two pages", read)).unwrap();
    stale(&mut g, &person, edit("One page", read));

    let builder = member(&g.state, "Builder-1");
    let grant = g.act(&builder, access(a, "flows/a.http")).unwrap().unwrap();
    let revision = g.state.grants[0].revision;
    let answer = |answer| FactoryAction::AnswerAccess { grant: grant.clone(), revision, answer, note: None };
    g.act(&lead(), answer(GrantAnswer::Escalate)).unwrap();
    stale(&mut g, &lead(), answer(GrantAnswer::ApproveOnce));

    let d = g.question(a);
    g.you(aside(a)).unwrap();
    stale(&mut g, &person, decide(&d, "allow"));

    g.built(b);
    let tester = member(&g.state, "Tester-1");
    let late = g.results(b, &[]);
    g.report(b, &[1]).unwrap();
    g.start_all();
    g.hand_over(b, &["src/b.ts"]).unwrap();
    g.start_all();
    stale(&mut g, &tester, late);

    let plan = |outcome: &str| {
        let change = PlanChange { outcome: Some(outcome.into()), ..PlanChange::default() };
        FactoryAction::SetPlan { revision: 1, change }
    };
    g.state.plan.revision = 1;
    g.you(plan("People book a table")).unwrap();
    stale(&mut g, &person, plan("People order"));
}

/// Every place at which the host can go down while it makes a repository ready.
#[test]
fn a_crash_while_a_repository_is_prepared_loses_nothing() {
    let is_prepare = |e: &Effect| matches!(e.kind, EffectKind::PrepareRepository { .. });
    for step in 0..4 {
        let mut g = Game::new(2, 1);
        let mut there = crate::repositories::tests::payments(&g.state);
        there.work = RepositoryWork::ReadOnly;
        g.state.repositories.push(there);
        let task = NewTask { repository: Some("payments".into()), ..new_task("Refund") };
        let id: u32 = g.act(&lead(), FactoryAction::AddTask { task }).unwrap().unwrap().parse().unwrap();
        g.act(&lead(), FactoryAction::NoTicket { task: id, why: "None is about it".into() }).unwrap();
        if step == 0 {
            g.crash(false);
        }
        let d = g.state.waiting().next().unwrap().clone();
        g.answer(&d, "approve").unwrap();
        if step == 1 {
            g.crash(false);
        }
        let mut e = g.begin(is_prepare).unwrap();
        if step == 2 {
            g.crash(false);
            e = g.begin(is_prepare).unwrap();
            assert!(e.interrupted, "the host knows to look first");
        }
        let how = g.done(&e);
        g.end(&e, how);
        if step == 3 {
            g.crash(false);
        }
        assert!(!g.effects.iter().any(is_prepare), "step {step}: it is prepared once");
        assert_eq!(g.state.repositories[0].work, RepositoryWork::Works, "step {step}");
        assert_eq!((g.is(id), g.state.waiting().count()), (TaskState::Building, 0), "step {step}");
    }
}

#[test]
fn a_task_elsewhere_goes_through_every_column_by_the_same_rules() {
    let mut g = Game::new(3, 2);
    let there = crate::repositories::tests::payments(&g.state);
    g.state.repositories.push(there);
    let home = g.add("Menu");
    let ids = ["Refund", "Receipt"].map(|title| {
        let task = NewTask { repository: Some("payments".into()), ..new_task(title) };
        let id: u32 = g.act(&lead(), FactoryAction::AddTask { task }).unwrap().unwrap().parse().unwrap();
        g.finds_ticket(id, false).unwrap();
        id
    });
    assert_eq!((g.is(ids[0]), g.is(ids[1])), (TaskState::Building, TaskState::Planned), "one place there");
    for id in ids {
        g.start_all();
        assert_eq!(g.is(id), TaskState::Building);
        g.passed(id);
        let d = g.question(id);
        g.answer(&d, "open").unwrap();
        let e = g.begin(|e| matches!(e.kind, EffectKind::OpenPullRequest { .. })).unwrap();
        let how = g.done(&e);
        g.end(&e, how);
        assert_eq!(g.is(id), TaskState::Review);
        let merge_commit = Some(format!("merged-{id}"));
        g.review_seen(id, ReviewUpdate { merge_commit, ..update(PullRequestState::Merged, &[]) });
        assert_eq!(g.is(id), TaskState::Done);
    }
    g.finish(home);
    let landed: Vec<_> = g.state.versions.iter().map(|v| (v.task, v.repository.as_deref(), v.current)).collect();
    assert_eq!(
        landed,
        [(Some(ids[0]), Some("payments"), false), (Some(ids[1]), Some("payments"), true), (Some(home), None, true)]
    );
}
