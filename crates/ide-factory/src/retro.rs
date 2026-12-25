//! What a stretch of work cost, what came back, and what to change.
//!
//! Everything here is counted from the record. A proposal names the setting it would change in its
//! id (`<retro>/testers.3`), so what is approved is exactly what was shown, and every approved one
//! can be taken back ([`crate::limits::undo`]).

use crate::change::Change;
use crate::health;
use crate::limits::{self, Resource, Undo, difference, list, money, number};
use crate::model::*;
use crate::state::{Actor, State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

const MINUTE: f64 = 60_000.0;
/// Waiting for a Tester that is worth another one.
const LONG_WAIT: f64 = 30.0 * MINUTE;
const MOST_PROPOSALS: usize = 5;
/// Fewer finished tasks say nothing about a model.
const ENOUGH_TASKS: usize = 3;

/// Nothing a look back proposes is carried out before the person approves it, by nobody.
pub(crate) const ONLY_THE_PERSON: &str = "Only the person answers what a look back proposes. It waits in Health.";

/// A check an approved proposal adds to new tasks.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandingCheck {
    /// Also the id of the [`TaskCheck`] made from it.
    pub id: String,
    pub text: String,
    /// Tasks that may touch one of these get it; every task when empty.
    pub paths: Vec<String>,
}

/// The standing checks a task gets when it is made, given where it may work.
pub fn standing_checks(state: &State, may_touch: &[String]) -> Vec<TaskCheck> {
    let applies = |c: &&StandingCheck| {
        c.paths.is_empty() || may_touch.is_empty() || c.paths.iter().any(|a| may_touch.iter().any(|b| overlap(a, b)))
    };
    state.ledger.checks.iter().filter(applies).map(task_check).collect()
}

fn task_check(check: &StandingCheck) -> TaskCheck {
    TaskCheck {
        id: check.id.clone(),
        text: check.text.clone(),
        state: CheckState::NotRun,
        note: None,
        expected: None,
        candidate: None,
        proof: Vec::new(),
        from_comment: false,
        test: None,
        untested: None,
        cause: None,
        by: None,
        at_ms: None,
    }
}

/// Applies the actions of this module; the engine has already checked who asks.
pub fn apply(change: &mut Change<'_>, action: FactoryAction) -> IdeResult<()> {
    match action {
        FactoryAction::AnswerProposal { proposal, approve } => answer(change, &proposal, approve),
        FactoryAction::ReopenProposal { proposal } => reopen(change, &proposal),
        _ => Err(IdeError::internal("not a retrospective action")),
    }
}

/// What the newest look back proposes and nobody has answered yet.
pub fn open(state: &State) -> impl Iterator<Item = &RetroProposal> {
    state.retros.last().into_iter().flat_map(|r| &r.proposals).filter(|p| p.approved.is_none())
}

fn find<'a>(state: &'a mut State, id: &str) -> Option<&'a mut RetroProposal> {
    state.retros.iter_mut().flat_map(|r| r.proposals.iter_mut()).find(|p| p.id == id)
}

fn answer(change: &mut Change<'_>, id: &str, approve: bool) -> IdeResult<()> {
    if !matches!(change.actor, Actor::Person) {
        return Err(IdeError::invalid(ONLY_THE_PERSON));
    }
    let approved = find(change.state, id).ok_or_else(|| IdeError::not_found("There is no such proposal"))?.approved;
    if approved == Some(approve) {
        return Ok(());
    }
    if !approve {
        if approved == Some(true) {
            limits::undo(change, id)?;
            if let Some(c) = change.state.changes.iter_mut().find(|c| c.id == id) {
                c.undone = true;
            }
        }
        if let Some(p) = find(change.state, id) {
            p.approved = Some(false);
            p.effect = None;
        }
        return Ok(());
    }

    let setting = Setting::parse(id).ok_or_else(|| IdeError::internal("the proposal names no setting"))?;
    let (undo, effect) = setting.carry_out(change.state, id)?;
    change.state.ledger.undo.insert(id.to_owned(), undo);
    let words = health::words_mut(change.state, id);
    words.decided_ms = Some(change.now_ms);
    // It is back with the words the person gave it.
    if let Some(text) = words.text.clone() {
        reword(change.state, id, &text);
    }
    if let Some(p) = find(change.state, id) {
        p.approved = Some(true);
        p.effect = Some(effect);
    }
    limits::refresh(change.state, change.now_ms);
    change.made = Some(id.to_owned());
    Ok(())
}

/// Takes the answer back, whichever it was: the proposal waits again.
fn reopen(change: &mut Change<'_>, id: &str) -> IdeResult<()> {
    // Out of effect first; it also refuses everybody but the person.
    answer(change, id, false)?;
    if let Some(p) = find(change.state, id) {
        p.approved = None;
        p.effect = None;
    }
    Ok(())
}

/// Called when the setting of proposal `id` was taken back.
pub(crate) fn taken_back(state: &mut State, id: &str) {
    if let Some(p) = find(state, id) {
        p.approved = Some(false);
        p.effect = Some("Taken back".into());
    }
}

/// What agents read because the proposal `id` was approved; `None` where it changed a setting.
pub(crate) fn told(state: &State, id: &str) -> Option<String> {
    let check = state.ledger.checks.iter().find(|c| c.id == id).map(|c| c.text.clone());
    check.or_else(|| match state.ledger.undo.get(id)? {
        Undo::Instruction { line, .. } => Some(line.clone()),
        _ => None,
    })
}

/// Whether the proposal `id` lets the team do something without asking.
pub(crate) fn permits(id: &str) -> bool {
    matches!(Setting::parse(id), Some(Setting::MayChange { .. }))
}

/// Puts new words where agents read what was agreed under `id`: its check, also in tasks whose
/// checks are still open, or its line in what a role is told.
pub(crate) fn reword(state: &mut State, id: &str, text: &str) {
    for check in state.ledger.checks.iter_mut().filter(|c| c.id == id) {
        check.text = text.to_owned();
    }
    let open = |t: &&mut TaskRecord| t.card.state == TaskState::Planned && !t.checks_locked;
    for check in state.tasks.values_mut().filter(open).flat_map(|t| &mut t.checks).filter(|c| c.id == id) {
        check.text = text.to_owned();
    }
    if let Some(Undo::Instruction { role, line }) = state.ledger.undo.get_mut(id) {
        let was = std::mem::replace(line, text.to_owned());
        if let Some(setup) = state.team.iter_mut().find(|s| s.role == *role) {
            let lines: Vec<&str> =
                setup.responsibility.lines().map(|l| if l.trim() == was.trim() { text } else { l }).collect();
            setup.responsibility = lines.join("\n");
        }
    }
}

/// What approving a proposal changes. Written into the proposal's id.
#[derive(Clone, Debug, PartialEq)]
enum Setting {
    /// The Builder looks for what sent this round back before it hands over.
    LookFor {
        task: u32,
        round: u32,
    },
    /// What this task had to repair is checked on every task like it.
    CheckFor {
        task: u32,
    },
    Testers(u32),
    BuilderEffort(String),
    Limit(Resource, f64),
    MayChange {
        grant: String,
    },
}

impl Setting {
    fn key(&self) -> String {
        match self {
            Self::LookFor { task, round } => format!("look.{task}.{round}"),
            Self::CheckFor { task } => format!("check.{task}"),
            Self::Testers(n) => format!("testers.{n}"),
            Self::BuilderEffort(effort) => format!("effort.{effort}"),
            Self::Limit(what, to) => format!("limit.{}.{to}", resource_name(*what)),
            Self::MayChange { grant } => format!("allow.{grant}"),
        }
    }

    fn parse(id: &str) -> Option<Self> {
        let (_, key) = id.split_once('/')?;
        let (kind, rest) = key.split_once('.')?;
        Some(match kind {
            "look" => {
                let (task, round) = rest.split_once('.')?;
                Self::LookFor { task: task.parse().ok()?, round: round.parse().ok()? }
            }
            "check" => Self::CheckFor { task: rest.parse().ok()? },
            "testers" => Self::Testers(rest.parse().ok()?),
            "effort" => Self::BuilderEffort(rest.to_owned()),
            "limit" => {
                let (what, to) = rest.split_once('.')?;
                let what = [Resource::Spend, Resource::Cpu, Resource::Memory, Resource::Disk]
                    .into_iter()
                    .find(|r| resource_name(*r) == what)?;
                Self::Limit(what, to.parse().ok()?)
            }
            "allow" => Self::MayChange { grant: rest.to_owned() },
            _ => return None,
        })
    }

    /// Changes the setting: how to take it back, and what happened in words.
    fn carry_out(&self, state: &mut State, id: &str) -> IdeResult<(Undo, String)> {
        let gone = || IdeError::unavailable("What this proposal is about is no longer in the record");
        match self {
            Self::LookFor { task, round } => {
                let record = state.tasks.get(task).ok_or_else(gone)?;
                let reason = record.rounds.iter().find(|r| r.number == *round).map(reason).ok_or_else(gone)?;
                let line = look_for(&reason, &record.may_touch);
                let setup = setup(state, Role::Builder)?;
                if !setup.responsibility.lines().any(|l| l == line) {
                    if !setup.responsibility.is_empty() {
                        setup.responsibility.push('\n');
                    }
                    setup.responsibility.push_str(&line);
                }
                Ok((Undo::Instruction { role: Role::Builder, line }, "Added to what every Builder is told".into()))
            }
            Self::CheckFor { task } => {
                let record = state.tasks.get(task).ok_or_else(gone)?;
                let check =
                    StandingCheck { id: id.to_owned(), text: check_for(record), paths: record.may_touch.clone() };
                Ok(add_check(state, check))
            }
            Self::Testers(n) => {
                let was = setup(state, Role::Tester)?.count;
                Ok((set_count(state, Role::Tester, *n)?, format!("{n} tasks tried out at once instead of {was}")))
            }
            Self::BuilderEffort(effort) => {
                let setup = setup(state, Role::Builder)?;
                let before = setup.effort.replace(effort.clone());
                Ok((
                    Undo::Effort { role: Role::Builder, before, after: effort.clone() },
                    format!("What is built from now on is built with {effort} effort"),
                ))
            }
            Self::Limit(what, to) => {
                let before = state.limits.clone();
                let mut after = before.clone();
                match what {
                    Resource::Spend => after.spend_usd = Some(*to),
                    Resource::Memory => after.memory_gb = Some(*to),
                    Resource::Disk => after.disk_gb = Some(*to),
                    Resource::Cpu => after.cpu_cores = Some(*to as u32),
                }
                set_owner_limits(state, &after);
                let effect = format!("Changed {}", difference(&before, &after));
                Ok((Undo::OwnerLimits { before, after }, effect))
            }
            Self::MayChange { grant } => {
                let target = state.grants.iter().find(|g| g.id == *grant).ok_or_else(gone)?.target.clone();
                if state.delegation.protected.iter().any(|p| overlap(p, &target)) {
                    return Err(IdeError::invalid(format!("{target} is protected")));
                }
                if !state.delegation.may_change.contains(&target) {
                    state.delegation.may_change.push(target.clone());
                }
                Ok((
                    Undo::MayChange { path: target.clone() },
                    format!("{target} is now part of what the team may change"),
                ))
            }
        }
    }
}

/// Gives every new task `check`, and those that are planned and still open.
pub(crate) fn add_check(state: &mut State, check: StandingCheck) -> (Undo, String) {
    let id = check.id.clone();
    state.ledger.checks.retain(|c| c.id != id);
    state.ledger.checks.push(check.clone());
    let mut added = 0;
    let open = |t: &&mut TaskRecord| {
        t.card.state == TaskState::Planned
            && !t.checks_locked
            && t.checks.iter().all(|c| c.id != id)
            && (check.paths.is_empty()
                || t.may_touch.is_empty()
                || check.paths.iter().any(|a| t.may_touch.iter().any(|b| overlap(a, b))))
    };
    for t in state.tasks.values_mut().filter(open) {
        t.checks.push(task_check(&check));
        t.card.checks_total = t.checks.len() as u32;
        added += 1;
    }
    let planned = if added == 0 { String::new() } else { format!(" and to {added} planned") };
    (Undo::StandingCheck { id }, format!("Added to new tasks{planned}"))
}

/// Changes how many of a role there are, and the limit with it when it is lower: the person agreed.
pub(crate) fn set_count(state: &mut State, role: Role, count: u32) -> IdeResult<Undo> {
    let before = state.limits.clone();
    let was = setup(state, role)?.count;
    let mut parts = vec![Undo::Count { role, before: was, after: count }];
    let mut after = before.clone();
    match role {
        Role::Tester => after.testers = after.testers.max(count),
        Role::Builder => after.builders = after.builders.max(count),
        _ => {}
    }
    if after != before {
        set_owner_limits(state, &after);
        parts.push(Undo::OwnerLimits { before, after });
    }
    setup(state, role)?.count = count;
    Ok(Undo::All { parts })
}

fn setup(state: &mut State, role: Role) -> IdeResult<&mut RoleSetup> {
    state.team.iter_mut().find(|s| s.role == role).ok_or_else(|| IdeError::unavailable("The team has no such role"))
}

fn set_owner_limits(state: &mut State, after: &Limits) {
    state.limits = after.clone();
    state.ledger.owner = Some(after.clone());
}

fn resource_name(what: Resource) -> &'static str {
    match what {
        Resource::Spend => "spend",
        Resource::Cpu => "cpu",
        Resource::Memory => "memory",
        Resource::Disk => "disk",
    }
}

/// What it is called in a sentence.
fn spoken(what: Resource) -> &'static str {
    if what == Resource::Cpu { "processor" } else { resource_name(what) }
}

/// The processor's name in records of versions before.
const CPU: &str = "CPU";

fn reason(round: &Round) -> String {
    let said: Vec<&str> = round.asked.iter().map(|a| a.trim()).filter(|a| !a.is_empty()).collect();
    if said.is_empty() { "no reason was recorded".into() } else { short(&said.join("; ")) }
}

fn look_for(reason: &str, paths: &[String]) -> String {
    let place = if paths.is_empty() { String::new() } else { format!(" in {}", list(paths)) };
    format!("Before you hand over a change{place}, make sure this has not come back: {reason}")
}

fn check_for(record: &TaskRecord) -> String {
    short(record.checks.first().map_or(record.card.title.as_str(), |c| c.text.as_str()))
}

/// One line of at most 160 characters: it ends up in titles and instructions.
pub(crate) fn short(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match line.char_indices().nth(160) {
        Some((at, _)) => format!("{}…", line[..at].trim_end()),
        None => line,
    }
}

/// Whether two path patterns can name the same file: their fixed beginnings lie in one line.
fn overlap(a: &str, b: &str) -> bool {
    let fixed = |p: &str| -> Vec<String> {
        p.trim_start_matches("./")
            .split('/')
            .take_while(|part| !part.contains(['*', '?', '[', '{']))
            .filter(|part| !part.is_empty())
            .map(str::to_owned)
            .collect()
    };
    fixed(a).iter().zip(fixed(b).iter()).all(|(a, b)| a == b)
}

// ---------------------------------------------------------------------------------------------
// Looking back

/// Where one task's time went between two moments, in milliseconds.
#[derive(Clone, Debug, Default, PartialEq)]
struct Spent {
    building: f64,
    fixing: f64,
    testing: f64,
    for_tester: f64,
    for_person: f64,
}

/// The retrospective of the work between `from_ms` and `now_ms`.
pub fn make(state: &State, from_ms: f64, now_ms: f64) -> IdeResult<Retro> {
    // Without an earlier one it looks back to where the work began.
    let begun = state.tasks.values().map(|t| t.created_ms).filter(|at| *at > 0.0).fold(now_ms, f64::min);
    let from_ms = from_ms.max(begun);
    let within = |at: f64| at >= from_ms && at <= now_ms;
    let done: Vec<&TaskRecord> = state.tasks.values().filter(|t| t.done_ms.is_some_and(within)).collect();
    let worked: Vec<(&TaskRecord, Spent)> = state
        .tasks
        .values()
        .map(|t| (t, spent(state, t, from_ms, now_ms)))
        .filter(|(_, s)| *s != Spent::default())
        .collect();
    if done.is_empty() && worked.is_empty() {
        return Err(IdeError::unavailable("Nothing was worked on in this time, so there is nothing to look back on"));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let sum = |f: fn(&Spent) -> f64| worked.iter().map(|(_, s)| f(s)).sum::<f64>();
    let time = [
        ("Building", RetroSpan::Building, sum(|s| s.building)),
        ("Testing", RetroSpan::Testing, sum(|s| s.testing)),
        ("Waiting to be tried out", RetroSpan::WaitingForTester, sum(|s| s.for_tester)),
        ("Fixing returns", RetroSpan::BuildingAgain, sum(|s| s.fixing)),
        ("Waiting for you", RetroSpan::WaitingForYou, sum(|s| s.for_person)),
    ]
    .into_iter()
    .filter(|(_, _, ms)| *ms > 0.0)
    .map(|(what, span, ms)| RetroTime { what: what.into(), ms, span: Some(span) })
    .collect();

    let sent_back: Vec<(&TaskRecord, &Round)> = state
        .tasks
        .values()
        .flat_map(|t| t.rounds.iter().filter(|r| r.number > 1 && within(r.asked_ms)).map(move |r| (t, r)))
        .collect();
    let mut proposals = proposals(state, &worked, &done, &sent_back, from_ms, now_ms);
    // An answer holds: the same thing is not proposed again.
    let answered: BTreeSet<String> = state
        .retros
        .iter()
        .flat_map(|r| &r.proposals)
        .filter(|p| p.approved.is_some())
        .map(|p| p.title.replacen(&format!("Raise {CPU} "), "Raise processor ", 1))
        .collect();
    proposals.retain(|p| !answered.contains(&p.title));
    proposals.truncate(MOST_PROPOSALS);
    for p in &mut proposals {
        p.id = format!("{id}/{}", p.id);
    }

    let late = found_late(state, from_ms, now_ms);
    Ok(Retro {
        title: span(from_ms, now_ms),
        from_ms,
        to_ms: now_ms,
        asked_by: "You".into(),
        done: done.len() as u32,
        time,
        returns: {
            let mut all: Vec<BriefLine> = sent_back.iter().map(|(t, r)| returned(state, t, r)).collect();
            all.extend(failed(state, from_ms, now_ms));
            all.sort_by(|a, b| a.at_ms.unwrap_or_default().total_cmp(&b.at_ms.unwrap_or_default()));
            all
        },
        late: late
            .iter()
            .map(|(accepted, repair, _)| RetroFound {
                text: state.tasks[repair].card.title.clone(),
                task: Some(*accepted),
                fixed_by: Some(*repair),
            })
            .collect(),
        found_late: late.into_iter().map(|(_, _, line)| line).collect(),
        looked_at: Some(done.len() as u32),
        models: models(state, &done),
        proposals,
        earlier: earlier(state, now_ms),
        costs: done
            .iter()
            .map(|t| {
                let cost = limits::cost_of(state, t.card.id);
                let usd = cost.usd.or(t.card.cost_usd);
                TaskCost {
                    task: t.card.id,
                    title: t.card.title.clone(),
                    usd,
                    estimate: cost.at_least && usd.is_some(),
                    done: true,
                }
            })
            .collect(),
        limits_hit: state
            .usage
            .record
            .iter()
            .rev()
            .filter(|r| within(r.at_ms) && matches!(r.kind, UsageKind::LimitReached | UsageKind::Wait))
            .map(|r| BriefLine { text: r.text.clone(), task: r.task, message: None, at_ms: Some(r.at_ms) })
            .collect(),
        access: access(state, from_ms, now_ms),
        id,
    })
}

pub(crate) type Span = (f64, f64);

fn overlap_ms(a: Span, b: Span) -> f64 {
    (a.1.min(b.1) - a.0.max(b.0)).max(0.0)
}

fn spent(state: &State, task: &TaskRecord, from_ms: f64, now_ms: f64) -> Spent {
    let mut out = Spent::default();
    let Some(started) = task.started_ms else { return out };
    let window = (from_ms, now_ms);
    let end = task.ended_ms().unwrap_or(now_ms);
    // The time the person took to answer belongs to no stage.
    let asked: Vec<Span> = state
        .decisions
        .iter()
        .filter(|d| d.task == Some(task.card.id) && d.kind != DecisionKind::Plan)
        .map(|d| (d.asked_ms.max(started), d.answered_ms.unwrap_or(now_ms).min(end)))
        .collect();
    let asked = joined(asked);
    let own = |span: Span| {
        let seen = (span.0.max(window.0), span.1.min(window.1));
        overlap_ms(span, window) - asked.iter().map(|a| overlap_ms(seen, *a)).sum::<f64>()
    };
    out.for_person = asked.iter().map(|a| overlap_ms(*a, window)).sum();

    let first = [Round {
        number: 1,
        asked_ms: started,
        ready_ms: None,
        asked: Vec::new(),
        changed: Vec::new(),
        rechecked: Vec::new(),
        cost_usd: None,
        quick: false,
    }];
    let rounds: &[Round] = if task.rounds.is_empty() { &first } else { &task.rounds };
    for (i, round) in rounds.iter().enumerate() {
        let start = if i == 0 { started } else { round.asked_ms };
        let until = rounds.get(i + 1).map_or(end, |next| next.asked_ms);
        let handed = task
            .candidates
            .iter()
            .filter(|c| c.round == round.number && c.at_ms >= start && c.at_ms <= until)
            .map(|c| c.at_ms)
            .reduce(f64::max);
        // What came back inside the round was repaired there: from each verdict to the next candidate.
        let mut again: Vec<(&Candidate, f64)> = task
            .candidates
            .iter()
            .filter(|c| c.round == round.number && c.at_ms >= start && c.at_ms <= until)
            .map(|c| (c, c.at_ms))
            .collect();
        again.sort_by(|a, b| a.1.total_cmp(&b.1));
        let mut from = start;
        let mut fixing = i > 0;
        for (candidate, at) in &again {
            let took = own((from, *at)).max(0.0);
            if fixing {
                out.fixing += took
            } else {
                out.building += took
            }
            if Some(*at) == handed {
                break;
            }
            let judged = verdict(state, task.card.id, &candidate.letter).map_or(*at, |m| m.at_ms.max(*at));
            out.testing += own((*at, judged)).max(0.0);
            from = judged;
            fixing = true;
        }
        if handed.is_none() {
            let took = own((start, until)).max(0.0);
            if i == 0 { out.building += took } else { out.fixing += took }
        }
        if let Some(handed) = handed {
            let waited: f64 = joined(waits(state, task.card.id, handed, until)).into_iter().map(own).sum();
            out.for_tester += waited.max(0.0);
            out.testing += (own((handed, until)) - waited).max(0.0);
        }
    }
    out
}

/// From a request to a Tester until someone took it.
fn waits(state: &State, task: u32, from: f64, until: f64) -> Vec<Span> {
    waits_for(state, Role::Tester, Some(task), from, until).into_iter().map(|(_, span)| span).collect()
}

/// From each request of a task to somebody of `role` until someone took it.
pub(crate) fn waits_for(state: &State, role: Role, task: Option<u32>, from: f64, until: f64) -> Vec<(u32, Span)> {
    let to_role = |d: &Delivery| {
        let name = d.member.as_deref().unwrap_or(&d.to);
        let member = state.members.iter().find(|m| m.name == name);
        member.map_or(d.to.starts_with(crate::policy::word(role)), |m| m.role == role)
    };
    state
        .messages
        .iter()
        .filter_map(|m| Some((m.task?, m)))
        .filter(|(t, m)| task.is_none_or(|task| task == *t) && m.at_ms >= from && m.at_ms <= until)
        .flat_map(|(t, m)| m.deliveries.iter().filter(|d| to_role(d)).map(move |d| (t, m, d)))
        .filter_map(|(t, m, d)| {
            let taken = match d.state {
                DeliveryState::Queued => until,
                DeliveryState::PickedUp => d.at_ms,
                DeliveryState::Answered => {
                    // Some deliveries only know when they were answered: how long they waited is unknown.
                    let answered = state.messages.iter().find(|a| Some(&a.id) == d.answer.as_ref()).map(|a| a.at_ms);
                    if answered == Some(d.at_ms) {
                        return None;
                    }
                    d.at_ms
                }
                _ => return None,
            };
            (taken > m.at_ms).then_some((t, (m.at_ms, taken.min(until))))
        })
        .collect()
}

/// Overlapping spans made one, so that no minute counts twice.
fn joined(mut spans: Vec<Span>) -> Vec<Span> {
    spans.retain(|s| s.1 > s.0);
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut out: Vec<Span> = Vec::new();
    for span in spans {
        match out.last_mut() {
            Some(last) if span.0 <= last.1 => last.1 = last.1.max(span.1),
            _ => out.push(span),
        }
    }
    out
}

/// Sent back by a Tester or by the merge, or by the person as a new round.
pub(crate) fn came_back(task: &TaskRecord) -> bool {
    task.card.returns > 0 || task.rounds.len() > 1
}

/// Candidates whose checks failed, alone or together with the product.
fn failed(state: &State, from_ms: f64, now_ms: f64) -> Vec<BriefLine> {
    let mut out = Vec::new();
    for task in state.tasks.values() {
        for k in task.candidates.iter().filter(|k| k.state == CandidateState::Returned) {
            let Some(why) = k.note.as_deref().filter(|n| *n != crate::engine::ASKED) else { continue };
            let result = verdict(state, task.card.id, &k.letter);
            let at = result.map_or(k.at_ms, |m| m.at_ms);
            if at < from_ms || at > now_ms {
                continue;
            }
            out.push(BriefLine {
                text: format!("#{} {}: candidate {} failed on {}", task.card.id, task.card.title, k.letter, short(why)),
                task: Some(task.card.id),
                message: result.map(|m| m.id.clone()),
                at_ms: Some(at),
            });
        }
    }
    out
}

/// The last word on a candidate.
pub(crate) fn verdict<'a>(state: &'a State, task: u32, letter: &str) -> Option<&'a Message> {
    let of =
        |m: &&Message| m.task == Some(task) && m.kind == MessageKind::Result && m.candidate.as_deref() == Some(letter);
    state.messages.iter().rev().find(of)
}

fn returned(state: &State, task: &TaskRecord, round: &Round) -> BriefLine {
    let id = task.card.id;
    let ready = round.ready_ms.or_else(|| {
        let next = task.rounds.iter().find(|r| r.number == round.number + 1);
        next.is_none().then_some(task.done_ms).flatten()
    });
    let took =
        ready.filter(|r| *r > round.asked_ms).map(|r| format!(" {} until it was right.", duration(r - round.asked_ms)));
    let message = state
        .messages
        .iter()
        .filter(|m| m.task == Some(id) && m.at_ms <= round.asked_ms)
        .filter(|m| matches!(m.kind, MessageKind::Result | MessageKind::Round))
        .max_by(|a, b| a.at_ms.total_cmp(&b.at_ms))
        .map(|m| m.id.clone());
    BriefLine {
        text: format!(
            "#{id} {}: {}.{}",
            task.card.title,
            reason(round).trim_end_matches('.'),
            took.unwrap_or_default()
        ),
        task: Some(id),
        message,
        at_ms: Some(round.asked_ms),
    }
}

/// Work that was accepted and needed another task to repair it: (accepted, repair, in words).
fn found_late(state: &State, from_ms: f64, now_ms: f64) -> Vec<(u32, u32, BriefLine)> {
    let mut out = Vec::new();
    for repair in state.tasks.values().filter(|t| t.created_ms >= from_ms && t.created_ms <= now_ms) {
        for link in repair.links.iter().filter(|l| l.kind == LinkKind::RegressionOf && !l.removed) {
            let Some(accepted) = link.task.and_then(|t| state.tasks.get(&t)) else { continue };
            let Some(done) = accepted.done_ms.filter(|done| *done <= repair.created_ms) else { continue };
            let (a, r) = (accepted.card.id, repair.card.id);
            let text = format!(
                "#{a} {} was accepted. #{r} {} was found {} later",
                accepted.card.title,
                repair.card.title,
                duration(repair.created_ms - done)
            );
            out.push((
                a,
                r,
                BriefLine { text, task: Some(a), message: link.message.clone(), at_ms: Some(repair.created_ms) },
            ));
        }
    }
    out
}

fn models(state: &State, done: &[&TaskRecord]) -> Vec<RetroModel> {
    let builder = state.team.iter().find(|s| s.role == Role::Builder);
    let mut groups: BTreeMap<(TaskSize, String), Vec<&TaskRecord>> = BTreeMap::new();
    for task in done {
        let mut by_model: BTreeMap<&str, f64> = BTreeMap::new();
        for line in state.ledger.lines.iter().filter(|l| l.task == Some(task.card.id)) {
            let built = state
                .members
                .iter()
                .find(|m| m.name == line.member)
                .map_or(line.member.starts_with("Builder"), |m| m.role == Role::Builder);
            if let Some(model) = line.model.as_deref().filter(|_| built) {
                *by_model.entry(model).or_default() += line.usd;
            }
        }
        let used = by_model.into_iter().max_by(|a, b| a.1.total_cmp(&b.1)).map(|(m, _)| m.to_owned());
        let model = used
            .or_else(|| task.card.model.clone())
            .or_else(|| builder.and_then(|b| b.model.clone()))
            .unwrap_or_else(|| "Not recorded".into());
        groups.entry((task.card.size, model)).or_default().push(task);
    }
    groups
        .into_iter()
        .rev()
        .map(|((size, model), tasks)| {
            let costs: Vec<(Option<f64>, bool)> = tasks
                .iter()
                .map(|t| {
                    let cost = limits::cost_of(state, t.card.id);
                    let usd = cost.usd.or(t.card.cost_usd);
                    (usd, usd.is_some() && !cost.at_least)
                })
                .collect();
            let whole = costs.iter().all(|(_, whole)| *whole);
            let reported: Vec<f64> = costs.iter().filter_map(|(usd, _)| *usd).collect();
            let sum: Option<f64> = (!reported.is_empty()).then(|| reported.iter().sum());
            RetroModel {
                work: format!("{} tasks", size_word(size)),
                model,
                tasks: tasks.iter().map(|t| t.card.id).collect(),
                sent_back: tasks.iter().filter(|t| came_back(t)).count() as u32,
                cost_usd: sum.filter(|_| whole),
                size: Some(size),
                at_least_usd: sum.filter(|_| !whole),
            }
        })
        .collect()
}

fn size_word(size: TaskSize) -> &'static str {
    match size {
        TaskSize::Small => "Small",
        TaskSize::Medium => "Medium",
        TaskSize::Large => "Large",
    }
}

fn access(state: &State, from_ms: f64, now_ms: f64) -> Vec<BriefLine> {
    let mut asked: BTreeMap<(&str, &str), Vec<&Grant>> = BTreeMap::new();
    for g in state.grants.iter().filter(|g| g.asked_ms >= from_ms && g.asked_ms <= now_ms) {
        asked.entry((&g.action, &g.target)).or_default().push(g);
    }
    asked
        .into_iter()
        .map(|((action, target), grants)| {
            let yes = grants.iter().filter(|g| given(g)).count();
            let last = grants[grants.len() - 1];
            BriefLine {
                text: format!("{action} {target}: asked {}, approved {}", times(grants.len()), times(yes)),
                task: Some(last.task),
                message: None,
                at_ms: Some(last.asked_ms),
            }
        })
        .collect()
}

pub(crate) fn given(grant: &Grant) -> bool {
    matches!(grant.state, GrantState::Active | GrantState::Used | GrantState::Ended)
}

pub(crate) fn times(n: usize) -> String {
    match n {
        0 => "never".into(),
        1 => "once".into(),
        2 => "twice".into(),
        n => format!("{n} times"),
    }
}

/// Approved proposals of earlier retrospectives, with what happened since.
fn earlier(state: &State, now_ms: f64) -> Vec<RetroProposal> {
    let mut out = Vec::new();
    for retro in state.retros.iter().rev() {
        let after: Vec<&TaskRecord> = state
            .tasks
            .values()
            .filter(|t| t.started_ms.is_some_and(|s| s >= retro.to_ms) && t.done_ms.is_some_and(|d| d <= now_ms))
            .collect();
        let back = after.iter().filter(|t| came_back(t)).count();
        for p in retro.proposals.iter().filter(|p| p.approved == Some(true)) {
            let since = match after.len() {
                0 => "No task has started and finished since, so it can't be judged yet".to_owned(),
                n => format!("Since {}: {} done, {back} sent back", date(retro.to_ms, true), tasks(n)),
            };
            let effect = p.effect.as_ref().map_or(since.clone(), |e| format!("{e}. {since}"));
            out.push(RetroProposal { effect: Some(effect), ..p.clone() });
        }
    }
    out
}

fn tasks(n: usize) -> String {
    if n == 1 { "1 task".into() } else { format!("{n} tasks") }
}

// ---------------------------------------------------------------------------------------------
// What to change

/// Proposals with only their setting as the id, the most useful first.
fn proposals(
    state: &State,
    worked: &[(&TaskRecord, Spent)],
    done: &[&TaskRecord],
    sent_back: &[(&TaskRecord, &Round)],
    from_ms: f64,
    now_ms: f64,
) -> Vec<RetroProposal> {
    let make = |setting: Setting, title: String, why: String, from: Vec<u32>| RetroProposal {
        id: setting.key(),
        title,
        why,
        from,
        approved: None,
        effect: None,
    };
    let refs = |tasks: &[u32]| list(&tasks.iter().map(|t| format!("#{t}")).collect::<Vec<_>>());
    // (time it would have saved, proposal)
    let mut out: Vec<(f64, RetroProposal)> = Vec::new();

    for (task, round) in sent_back.iter().filter(|(_, r)| r.asked.iter().any(|a| !a.trim().is_empty())) {
        let id = task.card.id;
        let lost = worked.iter().find(|(t, _)| t.card.id == id).map_or(0.0, |(_, s)| s.fixing);
        out.push((
            lost,
            make(
                Setting::LookFor { task: id, round: round.number },
                format!("Look for this before handing over: {}", reason(round)),
                format!(
                    "It sent #{id} back. It would be looked for before trying it out. Fixing it took {}.",
                    duration(lost)
                ),
                vec![id],
            ),
        ));
    }
    for (accepted, repair, _) in found_late(state, from_ms, now_ms) {
        let record = &state.tasks[&repair];
        out.push((
            LONG_WAIT,
            make(
                Setting::CheckFor { task: repair },
                format!("Check on every task like #{accepted}: {}", check_for(record)),
                format!("#{accepted} was accepted without it, and #{repair} had to repair it."),
                vec![accepted, repair],
            ),
        ));
    }

    let waited: Vec<(u32, f64)> =
        worked.iter().filter(|(_, s)| s.for_tester > 0.0).map(|(t, s)| (t.card.id, s.for_tester)).collect();
    let total: f64 = waited.iter().map(|(_, ms)| ms).sum();
    if let Some(testers) = state.team.iter().find(|s| s.role == Role::Tester).map(|s| s.count)
        && waited.len() > 1
        && total >= LONG_WAIT
    {
        let from: Vec<u32> = waited.iter().map(|(t, _)| *t).collect();
        let beyond = if testers + 1 > state.limits.testers { " It is more than you allowed." } else { "" };
        out.push((
            total,
            make(
                Setting::Testers(testers + 1),
                format!("Try out more at once: {} instead of {testers}", testers + 1),
                format!("{} waited {} to be tried out.{beyond}", refs(&from), duration(total)),
                from,
            ),
        ));
    }

    let back: Vec<u32> = done.iter().filter(|t| came_back(t)).map(|t| t.card.id).collect();
    if let Some(builder) = state.team.iter().find(|s| s.role == Role::Builder)
        && done.len() >= ENOUGH_TASKS
        && back.len() * 2 >= done.len()
        && let Some(effort) = more_effort(builder.effort.as_deref())
    {
        let fixing: f64 = worked.iter().map(|(_, s)| s.fixing).sum();
        out.push((
            fixing,
            make(
                Setting::BuilderEffort(effort.into()),
                format!("Build with {effort} effort"),
                format!(
                    "{} of {} finished tasks were sent back. More effort costs more for each task.",
                    back.len(),
                    done.len()
                ),
                back,
            ),
        ));
    }

    let reached = |what: &str| {
        let hit = |r: &&UsageRecord| {
            let named = r.text.starts_with(what) || what == "Processor" && r.text.starts_with(CPU);
            r.kind == UsageKind::LimitReached && r.at_ms >= from_ms && r.at_ms <= now_ms && named
        };
        state.usage.record.iter().filter(hit).count()
    };
    for (what, name, limit, least) in [
        (Resource::Spend, "Spend", state.limits.spend_usd, 1),
        (Resource::Memory, "Memory", state.limits.memory_gb, 2),
        (Resource::Disk, "Disk", state.limits.disk_gb, 2),
        (Resource::Cpu, "Processor", state.limits.cpu_cores.map(f64::from), 2),
    ] {
        let hits = reached(name);
        let Some(limit) = limit.filter(|_| hits >= least) else { continue };
        let to = limits::raised(limit);
        let show = |v: f64| match what {
            Resource::Spend => money(v),
            Resource::Cpu => format!("{} cores", number(v)),
            _ => format!("{} GB", number(v)),
        };
        out.push((
            0.0,
            make(
                Setting::Limit(what, to),
                format!("Raise {} from {} to {}", spoken(what), show(limit), show(to)),
                format!("The limit was reached {} and new work waited.", times(hits)),
                Vec::new(),
            ),
        ));
    }

    let mut edits: BTreeMap<&str, Vec<&Grant>> = BTreeMap::new();
    for g in state.grants.iter().filter(|g| given(g) && g.asked_ms >= from_ms && g.asked_ms <= now_ms) {
        if g.action.eq_ignore_ascii_case("edit") {
            edits.entry(g.target.trim()).or_default().push(g);
        }
    }
    for (target, grants) in edits {
        let from: Vec<u32> = grants.iter().map(|g| g.task).collect::<BTreeSet<_>>().into_iter().collect();
        let known = state.delegation.may_change.iter().any(|p| p == target);
        let protected = state.delegation.protected.iter().any(|p| overlap(p, target));
        if from.len() < 2 || known || protected {
            continue;
        }
        out.push((
            0.0,
            make(
                Setting::MayChange { grant: grants[grants.len() - 1].id.clone() },
                format!("Let the team edit {target} without asking"),
                format!("{} asked for it and got it.", refs(&from)),
                from,
            ),
        ));
    }

    out.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut titles = BTreeSet::new();
    out.into_iter().map(|(_, p)| p).filter(|p| titles.insert(p.title.clone())).collect()
}

fn more_effort(now: Option<&str>) -> Option<&'static str> {
    match now {
        Some("low") => Some("medium"),
        Some("medium") => Some("high"),
        Some("high") => Some("xhigh"),
        // An unnamed effort is the provider's own default: nothing to compare with.
        _ => None,
    }
}

pub(crate) fn duration(ms: f64) -> String {
    let minutes = (ms / MINUTE).round() as i64;
    match (minutes / (24 * 60), minutes / 60 % 24, minutes % 60) {
        (0, 0, 0) => "less than a minute".into(),
        (0, 0, m) => format!("{m} min"),
        (0, h, 0) => format!("{h} h"),
        (0, h, m) => format!("{h} h {m} min"),
        (1, 0, _) => "1 day".into(),
        (1, h, _) => format!("1 day {h} h"),
        (d, _, _) => format!("{d} days"),
    }
}

fn date(at_ms: f64, month: bool) -> String {
    let at = jiff::Timestamp::from_millisecond(at_ms as i64)
        .unwrap_or(jiff::Timestamp::UNIX_EPOCH)
        .to_zoned(jiff::tz::TimeZone::system());
    let day = at.day();
    if month { format!("{day} {}", at.strftime("%B")) } else { day.to_string() }
}

/// "18 to 24 December".
fn span(from_ms: f64, to_ms: f64) -> String {
    let (from, to) = (limits::day(from_ms), limits::day(to_ms));
    if from == to {
        return date(to_ms, true);
    }
    format!("{} to {}", date(from_ms, from.get(..7) != to.get(..7)), date(to_ms, true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::limits::fixture::{T0, lead, person, state, task};

    const M: f64 = MINUTE;

    fn round(number: u32, asked_ms: f64, asked: &str) -> Round {
        Round {
            number,
            asked_ms,
            ready_ms: None,
            asked: vec![asked.into()],
            changed: Vec::new(),
            rechecked: Vec::new(),
            cost_usd: None,
            quick: false,
        }
    }

    fn candidate(letter: &str, round: u32, at_ms: f64) -> Candidate {
        Candidate {
            letter: letter.into(),
            round,
            commit: letter.into(),
            base: String::new(),
            branch: "b".into(),
            by: "Builder-1".into(),
            at_ms,
            files: 1,
            added: 1,
            removed: 0,
            state: CandidateState::Returned,
            note: None,
        }
    }

    /// #42: built 30 min, tested 10, fixed 20, tested 5, done.
    fn sent_back() -> State {
        let mut s = state();
        let mut t = task(42, TaskSize::Medium);
        t.card.state = TaskState::Done;
        t.may_touch = vec!["src/checkout/**".into()];
        t.started_ms = Some(T0);
        t.rounds = vec![round(1, T0, "Mobile checkout"), round(2, T0 + 40.0 * M, "The footer covers Pay at 375 px")];
        t.candidates = vec![candidate("A", 1, T0 + 30.0 * M), candidate("B", 2, T0 + 60.0 * M)];
        t.done_ms = Some(T0 + 65.0 * M);
        s.tasks.insert(42, t);
        s
    }

    fn act(s: &mut State, actor: &Actor, id: &str, approve: bool) -> IdeResult<()> {
        let mut c = Change::new(s, actor, T0 + 100.0 * M);
        apply(&mut c, FactoryAction::AnswerProposal { proposal: id.into(), approve })
    }

    #[test]
    fn every_minute_is_counted_once() {
        let s = sent_back();
        let r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        let of = |what: &str| r.time.iter().find(|t| t.what == what).map(|t| t.ms / M);
        assert_eq!((of("Building"), of("Testing"), of("Fixing returns")), (Some(30.0), Some(15.0), Some(20.0)));
        let spans: Vec<_> = r.time.iter().filter_map(|t| t.span).collect();
        assert_eq!(spans, [RetroSpan::Building, RetroSpan::Testing, RetroSpan::BuildingAgain]);
        assert_eq!(r.done, 1);
        assert!(r.returns[0].text.contains("The footer covers Pay at 375 px"), "{}", r.returns[0].text);
        // Only what lies in the asked time.
        let part = make(&s, T0 + 50.0 * M, T0 + 100.0 * M).unwrap();
        assert_eq!(part.time.iter().map(|t| t.ms / M).sum::<f64>(), 15.0);
        assert!(make(&s, T0 + 70.0 * M, T0 + 100.0 * M).is_err());
    }

    #[test]
    fn the_persons_time_is_not_the_testers() {
        let mut s = sent_back();
        let mut d = crate::limits::fixture::decision("d", DecisionKind::Result);
        (d.task, d.asked_ms, d.answered_ms) = (Some(42), T0 + 31.0 * M, Some(T0 + 39.0 * M));
        s.decisions.push(d);
        let r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        let of = |what: &str| r.time.iter().find(|t| t.what == what).map(|t| t.ms / M);
        assert_eq!((of("Testing"), of("Waiting for you")), (Some(7.0), Some(8.0)));
    }

    #[test]
    fn an_unknown_cost_leaves_the_model_without_one() {
        let mut s = sent_back();
        s.tasks.get_mut(&42).unwrap().card.cost_usd = Some(4.0);
        assert_eq!(make(&s, T0 - M, T0 + 100.0 * M).unwrap().models[0].cost_usd, Some(4.0));
        s.tasks.get_mut(&42).unwrap().card.cost_usd = None;
        assert_eq!(make(&s, T0 - M, T0 + 100.0 * M).unwrap().models[0].cost_usd, None);

        // With another one that is known, it is at least that much.
        let mut other = s.tasks[&42].clone();
        (other.card.id, other.card.cost_usd) = (43, Some(2.5));
        s.tasks.insert(43, other);
        let r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        let m = &r.models[0];
        assert_eq!((m.size, m.cost_usd, m.at_least_usd), (Some(TaskSize::Medium), None, Some(2.5)));
        assert_eq!(r.looked_at, Some(2));
        s.tasks.get_mut(&42).unwrap().card.cost_usd = Some(1.0);
        let m = make(&s, T0 - M, T0 + 100.0 * M).unwrap().models.remove(0);
        assert_eq!((m.cost_usd, m.at_least_usd), (Some(3.5), None));
    }

    #[test]
    fn a_look_back_from_before_the_values_opens() {
        let mut old = serde_json::to_value(make(&sent_back(), T0 - M, T0 + 100.0 * M).unwrap()).unwrap();
        let fields = old.as_object_mut().unwrap();
        assert!(fields.remove("late").is_some() && fields.remove("lookedAt").is_some());
        for m in old["models"].as_array_mut().unwrap() {
            m.as_object_mut().unwrap().retain(|k, _| k != "size" && k != "atLeastUsd");
        }
        for t in old["time"].as_array_mut().unwrap() {
            assert!(t.as_object_mut().unwrap().remove("span").is_some());
        }
        let back: Retro = serde_json::from_value(old).unwrap();
        assert_eq!((back.late.len(), back.looked_at, back.time[0].span), (0, None, None));
        assert_eq!((back.models[0].size, back.time[0].what.as_str()), (None, "Building"));
    }

    #[test]
    fn an_approved_proposal_changes_the_team_and_can_be_taken_back() {
        let mut s = sent_back();
        let r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        let id = r.proposals[0].id.clone();
        s.retros.push(r);
        let before = s.team.clone();

        act(&mut s, &person(), &id, true).unwrap();
        let told = s.team.iter().find(|t| t.role == Role::Builder).unwrap().responsibility.clone();
        assert!(told.contains("The footer covers Pay at 375 px") && told.contains("src/checkout/**"), "{told}");
        // The same answer again changes nothing.
        act(&mut s, &person(), &id, true).unwrap();
        assert_eq!(s.team.iter().find(|t| t.role == Role::Builder).unwrap().responsibility, told);
        // Not proposed again, and shown with what it did.
        let next = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        assert!(next.proposals.is_empty());
        assert_eq!(next.earlier.len(), 1);
        // The Lead does not overrule the person.
        assert!(act(&mut s, &lead(), &id, false).is_err());
        assert_eq!(s.retros[0].proposals[0].approved, Some(true));

        act(&mut s, &person(), &id, false).unwrap();
        assert_eq!(s.team, before);
        assert!(s.ledger.undo.is_empty());
    }

    #[test]
    fn the_lead_carries_out_nothing_the_person_has_not_approved() {
        let mut s = sent_back();
        let mut r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        for key in ["limit.spend.90", "testers.3", "testers.2"] {
            r.proposals.push(RetroProposal {
                id: format!("{}/{key}", r.id),
                title: key.into(),
                why: String::new(),
                from: Vec::new(),
                approved: None,
                effect: None,
            });
        }
        let id = |key: &str| format!("{}/{key}", r.id);
        let (spend, three, two) = (id("limit.spend.90"), id("testers.3"), id("testers.2"));
        s.retros.push(r);
        let waiting = open(&s).count();
        for id in [&spend, &three, &two] {
            assert_eq!(act(&mut s, &lead(), id, true).unwrap_err().message, ONLY_THE_PERSON);
            assert!(act(&mut s, &lead(), id, false).is_err(), "nor does it decline for the person");
        }
        assert_eq!((s.limits.spend_usd, open(&s).count()), (Some(60.0), waiting));
        assert_eq!(s.team.iter().find(|t| t.role == Role::Tester).unwrap().count, 1);

        act(&mut s, &person(), &two, true).unwrap();
        assert_eq!(open(&s).count(), waiting - 1);
        assert_eq!(s.team.iter().find(|t| t.role == Role::Tester).unwrap().count, 2);
        let actor = person();
        assert!(limits::undo(&mut Change::new(&mut s, &actor, T0), &two).unwrap());
        assert_eq!(s.team.iter().find(|t| t.role == Role::Tester).unwrap().count, 1);

        act(&mut s, &person(), &spend, true).unwrap();
        assert_eq!((s.limits.spend_usd, s.ledger.owner.as_ref().unwrap().spend_usd), (Some(90.0), Some(90.0)));
        act(&mut s, &person(), &spend, false).unwrap();
        assert_eq!((s.limits.spend_usd, s.ledger.owner.as_ref().unwrap().spend_usd), (Some(60.0), Some(60.0)));
    }

    #[test]
    fn a_declined_proposal_waits_again_only_when_the_person_says_so() {
        let mut s = sent_back();
        let r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        let id = r.proposals[0].id.clone();
        s.retros.push(r);
        let (team, waiting) = (s.team.clone(), open(&s).count());
        let reopen = |s: &mut State, actor: &Actor| {
            let mut c = Change::new(s, actor, T0 + 101.0 * M);
            apply(&mut c, FactoryAction::ReopenProposal { proposal: id.clone() })
        };

        act(&mut s, &person(), &id, false).unwrap();
        assert_eq!(open(&s).count(), waiting - 1);
        assert_eq!(reopen(&mut s, &lead()).unwrap_err().message, ONLY_THE_PERSON);
        assert_eq!((s.retros[0].proposals[0].approved, open(&s).count()), (Some(false), waiting - 1));
        reopen(&mut s, &person()).unwrap();
        reopen(&mut s, &person()).unwrap();
        assert_eq!((s.retros[0].proposals[0].approved, open(&s).count()), (None, waiting));
        assert_eq!(s.team, team);

        // It can be approved now, and that answer goes back whole too.
        act(&mut s, &person(), &id, true).unwrap();
        assert_ne!(s.team, team);
        reopen(&mut s, &person()).unwrap();
        assert_eq!((&s.team, open(&s).count()), (&team, waiting));
        assert!(s.ledger.undo.is_empty() && s.retros[0].proposals[0].effect.is_none());
    }

    #[test]
    fn the_processor_has_one_name_and_the_old_one_is_still_read() {
        let mut s = sent_back();
        s.limits.cpu_cores = Some(4);
        for (at, text) in [
            (1.0, "CPU reached its limit: 4 cores of 4 cores. Nothing new starts"),
            (2.0, "Processor reached its limit: 4 cores of 4 cores. Nothing new starts"),
        ] {
            limits::record(&mut s, T0 + at * M, UsageKind::LimitReached, text.into(), None, None);
        }
        let titles = |s: &State| -> Vec<String> {
            let r = make(s, T0 - M, T0 + 100.0 * M).unwrap();
            r.proposals.into_iter().map(|p| p.title).filter(|t| t.contains("cores")).collect()
        };
        assert_eq!(titles(&s), ["Raise processor from 4 cores to 6 cores"]);

        // Answered under the old name, it is not proposed again.
        let mut old = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        old.proposals.retain(|p| p.title.contains("cores"));
        old.proposals[0].title = "Raise CPU from 4 cores to 6 cores".into();
        old.proposals[0].approved = Some(false);
        s.retros.push(old);
        assert!(titles(&s).is_empty());
    }

    #[test]
    fn a_late_find_becomes_a_check_of_open_tasks_only() {
        let mut s = sent_back();
        let mut repair = task(45, TaskSize::Small);
        repair.created_ms = T0 + 80.0 * M;
        repair.links.push(TaskLink {
            id: "l".into(),
            kind: LinkKind::RegressionOf,
            task: Some(42),
            title: String::new(),
            message: None,
            by: "Lead".into(),
            at_ms: T0,
            note: None,
            removed: false,
        });
        repair.checks =
            vec![task_check(&StandingCheck { id: "c".into(), text: "Pay stays visible".into(), paths: vec![] })];
        repair.checks_locked = true;
        s.tasks.insert(45, repair);
        s.tasks.insert(50, task(50, TaskSize::Small));
        let r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        assert_eq!(r.found_late.len(), 1);
        assert_eq!(r.late, [RetroFound { text: "Task 45".into(), task: Some(42), fixed_by: Some(45) }]);
        let id = r.proposals.iter().find(|p| p.title.contains("Pay stays visible")).unwrap().id.clone();
        s.retros.push(r);
        act(&mut s, &person(), &id, true).unwrap();
        assert_eq!((s.tasks[&45].checks.len(), s.tasks[&50].checks.len()), (1, 1));
        assert_eq!(standing_checks(&s, &[]).len(), 1);
        act(&mut s, &person(), &id, false).unwrap();
        assert_eq!((s.tasks[&45].checks.len(), s.tasks[&50].checks.len()), (1, 0));
    }

    #[test]
    fn a_protected_path_is_never_opened() {
        let mut s = sent_back();
        s.delegation.protected = vec!["src/payments/rules/**".into()];
        for (task, id) in [(42, "a"), (43, "b")] {
            for target in ["src/payments/rules/deposit.ts", "src/shared/keyboard.ts"] {
                s.grants.push(Grant {
                    id: format!("{id}-{}", target.len()),
                    task,
                    by: "Builder-1".into(),
                    action: "Edit".into(),
                    target: target.into(),
                    why: String::new(),
                    until: "until handoff".into(),
                    state: GrantState::Ended,
                    asked_ms: T0 + M,
                    answered_ms: None,
                    ended_ms: None,
                    answered_by: None,
                    note: None,
                    used: None,
                    revision: 1,
                });
            }
        }
        let r = make(&s, T0 - M, T0 + 100.0 * M).unwrap();
        let allow: Vec<&str> =
            r.proposals.iter().filter(|p| p.id.contains("/allow.")).map(|p| p.title.as_str()).collect();
        assert_eq!(allow, ["Let the team edit src/shared/keyboard.ts without asking"]);
        assert_eq!(r.access.len(), 2);
    }

    #[test]
    fn patterns_overlap_by_their_fixed_part() {
        assert!(overlap("src/payments/**", "src/payments/rules/a.ts"));
        assert!(overlap("**", "src/a.ts"));
        assert!(!overlap("src/pay/**", "src/payments/a.ts"));
    }
}
