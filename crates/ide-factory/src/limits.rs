//! Spend, processor, memory and disk: reserving, measuring, the record and cleaning.
//!
//! The clients see [`Usage`]; it is worked out again after every change ([`refresh`]) from the
//! [`Ledger`], which keeps what sessions reported and what running tasks may still use. A cost
//! nobody reported stays unknown: the total is then "at least", never lower than it was and never
//! filled in with a zero.
//!
//! A limit holds what is about to start ([`held`] for the board's next task, [`room`] for whatever
//! the host starts, in the order of [`crate::line`]). Nothing that runs is stopped for one.

use crate::change::Change;
use crate::model::*;
use crate::retro::StandingCheck;
use crate::state::{Actor, EffectKind, State};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Share of a limit from which the record warns and the cleaner runs.
pub const WARNING: f64 = 0.8;
pub const MEMORY_GB: f64 = (1u64 << 30) as f64;
pub const DISK_GB: f64 = 1e9;
/// Lines of the usage record that are kept; the days and the costs are kept for good.
const RECORD_LINES: usize = 1000;
/// Finished tasks an estimate looks back on.
const ESTIMATE_FROM: usize = 8;

/// What spending, reservations and undoable settings are counted from.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Ledger {
    /// The limits the person set. The Lead moves inside them and never past them.
    pub owner: Option<Limits>,
    /// By session: the last total it reported.
    pub sessions: BTreeMap<String, SessionSpend>,
    pub lines: Vec<SpendLine>,
    pub reservations: BTreeMap<u32, Reservation>,
    /// The most memory each present member has used, in GB.
    pub worker_memory_gb: BTreeMap<String, f64>,
    pub worktree_gb: BTreeMap<u32, f64>,
    pub sampled_ms: Option<f64>,
    /// Limits whose use could not be measured the last time.
    pub unmeasured: Vec<Resource>,
    /// How to take back a recorded setting, by the id of its [`LeadChange`] or proposal.
    pub undo: BTreeMap<String, Undo>,
    /// Checks every new task gets, from approved retrospective proposals.
    pub checks: Vec<StandingCheck>,
    /// The machine this runs on, as last measured.
    pub machine: Option<HostSize>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSpend {
    /// The process run the total belongs to; a restarted session may count from zero again.
    pub run: String,
    pub total_usd: Option<f64>,
    /// The last totals of the runs before.
    #[serde(default)]
    pub ended: Vec<f64>,
    /// Tasks (0 for none) it worked on without a cost being reported.
    pub unknown: BTreeSet<u32>,
    /// The same by day, with who worked and on which model; empty in records of versions before.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub silent: Vec<Silent>,
}

/// A day on which a session worked and reported no cost.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Silent {
    pub day: String,
    /// 0 for none, as in [`SessionSpend::unknown`].
    pub task: u32,
    pub member: String,
    pub model: Option<String>,
}

/// Spend of one member on one task on one day with one model.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpendLine {
    pub day: String,
    pub task: Option<u32>,
    pub member: String,
    pub model: Option<String>,
    pub usd: f64,
}

/// Kept for a task from before it starts until it has ended.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reservation {
    /// `None` when nothing comparable has finished yet.
    pub usd: Option<f64>,
    pub disk_gb: Option<f64>,
    pub at_ms: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Resource {
    Spend,
    Cpu,
    Memory,
    Disk,
}

/// The inverse of a setting. It takes back only what still is as the setting left it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Undo {
    Limits {
        before: Limits,
        after: Limits,
    },
    /// Limits the person raised by approving a proposal: `owner` moves back with them.
    OwnerLimits {
        before: Limits,
        after: Limits,
    },
    Count {
        role: Role,
        before: u32,
        after: u32,
    },
    Effort {
        role: Role,
        before: Option<String>,
        after: String,
    },
    Instruction {
        role: Role,
        line: String,
    },
    MayChange {
        path: String,
    },
    StandingCheck {
        id: String,
    },
    /// Several at once, taken back last first.
    All {
        parts: Vec<Undo>,
    },
}

/// What a session reports after a turn.
#[derive(Clone, Debug, PartialEq)]
pub struct SpendReport {
    pub session: String,
    /// Names the process run: its totals grow from one report to the next.
    pub run: String,
    pub member: String,
    pub task: Option<u32>,
    pub model: Option<String>,
    /// What the session has cost so far, in US dollars; `None` when the turn ended without the
    /// provider saying (a subscription, credits, a lost session).
    pub total_usd: Option<f64>,
}

/// One look at what the factory's processes and folders use. `None`: it could not be measured.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sample {
    pub cpu_cores: Option<f64>,
    pub memory_bytes: Option<f64>,
    /// Left out when this look did not measure the disk.
    pub disk_bytes: Option<Option<f64>>,
    /// Memory of each member's processes.
    pub workers: Vec<(String, f64)>,
    pub worktrees: Vec<(u32, f64)>,
    /// The same use by who has it.
    pub parts: Vec<UsagePart>,
    pub machine: Option<HostSize>,
}

/// What was let in and no look has seen yet.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Coming {
    pub starts: u32,
    /// Those of them that are a member's session.
    pub workers: u32,
}

/// What the other open factories of this machine use now. Never stored.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Elsewhere {
    pub builders: u32,
    pub testers: u32,
    pub cpu_cores: f64,
    pub memory_gb: f64,
}

/// What a task is likely to cost, and the finished tasks that says so.
#[derive(Clone, Debug, PartialEq)]
pub struct Expected {
    pub usd: f64,
    pub from: Vec<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Level {
    Fine,
    /// From 80 %: said, and cleaned up for.
    Warning,
    /// At the limit: nothing new starts.
    Full,
}

pub fn level(used: f64, limit: Option<f64>) -> Level {
    match limit {
        Some(limit) if used >= limit => Level::Full,
        Some(limit) if used >= limit * WARNING => Level::Warning,
        _ => Level::Fine,
    }
}

/// Applies the actions of this module; the engine has already checked who asks.
pub fn apply(change: &mut Change<'_>, action: FactoryAction) -> IdeResult<()> {
    match action {
        FactoryAction::SetLimits { limits } => set_limits(change, limits),
        FactoryAction::CleanUp { old_saved } => {
            if old_saved && *change.actor != Actor::Person {
                return Err(crate::policy::denied("Only the person removes saved uncommitted files."));
            }
            let by_person = *change.actor == Actor::Person;
            change.effect(None, EffectKind::CleanUp { task: None, old_saved, by_person });
            change.next = Some("The result appears in the usage record and in the Limits view.".into());
            Ok(())
        }
        _ => Err(IdeError::internal("not a limits action")),
    }
}

fn set_limits(change: &mut Change<'_>, limits: Limits) -> IdeResult<()> {
    check(&limits)?;
    let before = change.state.limits.clone();
    if limits == before && (change.state.ledger.owner.is_some() || *change.actor != Actor::Person) {
        return Ok(());
    }
    if let Some(what) = change.state.ledger.machine.as_ref().and_then(|m| beyond(&limits, &before, m)) {
        return Err(IdeError::invalid(format!("A limit can't be more than this machine has: {what}")));
    }
    match change.actor {
        Actor::Person => change.state.ledger.owner = Some(limits.clone()),
        Actor::Member { role: Role::Lead, .. } => {
            let owner = change.state.ledger.owner.get_or_insert_with(|| before.clone());
            if let Some(what) = passes(&limits, owner) {
                return Err(IdeError::invalid(format!(
                    "Only the person raises a limit: {what}. Ask them with a decision of the kind Limit."
                )));
            }
        }
        _ => return Err(IdeError::invalid("Only the person and the Lead change limits")),
    }
    let text = difference(&before, &limits);
    change.state.limits = limits.clone();
    let author = change.author();
    record(
        change.state,
        change.now_ms,
        UsageKind::LimitChanged,
        format!("{author} changed the limits: {text}"),
        None,
        None,
    );
    if change.is_lead() {
        let id = uuid::Uuid::new_v4().to_string();
        let undo = Undo::Limits { before, after: limits };
        let (was, now) = before_after(&undo);
        change.state.changes.push(LeadChange {
            id: id.clone(),
            task: None,
            what: format!("Changed the limits: {text}"),
            why: "Inside the limits you set".into(),
            would_ask: Some("Going past a limit you set".into()),
            before: was,
            after: now,
            at_ms: change.now_ms,
            undoable: true,
            undone: false,
            asked: None,
            ticket: None,
        });
        change.state.ledger.undo.insert(id.clone(), undo);
        change.made = Some(id);
    }
    refresh(change.state, change.now_ms);
    withdraw_settled_questions(change);
    Ok(())
}

/// Below this a quick task would ask before it has read anything.
const LEAST_QUICK: f64 = 10_000.0;

fn check(limits: &Limits) -> IdeResult<()> {
    let positive = |value: Option<f64>, what: &str| match value {
        Some(v) if !v.is_finite() || v <= 0.0 => Err(IdeError::invalid(format!("{what} needs a number above zero"))),
        _ => Ok(()),
    };
    positive(limits.spend_usd, "Spend")?;
    positive(limits.memory_gb, "Memory")?;
    positive(limits.disk_gb, "Disk")?;
    positive(limits.review_ms, "The review date")?;
    if limits.cpu_cores == Some(0) {
        return Err(IdeError::invalid("Processor needs at least one core"));
    }
    if limits.builders == 0 || limits.testers == 0 {
        return Err(IdeError::invalid("A factory needs at least one Builder and one Tester"));
    }
    if limits.quick_tokens.fract() != 0.0 || limits.quick_tokens.is_nan() || limits.quick_tokens < LEAST_QUICK {
        return Err(IdeError::invalid("A quick task needs a whole number of tokens, 10,000 or more"));
    }
    Ok(())
}

/// The first changed limit that is above what the machine has. One that was set before stays.
fn beyond(wanted: &Limits, before: &Limits, machine: &HostSize) -> Option<String> {
    let over = |wanted: Option<f64>, before: Option<f64>, has: Option<f64>| {
        has.filter(|has| wanted != before && wanted.is_some_and(|w| w > *has))
    };
    let cores = |v: Option<u32>| v.map(f64::from);
    if let Some(n) = over(cores(wanted.cpu_cores), cores(before.cpu_cores), cores(machine.cores)) {
        return Some(format!("{n} processor cores"));
    }
    if let Some(n) = over(wanted.memory_gb, before.memory_gb, machine.memory_gb) {
        return Some(format!("{} GB of memory", number(n)));
    }
    over(wanted.disk_gb, before.disk_gb, machine.disk_gb).map(|n| format!("{} GB of disk", number(n)))
}

/// The first limit in which `wanted` goes past `owner`; no limit is past any limit.
fn passes(wanted: &Limits, owner: &Limits) -> Option<String> {
    fn over<T: PartialOrd>(wanted: Option<T>, owner: Option<T>) -> bool {
        match (wanted, owner) {
            (_, None) => false,
            (None, Some(_)) => true,
            (Some(w), Some(o)) => w > o,
        }
    }
    if over(wanted.spend_usd, owner.spend_usd) {
        return Some(format!("spend is at {}", owner.spend_usd.map(money).unwrap_or_default()));
    }
    if over(wanted.cpu_cores, owner.cpu_cores) {
        return Some(format!("processor is at {} cores", owner.cpu_cores.unwrap_or_default()));
    }
    if over(wanted.memory_gb, owner.memory_gb) {
        return Some(format!("memory is at {} GB", number(owner.memory_gb.unwrap_or_default())));
    }
    if over(wanted.disk_gb, owner.disk_gb) {
        return Some(format!("disk is at {} GB", number(owner.disk_gb.unwrap_or_default())));
    }
    if wanted.builders > owner.builders {
        return Some(format!("there are {} Builders at most", owner.builders));
    }
    if wanted.testers > owner.testers {
        return Some(format!("there are {} Testers at most", owner.testers));
    }
    if wanted.quick_tokens > owner.quick_tokens {
        return Some(format!("a quick task asks at {}", crate::engine::quick::tokens(owner.quick_tokens)));
    }
    over(wanted.review_ms, owner.review_ms).then(|| "the review date is yours".to_owned())
}

pub(crate) fn difference(before: &Limits, after: &Limits) -> String {
    let parts = differing(before, after);
    if parts.is_empty() {
        return "nothing".into();
    }
    parts.iter().map(|(what, a, b)| format!("{what} from {a} to {b}")).collect::<Vec<_>>().join(", ")
}

/// The limits that differ, each with its value before and after.
fn differing(before: &Limits, after: &Limits) -> Vec<(&'static str, String, String)> {
    let or_none = |v: Option<String>| v.unwrap_or_else(|| "no limit".into());
    let gb = |v: Option<f64>| or_none(v.map(|v| format!("{} GB", number(v))));
    let mut parts = Vec::new();
    let mut add = |what: &'static str, a: String, b: String| {
        if a != b {
            parts.push((what, a, b));
        }
    };
    add("spend", or_none(before.spend_usd.map(money)), or_none(after.spend_usd.map(money)));
    let cores = |v: Option<u32>| or_none(v.map(|v| format!("{v} cores")));
    add("processor", cores(before.cpu_cores), cores(after.cpu_cores));
    add("memory", gb(before.memory_gb), gb(after.memory_gb));
    add("disk", gb(before.disk_gb), gb(after.disk_gb));
    add("Builders", before.builders.to_string(), after.builders.to_string());
    add("Testers", before.testers.to_string(), after.testers.to_string());
    let date = |v: Option<f64>| v.map(day).unwrap_or_else(|| "none".into());
    let tokens = crate::engine::quick::tokens;
    add("quick task", tokens(before.quick_tokens), tokens(after.quick_tokens));
    add("review date", date(before.review_ms), date(after.review_ms));
    parts
}

/// What a change did, as the value before and after, for the record and its Undo.
pub(crate) fn before_after(undo: &Undo) -> (Option<String>, Option<String>) {
    match undo {
        Undo::Limits { before, after } | Undo::OwnerLimits { before, after } => {
            let parts = differing(before, after);
            if parts.is_empty() {
                return (None, None);
            }
            let (was, now): (Vec<_>, Vec<_>) =
                parts.iter().map(|(what, a, b)| (format!("{what} {a}"), format!("{what} {b}"))).unzip();
            (Some(was.join(", ")), Some(now.join(", ")))
        }
        Undo::Count { before, after, .. } => (Some(before.to_string()), Some(after.to_string())),
        Undo::Effort { before, after, .. } => (before.clone(), Some(after.clone())),
        Undo::Instruction { line, .. } => (None, Some(line.clone())),
        Undo::MayChange { path } => (None, Some(path.clone())),
        // Its text is in the ledger.
        Undo::StandingCheck { .. } => (None, None),
        // The first is what was asked for, the others follow from it.
        Undo::All { parts } => parts.first().map_or((None, None), before_after),
    }
}

/// Takes back the setting recorded under `id` (a [`LeadChange`] or a proposal). Returns `false`
/// when nothing is kept for it, so the caller can try its own kinds of changes.
pub fn undo(change: &mut Change<'_>, id: &str) -> IdeResult<bool> {
    let Some(undo) = change.state.ledger.undo.get(id).cloned() else { return Ok(false) };
    take_back(change.state, &undo)?;
    change.state.ledger.undo.remove(id);
    crate::retro::taken_back(change.state, id);
    refresh(change.state, change.now_ms);
    Ok(true)
}

fn take_back(state: &mut State, undo: &Undo) -> IdeResult<()> {
    match undo {
        Undo::All { parts } => parts.iter().rev().try_for_each(|part| take_back(state, part))?,
        Undo::Limits { before, after } => {
            let mut back = put_back(&state.limits, before, after);
            // The person may have lowered a limit since.
            if let Some(owner) = &state.ledger.owner {
                back = within(&back, owner);
            }
            state.limits = back;
        }
        Undo::OwnerLimits { before, after } => {
            state.limits = put_back(&state.limits, before, after);
            if let Some(owner) = &state.ledger.owner {
                state.ledger.owner = Some(put_back(owner, before, after));
            }
        }
        Undo::Count { role, before, after } => {
            if let Some(setup) = state.team.iter_mut().find(|s| s.role == *role && s.count == *after) {
                setup.count = *before;
            }
        }
        Undo::Effort { role, before, after } => {
            if let Some(setup) =
                state.team.iter_mut().find(|s| s.role == *role && s.effort.as_deref() == Some(after.as_str()))
            {
                setup.effort = before.clone();
            }
        }
        Undo::Instruction { role, line } => {
            if let Some(setup) = state.team.iter_mut().find(|s| s.role == *role) {
                let kept: Vec<&str> = setup.responsibility.lines().filter(|l| l.trim() != line.trim()).collect();
                setup.responsibility = kept.join("\n");
            }
        }
        Undo::MayChange { path } => state.delegation.may_change.retain(|p| p != path),
        Undo::StandingCheck { id } => {
            state.ledger.checks.retain(|c| c.id != *id);
            // Only where the agreement is still open; a locked check stays with its task.
            for task in state.tasks.values_mut().filter(|t| !t.checks_locked && t.card.state == TaskState::Planned) {
                task.checks.retain(|c| c.id != *id);
                task.card.checks_total = task.checks.len() as u32;
            }
        }
    }
    Ok(())
}

/// `now` with every limit that still is as in `after` set back to `before`.
fn put_back(now: &Limits, before: &Limits, after: &Limits) -> Limits {
    fn one<T: PartialEq + Clone>(now: &T, before: &T, after: &T) -> T {
        if now == after { before.clone() } else { now.clone() }
    }
    Limits {
        spend_usd: one(&now.spend_usd, &before.spend_usd, &after.spend_usd),
        cpu_cores: one(&now.cpu_cores, &before.cpu_cores, &after.cpu_cores),
        memory_gb: one(&now.memory_gb, &before.memory_gb, &after.memory_gb),
        disk_gb: one(&now.disk_gb, &before.disk_gb, &after.disk_gb),
        builders: one(&now.builders, &before.builders, &after.builders),
        testers: one(&now.testers, &before.testers, &after.testers),
        review_ms: one(&now.review_ms, &before.review_ms, &after.review_ms),
        quick_tokens: one(&now.quick_tokens, &before.quick_tokens, &after.quick_tokens),
    }
}

fn within(limits: &Limits, owner: &Limits) -> Limits {
    fn least<T: PartialOrd + Copy>(a: Option<T>, b: Option<T>) -> Option<T> {
        match (a, b) {
            (Some(a), Some(b)) => Some(if a < b { a } else { b }),
            (a, b) => a.or(b),
        }
    }
    Limits {
        spend_usd: least(limits.spend_usd, owner.spend_usd),
        cpu_cores: least(limits.cpu_cores, owner.cpu_cores),
        memory_gb: least(limits.memory_gb, owner.memory_gb),
        disk_gb: least(limits.disk_gb, owner.disk_gb),
        builders: limits.builders.min(owner.builders),
        testers: limits.testers.min(owner.testers),
        review_ms: least(limits.review_ms, owner.review_ms),
        quick_tokens: limits.quick_tokens.min(owner.quick_tokens),
    }
}

// ---------------------------------------------------------------------------------------------
// Whether something may start

/// Why nothing new may start now; `None` when there is room.
pub fn hold(state: &State) -> Option<String> {
    held(state).map(|(_, text)| text)
}

/// [`hold`] with the reason a card shows.
pub fn held(state: &State) -> Option<(HoldReason, String)> {
    stop(state).or_else(|| all_kept(state)).or_else(|| room(state, true, Coming::default()))
}

fn all_kept(state: &State) -> Option<(HoldReason, String)> {
    let (kept, limit) = (state.usage.spend_usd.reserved, state.limits.spend_usd?);
    (kept >= limit).then(|| {
        (HoldReason::Spend, format!("{} of {} is spent or kept for running tasks.", money(kept), money(limit)))
    })
}

/// Why a session may not start for its cost. Money kept for its task is there for it.
pub fn costs_too_much(state: &State, task: Option<u32>) -> Option<(HoldReason, String)> {
    let kept = task.is_some_and(|t| state.ledger.reservations.contains_key(&t));
    stop(state).or_else(|| if kept { None } else { all_kept(state) })
}

/// Why this computer has no room for one more start; `worker` for a member's session, which needs
/// memory of its own. A run inside a session uses what was reserved for that.
pub fn room(state: &State, worker: bool, coming: Coming) -> Option<(HoldReason, String)> {
    let (usage, limits) = (&state.usage, &state.limits);
    if let Some(limit) = limits.disk_gb
        && usage.disk_gb.used >= limit
    {
        return Some((
            HoldReason::Disk,
            format!("Disk is full: {} of {} GB is in use.", number(usage.disk_gb.used), number(limit)),
        ));
    }
    if let Some(limit) = limits.memory_gb {
        let need = typical(state.ledger.worker_memory_gb.values());
        let meter = &usage.memory_gb;
        // What other factories use is gone from this machine too.
        let used = meter.used + state.elsewhere.memory_gb;
        let kept = meter.reserved + state.elsewhere.memory_gb + need.unwrap_or(0.0) * f64::from(coming.workers);
        if used >= limit {
            return Some((
                HoldReason::Memory,
                format!("Memory is full: {} of {} GB is in use.", number(used), number(limit)),
            ));
        }
        if let Some(need) = need.filter(|need| worker && kept + need > limit) {
            return Some((
                HoldReason::Memory,
                format!(
                    "Another worker needs about {} GB of memory. {} of {} GB is in use or reserved.",
                    number(need),
                    number(kept),
                    number(limit)
                ),
            ));
        }
    }
    if let Some(limit) = limits.cpu_cores {
        let used = usage.cpu_cores.used + state.elsewhere.cpu_cores;
        if used >= f64::from(limit) {
            let text = if state.elsewhere.cpu_cores > 0.0 {
                format!("All {limit} cores are in use, here and in other projects.")
            } else {
                format!("All {limit} cores of this project are in use.")
            };
            return Some((HoldReason::Capacity, text));
        }
        // Each takes a core at least; how much it really takes, the next look says.
        if coming.starts > 0 && used + f64::from(coming.starts) >= f64::from(limit) {
            let text = format!("{} of {limit} cores are in use, and the rest was just given out.", number(used));
            return Some((HoldReason::Capacity, text));
        }
    }
    unmeasured(state)
}

/// A limit that can't be kept because its use is not known.
fn unmeasured(state: &State) -> Option<(HoldReason, String)> {
    let limits = &state.limits;
    state.ledger.unmeasured.iter().find_map(|what| {
        let (limited, reason, name) = match what {
            Resource::Memory => (limits.memory_gb.is_some(), HoldReason::Memory, "memory"),
            Resource::Disk => (limits.disk_gb.is_some(), HoldReason::Disk, "disk"),
            Resource::Cpu => (limits.cpu_cores.is_some(), HoldReason::Capacity, "processor"),
            Resource::Spend => return None,
        };
        limited.then(|| {
            (reason, format!("The {name} use of this project could not be measured, so its limit can't be kept."))
        })
    })
}

/// What kind of wait `why` is, which [`room`] or [`fits`] just gave for this `state`.
pub(crate) fn kind_of_wait(state: &State, why: &(HoldReason, String)) -> WaitingStartState {
    let blind = unmeasured(state).is_some_and(|unknown| unknown == *why);
    if blind { WaitingStartState::Unmeasured } else { WaitingStartState::Held }
}

/// Why running work has to stop too: the money is spent, or the review date has come. The
/// caller pauses at the next safe step; nothing is thrown away.
pub fn stop(state: &State) -> Option<(HoldReason, String)> {
    let now = state.alive_ms.max(state.ledger.sampled_ms.unwrap_or_default());
    if let Some(review) = state.limits.review_ms
        && now >= review
    {
        return Some((HoldReason::Decision, format!("The review date, {}, has come. Renew it to go on.", day(review))));
    }
    let limit = state.limits.spend_usd?;
    let used = state.usage.spend_usd.used;
    (used >= limit)
        .then(|| (HoldReason::Spend, format!("The spend limit is reached: {} of {}.", money(used), money(limit))))
}

/// Why this task may not start now: [`held`], or its own likely use would pass a limit.
pub fn fits(state: &State, task: u32) -> Option<(HoldReason, String)> {
    if state.ledger.reservations.contains_key(&task) {
        return stop(state);
    }
    if let Some(held) = held(state) {
        return Some(held);
    }
    if let (Some(limit), Some(expected)) = (state.limits.spend_usd, expected(state, task)) {
        let left = limit - state.usage.spend_usd.reserved;
        if expected.usd > left {
            return Some((
                HoldReason::Spend,
                format!(
                    "#{task} needs about {}, and {} of {} is left.",
                    money(expected.usd),
                    money(left),
                    money(limit)
                ),
            ));
        }
    }
    if let (Some(limit), Some(need)) = (state.limits.disk_gb, typical(state.ledger.worktree_gb.values())) {
        let committed = state.usage.disk_gb.reserved;
        if committed + need > limit {
            return Some((
                HoldReason::Disk,
                format!(
                    "#{task} needs about {} GB of disk. {} of {} GB is in use or reserved.",
                    number(need),
                    number(committed),
                    number(limit)
                ),
            ));
        }
    }
    None
}

/// What tasks like this one have cost: the middle of the last finished ones of its size, else of
/// any size. Tasks with an unknown part do not count. `None` when there is nothing to go by.
pub fn expected(state: &State, task: u32) -> Option<Expected> {
    let size = state.tasks.get(&task)?.card.size;
    let mut done: Vec<(&u32, f64, f64, TaskSize)> = state
        .tasks
        .iter()
        .filter(|(id, _)| **id != task)
        .filter_map(|(id, t)| Some((id, t.done_ms?, t.card.cost_usd?, t.card.size)))
        .collect();
    done.sort_by(|a, b| b.1.total_cmp(&a.1));
    if done.iter().any(|d| d.3 == size) {
        done.retain(|d| d.3 == size);
    }
    done.truncate(ESTIMATE_FROM);
    let usd = typical(done.iter().map(|d| &d.2))?;
    let mut from: Vec<u32> = done.iter().map(|d| *d.0).collect();
    from.sort_unstable();
    Some(Expected { usd, from })
}

/// Keeps room for `task` before it starts; refused when it does not fit. A repeat changes nothing.
pub fn reserve(change: &mut Change<'_>, task: u32) -> IdeResult<()> {
    if let Some((_, why)) = fits(change.state, task) {
        return Err(IdeError::unavailable(why));
    }
    if change.state.ledger.reservations.contains_key(&task) {
        return Ok(());
    }
    if !change.state.tasks.contains_key(&task) {
        return Err(IdeError::not_found(format!("#{task} does not exist")));
    }
    let usd = expected(change.state, task).map(|e| e.usd);
    let disk_gb = typical(change.state.ledger.worktree_gb.values());
    change.state.ledger.reservations.insert(task, Reservation { usd, disk_gb, at_ms: change.now_ms });
    let text = match usd {
        Some(usd) => format!("#{task} started with about {} kept for it", money(usd)),
        None => format!("#{task} started. Nothing like it has finished yet, so its cost can't be estimated"),
    };
    record(change.state, change.now_ms, UsageKind::Start, text, Some(task), None);
    refresh(change.state, change.now_ms);
    change.touch(task);
    Ok(())
}

/// Ends the reservation of a task that is done, set aside or released. What it did spend stays
/// counted. `done` puts the cost on the card when all of it is known. A repeat changes nothing.
pub fn settle(change: &mut Change<'_>, task: u32, done: bool) {
    change.state.ledger.reservations.remove(&task);
    let cost = cost_of(change.state, task);
    if let Some(record) = change.state.tasks.get_mut(&task) {
        record.spent_usd = cost.usd;
        if done {
            record.card.cost_usd = cost.usd.filter(|_| !cost.at_least);
        }
    }
    refresh(change.state, change.now_ms);
    change.touch(task);
}

/// A card waits for `reason`: one line in the record until the reason changes.
pub fn waited(state: &mut State, now_ms: f64, task: Option<u32>, reason: &str) {
    let last = state.usage.record.iter().find(|r| r.kind == UsageKind::Wait && r.task == task);
    let started = state.usage.record.iter().find(|r| r.kind == UsageKind::Start && r.task == task);
    let again = last.is_some_and(|l| l.text == reason && started.is_none_or(|s| s.at_ms <= l.at_ms));
    if !again {
        record(state, now_ms, UsageKind::Wait, reason.to_owned(), task, None);
    }
}

// ---------------------------------------------------------------------------------------------
// The line

fn is_planned(start: &WaitingStart) -> bool {
    start.kind == StartKind::Task
}

/// Takes in what the host's own starts wait for ([`crate::line::Line::shown`]).
pub fn in_line(change: &mut Change<'_>, starts: Vec<WaitingStart>) {
    let now = change.now_ms;
    let (planned, before): (Vec<_>, Vec<_>) =
        std::mem::take(&mut change.state.usage.queue).into_iter().partition(is_planned);
    let same = |a: &WaitingStart, b: &WaitingStart| {
        (a.kind, a.task, &a.member, &a.what, &a.config, a.since_ms)
            == (b.kind, b.task, &b.member, &b.what, &b.config, b.since_ms)
    };
    for start in starts.iter().filter(|s| !before.iter().any(|b| same(b, s))) {
        let text = format!("{} waits in line. {}", name_of(start), start.text);
        record(change.state, now, UsageKind::Wait, text, start.task, None);
    }
    for task in starts.iter().chain(&before).filter_map(|s| s.task) {
        change.touch(task);
    }
    change.state.usage.queue = starts.into_iter().chain(planned).collect();
}

/// Puts the planned tasks that only a limit holds behind the host's starts: as many as there are
/// free places in Building.
pub(crate) fn line_up(state: &mut State, planned: &[u32], places: usize) {
    let held: Vec<WaitingStart> = planned
        .iter()
        .filter_map(|id| {
            let hold = state.tasks.get(id)?.card.hold.clone()?;
            let why = fits(state, *id)?;
            (why == (hold.reason, hold.text.clone())).then(|| WaitingStart {
                state: kind_of_wait(state, &why),
                kind: StartKind::Task,
                task: Some(*id),
                member: None,
                what: None,
                reason: hold.reason,
                text: hold.text,
                since_ms: hold.since_ms,
                id: None,
                yours: false,
                config: None,
                place: None,
            })
        })
        .take(places)
        .collect();
    state.usage.queue.retain(|s| !is_planned(s));
    state.usage.queue.extend(held);
}

/// What a card says while something of its task waits in line. A start of the person there is not
/// the task's: its work goes on.
pub(crate) fn waits_in_line(state: &State, task: u32) -> Option<(HoldReason, String)> {
    let start = state.usage.queue.iter().find(|s| s.task == Some(task) && !is_planned(s) && !s.yours)?;
    let for_a_place = start.kind == StartKind::Session && start.reason == HoldReason::Capacity;
    if for_a_place && start.text.starts_with("Waits for a ") {
        return Some((start.reason, start.text.clone()));
    }
    Some((start.reason, format!("{} waits in line. {}", name_of(start), start.text)))
}

fn name_of(start: &WaitingStart) -> String {
    if let Some(config) = start.config.as_ref().filter(|_| start.yours) {
        return format!("Your start of {config}");
    }
    let name = match start.kind {
        StartKind::Task => "The task",
        StartKind::Session => "Its next session",
        StartKind::Check => "A check run",
        StartKind::Build => "A build",
        StartKind::Server => "A dev server",
        StartKind::Landing => "Its landing",
    };
    name.into()
}

/// Whether the first of the factory's own starts in line waits for memory and the person was not
/// asked about it since. The person's own start asks nothing: they can start it now.
pub fn is_stuck(state: &State) -> bool {
    let first = state.usage.queue.iter().find(|s| !s.yours).filter(|s| s.reason == HoldReason::Memory);
    let Some(first) = first else { return false };
    !state.decisions.iter().any(|d| {
        d.id.starts_with("limit-memory-") && (d.state == DecisionState::Waiting || d.asked_ms >= first.since_ms)
    })
}

/// Nothing runs that could give memory back, so only the person can help: they are asked once for
/// each start that waits like that.
pub fn stuck(change: &mut Change<'_>) {
    if is_stuck(change.state) {
        ask_to_raise(change, Resource::Memory);
    }
}

/// Keeps what the agents said about their plans. A window nobody spoke of again stays until it ends.
pub fn plans(change: &mut Change<'_>, windows: Vec<PlanWindow>) {
    change.state.usage.plans = plans_after(change.state, change.now_ms, windows);
}

pub fn plans_after(state: &State, now_ms: f64, windows: Vec<PlanWindow>) -> Vec<PlanWindow> {
    let mut out = windows;
    for old in &state.usage.plans {
        if !out.iter().any(|w| (&w.provider, &w.window) == (&old.provider, &old.window)) {
            out.push(old.clone());
        }
    }
    out.retain(|w| w.resets_ms.is_none_or(|at| at > now_ms));
    out.sort_by(|a, b| (&a.provider, &a.window).cmp(&(&b.provider, &b.window)));
    out
}

// ---------------------------------------------------------------------------------------------
// What is used

/// Counts what a session reports. Reports carry totals, so a repeated or late one adds nothing.
pub fn spent(change: &mut Change<'_>, report: SpendReport) {
    let now = change.now_ms;
    let was = level(change.state.usage.spend_usd.used, change.state.limits.spend_usd);
    let ledger = &mut change.state.ledger;
    let task_key = report.task.unwrap_or(0);
    let session = ledger.sessions.entry(report.session.clone()).or_insert_with(|| SessionSpend {
        run: report.run.clone(),
        total_usd: None,
        ended: Vec::new(),
        unknown: BTreeSet::new(),
        silent: Vec::new(),
    });
    let total = report.total_usd.filter(|t| t.is_finite() && *t >= 0.0);
    let mut newly_unknown = false;
    let added = match total {
        Some(total) => {
            let same_run = session.run == report.run;
            if !same_run {
                session.ended.extend(session.total_usd.take());
                session.run = report.run.clone();
                // A resumed session goes on from zero or from a total its provider had saved, and
                // after a crash that isn't always the last one. What was counted isn't counted again.
                session.total_usd = session.ended.iter().copied().filter(|e| *e <= total).reduce(f64::max);
            }
            let before = session.total_usd.unwrap_or(0.0);
            // Less than before is an older report that arrived late.
            let added = (total - before).max(0.0);
            session.total_usd = Some(total.max(before));
            // A total covers the turns before it, but only those of its own run.
            if same_run {
                session.unknown.remove(&task_key);
                session.silent.retain(|q| q.task != task_key);
            }
            added
        }
        None => {
            newly_unknown = session.unknown.insert(task_key);
            let silent =
                Silent { day: day(now), task: task_key, member: report.member.clone(), model: report.model.clone() };
            if !session.silent.contains(&silent) {
                session.silent.push(silent);
            }
            0.0
        }
    };
    if added > 0.0 {
        let day = day(now);
        let line =
            ledger.lines.iter_mut().rev().find(|l| {
                l.day == day && l.task == report.task && l.member == report.member && l.model == report.model
            });
        match line {
            Some(line) => line.usd += added,
            None => ledger.lines.push(SpendLine {
                day,
                task: report.task,
                member: report.member.clone(),
                model: report.model.clone(),
                usd: added,
            }),
        }
    }
    if newly_unknown {
        let on = report.task.map(|t| format!(" on #{t}")).unwrap_or_default();
        let text =
            format!("{} worked{on} and no cost was reported. The spend shown is at least that much", report.member);
        record(change.state, now, UsageKind::Start, text, report.task, None);
    }
    if let Some(task) = report.task {
        let cost = cost_of(change.state, task);
        if let Some(record) = change.state.tasks.get_mut(&task) {
            record.spent_usd = cost.usd;
            if record.done_ms.is_some() {
                record.card.cost_usd = cost.usd.filter(|_| !cost.at_least);
            }
        }
        change.touch(task);
    }
    refresh(change.state, now);
    crossed(change, Resource::Spend, was);
}

/// Whether `sample` says anything the record does not: saves a write per look.
pub fn worth_recording(state: &State, sample: &Sample) -> bool {
    let Some(last) = state.ledger.sampled_ms else { return true };
    let usage = &state.usage;
    let moved = |new: Option<f64>, old: f64, limit: Option<f64>, step: f64| {
        new.is_some_and(|new| (new - old).abs() >= step || level(new, limit) != level(old, limit))
    };
    let memory = sample.memory_bytes.map(|b| b / MEMORY_GB);
    let disk = sample.disk_bytes.flatten().map(|b| b / DISK_GB);
    let cores = state.limits.cpu_cores.map(f64::from);
    let names = |parts: &[UsagePart]| parts.iter().map(|p| (p.name.clone(), p.member.clone())).collect::<Vec<_>>();
    state.alive_ms - last >= 300_000.0
        || names(&sample.parts) != names(&usage.parts)
        || missing(sample, &state.ledger.unmeasured) != state.ledger.unmeasured
        || (sample.machine.is_some() && sample.machine != state.ledger.machine)
        || moved(sample.cpu_cores, usage.cpu_cores.used, cores, 0.5)
        || moved(memory, usage.memory_gb.used, state.limits.memory_gb, 0.25)
        || moved(disk, usage.disk_gb.used, state.limits.disk_gb, 0.1)
}

fn missing(sample: &Sample, before: &[Resource]) -> Vec<Resource> {
    let mut out = Vec::new();
    if sample.cpu_cores.is_none() {
        out.push(Resource::Cpu);
    }
    if sample.memory_bytes.is_none() {
        out.push(Resource::Memory);
    }
    let disk = match sample.disk_bytes {
        Some(bytes) => bytes.is_none(),
        None => before.contains(&Resource::Disk),
    };
    if disk {
        out.push(Resource::Disk);
    }
    out
}

/// Takes in what the host measured. Passing 80 % of the disk starts a cleanup.
pub fn measured(change: &mut Change<'_>, sample: Sample) {
    let now = change.now_ms;
    let state = &mut *change.state;
    let limits = state.limits.clone();
    let was = [
        (Resource::Cpu, level(state.usage.cpu_cores.used, limits.cpu_cores.map(f64::from))),
        (Resource::Memory, level(state.usage.memory_gb.used, limits.memory_gb)),
        (Resource::Disk, level(state.usage.disk_gb.used, limits.disk_gb)),
    ];
    state.ledger.unmeasured = missing(&sample, &state.ledger.unmeasured);
    state.ledger.sampled_ms = Some(now);
    state.usage.read_ms = Some(now);
    state.usage.parts.clone_from(&sample.parts);
    if sample.machine.is_some() {
        state.ledger.machine.clone_from(&sample.machine);
    }
    if let Some(cores) = sample.cpu_cores {
        state.usage.cpu_cores.used = round(cores);
    }
    if let Some(bytes) = sample.memory_bytes {
        state.usage.memory_gb.used = round(bytes / MEMORY_GB);
    }
    if let Some(Some(bytes)) = sample.disk_bytes {
        state.usage.disk_gb.used = round(bytes / DISK_GB);
        state.ledger.worktree_gb = sample.worktrees.iter().map(|(task, b)| (*task, round(b / DISK_GB))).collect();
    }
    let gone: Vec<String> =
        state.members.iter().filter(|m| m.state == MemberState::Gone).map(|m| m.name.clone()).collect();
    state.ledger.worker_memory_gb.retain(|name, _| !gone.contains(name));
    for (member, bytes) in &sample.workers {
        let most = state.ledger.worker_memory_gb.entry(member.clone()).or_default();
        *most = most.max(round(bytes / MEMORY_GB));
    }
    let (cpu, memory, disk) = (state.usage.cpu_cores.used, state.usage.memory_gb.used, state.usage.disk_gb.used);
    let today = today(state, now);
    today.peak_cpu = today.peak_cpu.max(cpu);
    today.peak_memory_gb = today.peak_memory_gb.max(memory);
    today.peak_disk_gb = today.peak_disk_gb.max(disk);
    refresh(change.state, now);
    for (resource, was) in was {
        crossed(change, resource, was);
    }
    clean_again(change);
}

/// What could not go while it was in use may go by now: as long as the disk is nearly full, each
/// finished task is a reason to look again. Otherwise a full disk would hold the board for ever.
fn clean_again(change: &mut Change<'_>) {
    let state = &*change.state;
    if level(state.usage.disk_gb.used, state.limits.disk_gb) == Level::Fine {
        return;
    }
    let cleaned = state.usage.record.iter().filter(|r| r.kind == UsageKind::Cleanup).map(|r| r.at_ms);
    let last = cleaned.fold(0.0, f64::max);
    let since = state.tasks.values().any(|t| t.done_ms.is_some_and(|d| d > last));
    if since && !change.pending(None, |k| matches!(k, EffectKind::CleanUp { .. })) {
        change.effect(None, by_itself());
    }
}

/// A cleanup nobody asked for.
fn by_itself() -> EffectKind {
    EffectKind::CleanUp { task: None, old_saved: false, by_person: false }
}

/// Records that a level was passed, once, and does what follows from it.
fn crossed(change: &mut Change<'_>, resource: Resource, was: Level) {
    let (usage, limits) = (&change.state.usage, &change.state.limits);
    let (name, used, limit, show): (_, _, _, fn(f64) -> String) = match resource {
        Resource::Spend => ("Spend", usage.spend_usd.used, limits.spend_usd, money),
        Resource::Cpu => {
            ("Processor", usage.cpu_cores.used, limits.cpu_cores.map(f64::from), |v| format!("{} cores", number(v)))
        }
        Resource::Memory => ("Memory", usage.memory_gb.used, limits.memory_gb, |v| format!("{} GB", number(v))),
        Resource::Disk => ("Disk", usage.disk_gb.used, limits.disk_gb, |v| format!("{} GB", number(v))),
    };
    let (now, Some(limit)) = (level(used, limit), limit) else { return };
    if now <= was {
        return;
    }
    let (kind, text) = match now {
        Level::Full => (
            UsageKind::LimitReached,
            format!("{name} reached its limit: {} of {}. Nothing new starts", show(used), show(limit)),
        ),
        _ => (UsageKind::Peak, format!("{name} passed 80 % of its limit: {} of {}", show(used), show(limit))),
    };
    record(change.state, change.now_ms, kind, text, None, None);
    match resource {
        Resource::Disk => change.effect(None, by_itself()),
        Resource::Spend if now == Level::Full => ask_to_raise(change, Resource::Spend),
        _ => {}
    }
}

/// Takes in what a cleanup did. When the disk is still full after one, the person is asked once.
pub fn cleaned(change: &mut Change<'_>, task: Option<u32>, receipt: CleanupReceipt) {
    let already = change
        .state
        .usage
        .record
        .iter()
        .any(|r| r.kind == UsageKind::Cleanup && r.at_ms == receipt.at_ms && r.task == task);
    if already {
        return;
    }
    let freed = receipt.freed_bytes;
    let text = match receipt.reclaimed.len() {
        0 => "Cleaned up: nothing could go".to_owned(),
        1 => format!("Cleaned up {}", receipt.reclaimed[0].what),
        n => format!("Cleaned up {} and {} more", receipt.reclaimed[0].what, n - 1),
    };
    record(change.state, receipt.at_ms, UsageKind::Cleanup, text, task, Some(freed));
    let used = &mut change.state.usage.disk_gb.used;
    *used = round((*used - freed / DISK_GB).max(0.0));
    if let Some(record) = task.and_then(|t| change.state.tasks.get_mut(&t)) {
        record.cleanup = Some(receipt);
    }
    if let Some(task) = task {
        change.touch(task);
    }
    refresh(change.state, change.now_ms);
    if level(change.state.usage.disk_gb.used, change.state.limits.disk_gb) == Level::Full {
        ask_to_raise(change, Resource::Disk);
    }
}

// ---------------------------------------------------------------------------------------------
// Asking for more

const RAISE: &str = "raise";
const KEEP: &str = "no";

/// One question to the person about raising a full limit; none while one about it waits.
pub fn ask_to_raise(change: &mut Change<'_>, resource: Resource) {
    let state = &mut *change.state;
    let Some((name, limit, unit)) = (match resource {
        Resource::Spend => state.limits.spend_usd.map(|l| ("spend", l, "")),
        Resource::Memory => state.limits.memory_gb.map(|l| ("memory", l, " GB")),
        Resource::Disk => state.limits.disk_gb.map(|l| ("disk", l, " GB")),
        Resource::Cpu => None,
    }) else {
        return;
    };
    let prefix = format!("limit-{name}-");
    if state.decisions.iter().any(|d| d.state == DecisionState::Waiting && d.id.starts_with(&prefix)) {
        return;
    }
    let show = |v: f64| if unit.is_empty() { money(v) } else { format!("{}{unit}", number(v)) };
    // More than the machine has would hold nothing.
    let to = raised(limit).min(most(state, resource));
    if to <= limit {
        return;
    }
    let waiting: Vec<u32> = state
        .tasks
        .values()
        .filter(|t| t.card.state == TaskState::Planned && t.card.hold.is_none())
        .map(|t| t.card.id)
        .collect();
    let used = match resource {
        Resource::Spend => state.usage.spend_usd.used,
        Resource::Memory => state.usage.memory_gb.used,
        _ => state.usage.disk_gb.used,
    };
    let id = format!("{prefix}{}", uuid::Uuid::new_v4());
    let question = format!("Raise {name} from {} to {}?", show(limit), show(to));
    let why = match resource {
        Resource::Disk => "A cleanup ran and nothing more can go without losing work.",
        Resource::Spend => "Running work stops at its next step until you decide.",
        _ => "Nothing new starts until some of it is free.",
    };
    state.decisions.push(Decision {
        id: id.clone(),
        kind: DecisionKind::Limit,
        task: None,
        question: question.clone(),
        recommendation: None,
        why: Some(why.into()),
        impact: vec![format!("{} of {} is in use", show(used), show(limit))],
        options: vec![
            DecisionOption {
                id: RAISE.into(),
                label: format!("Raise to {}", show(to)),
                detail: None,
                recommended: false,
            },
            DecisionOption { id: KEEP.into(), label: "Not Now".into(), detail: None, recommended: false },
        ],
        proof: Vec::new(),
        diff: None,
        blocks: waiting,
        by: "Factory".into(),
        asked_ms: change.now_ms,
        state: DecisionState::Waiting,
        answer: None,
        answered_ms: None,
        revision: 1,
        repository: None,
        fault: None,
    });
    change.effect(None, EffectKind::Notify { title: question, text: why.into(), decision: Some(id), in_window: true });
}

/// What the machine has of it.
fn most(state: &State, resource: Resource) -> f64 {
    let has = state.ledger.machine.as_ref().and_then(|m| match resource {
        Resource::Spend => None,
        Resource::Cpu => m.cores.map(f64::from),
        Resource::Memory => m.memory_gb,
        Resource::Disk => m.disk_gb,
    });
    has.unwrap_or(f64::INFINITY)
}

/// Half as much again, in whole tens: enough to go on with, and a number to agree to.
pub(crate) fn raised(limit: f64) -> f64 {
    let to = limit * 1.5;
    if to >= 20.0 { (to / 10.0).ceil() * 10.0 } else { to.ceil() }
}

/// Carries out the person's answer to a question made by [`ask_to_raise`]. Returns `false` for
/// any other decision. The engine has recorded the answer already.
pub fn answered(change: &mut Change<'_>, decision: &Decision, option: &str) -> IdeResult<bool> {
    let resource = match decision.id.strip_prefix("limit-").and_then(|r| r.split('-').next()) {
        Some("spend") => Resource::Spend,
        Some("memory") => Resource::Memory,
        Some("disk") => Resource::Disk,
        _ => return Ok(false),
    };
    if *change.actor != Actor::Person {
        return Err(IdeError::invalid("Only the person raises a limit"));
    }
    if option != RAISE {
        return Ok(true);
    }
    // The amount that was agreed to, whatever the limit is by now.
    let agreed = decision
        .options
        .iter()
        .find(|o| o.id == RAISE)
        .and_then(|o| {
            o.label.chars().filter(|c| c.is_ascii_digit() || *c == '.').collect::<String>().parse::<f64>().ok()
        })
        .ok_or_else(|| IdeError::internal("the question holds no amount"))?
        .min(most(change.state, resource));
    let mut limits = change.state.limits.clone();
    let slot = match resource {
        Resource::Spend => &mut limits.spend_usd,
        Resource::Memory => &mut limits.memory_gb,
        _ => &mut limits.disk_gb,
    };
    if slot.is_none_or(|now| now >= agreed) {
        return Ok(true);
    }
    *slot = Some(agreed);
    set_limits(change, limits)?;
    Ok(true)
}

/// Questions about a limit that no longer is in the way need no answer.
fn withdraw_settled_questions(change: &mut Change<'_>) {
    let now = change.now_ms;
    let (usage, limits) = (change.state.usage.clone(), change.state.limits.clone());
    for d in change.state.decisions.iter_mut().filter(|d| d.state == DecisionState::Waiting) {
        let (used, limit) = match d.id.strip_prefix("limit-").and_then(|r| r.split('-').next()) {
            Some("spend") => (usage.spend_usd.used, limits.spend_usd),
            Some("memory") => (usage.memory_gb.used, limits.memory_gb),
            Some("disk") => (usage.disk_gb.used, limits.disk_gb),
            _ => continue,
        };
        if level(used, limit) != Level::Full {
            d.state = DecisionState::Withdrawn;
            d.answered_ms = Some(now);
            d.revision += 1;
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The record

/// What was spent on something; `usd` is `None` when nothing is known.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Cost {
    pub usd: Option<f64>,
    /// A part was never reported.
    pub at_least: bool,
}

pub fn cost_of(state: &State, task: u32) -> Cost {
    cost(state, |t| t == Some(task), |t| t == task)
}

fn cost(state: &State, line: impl Fn(Option<u32>) -> bool, unknown: impl Fn(u32) -> bool) -> Cost {
    let mut usd = None;
    for l in state.ledger.lines.iter().filter(|l| line(l.task)) {
        *usd.get_or_insert(0.0) += l.usd;
    }
    let at_least = state.ledger.sessions.values().any(|s| s.unknown.iter().any(|t| unknown(*t)));
    Cost { usd: usd.map(cents), at_least }
}

/// Spend of the days `from..=to` (`2026-12-22`), added up by what `key` names.
pub fn spend_by(
    state: &State,
    from: &str,
    to: &str,
    key: impl Fn(&SpendLine) -> Option<String>,
) -> BTreeMap<String, f64> {
    let mut out = BTreeMap::new();
    for line in state.ledger.lines.iter().filter(|l| l.day.as_str() >= from && l.day.as_str() <= to) {
        if let Some(key) = key(line) {
            *out.entry(key).or_insert(0.0) += line.usd;
        }
    }
    out.values_mut().for_each(|v| *v = cents(*v));
    out
}

/// What each role cost on each model on the days from `from_ms` until before `to_ms`, the dearest
/// first. Sessions that reported no cost are counted beside it: nothing is made up for them.
pub fn spend_by_role(state: &State, from_ms: f64, to_ms: f64) -> Vec<RoleSpend> {
    let (from, to) = (day(from_ms), day((to_ms - 1.0).max(from_ms)));
    let within = |d: &str| d >= from.as_str() && d <= to.as_str();
    /// The dollars, and the sessions that told none.
    type Row<'a> = (Option<f64>, BTreeSet<&'a str>);
    let mut rows: BTreeMap<(Option<Role>, Option<String>), Row<'_>> = BTreeMap::new();
    for line in state.ledger.lines.iter().filter(|l| within(&l.day)) {
        let row = rows.entry((crate::health::role_of(state, &line.member), line.model.clone())).or_default();
        *row.0.get_or_insert(0.0) += line.usd;
    }
    for (id, session) in &state.ledger.sessions {
        // Before the days were kept, only the turns of the task say when that was.
        let undated = session.unknown.iter().filter(|t| session.silent.iter().all(|q| q.task != **t));
        let earlier: Vec<Silent> = undated.flat_map(|t| silent_turns(state, id, *t)).collect();
        for q in session.silent.iter().chain(&earlier).filter(|q| within(&q.day)) {
            let row = rows.entry((crate::health::role_of(state, &q.member), q.model.clone())).or_default();
            row.1.insert(id.as_str());
        }
    }
    let mut out: Vec<RoleSpend> = rows
        .into_iter()
        .map(|((role, model), (usd, unpriced))| RoleSpend {
            role,
            model,
            usd: usd.map(cents),
            unpriced: unpriced.len() as u32,
        })
        .collect();
    out.sort_by(|a, b| b.usd.unwrap_or(-1.0).total_cmp(&a.usd.unwrap_or(-1.0)));
    out
}

/// The turns of a session on a task that ended without a cost.
fn silent_turns(state: &State, session: &str, task: u32) -> Vec<Silent> {
    let uses = state.tasks.get(&task).into_iter().flat_map(|t| &t.uses).filter(|u| u.session == session);
    uses.flat_map(|u| {
        u.turns.iter().filter(|t| t.cost_usd.is_none()).filter_map(|t| t.ended_ms).map(move |ended| Silent {
            day: day(ended),
            task,
            member: u.member.clone(),
            model: u.model.clone(),
        })
    })
    .collect()
}

pub fn record(state: &mut State, at_ms: f64, kind: UsageKind, text: String, task: Option<u32>, bytes: Option<f64>) {
    state.usage.record.insert(0, UsageRecord { at_ms, kind, text, task, bytes });
    state.usage.record.truncate(RECORD_LINES);
}

fn today(state: &mut State, now_ms: f64) -> &mut UsageDay {
    let day = day(now_ms);
    let days = &mut state.usage.days;
    let at = days.iter().rposition(|d| d.day == day).unwrap_or_else(|| {
        days.push(UsageDay { day, usd: 0.0, peak_cpu: 0.0, peak_memory_gb: 0.0, peak_disk_gb: 0.0 });
        days.len() - 1
    });
    &mut days[at]
}

/// A usage with nothing in it, for a factory that starts.
pub fn no_usage(limits: &Limits) -> Usage {
    let meter = |limit| Meter { used: 0.0, reserved: 0.0, peak: 0.0, limit, enforced: true, estimate: false };
    Usage {
        spend_usd: meter(limits.spend_usd),
        cpu_cores: meter(limits.cpu_cores.map(f64::from)),
        memory_gb: meter(limits.memory_gb),
        disk_gb: meter(limits.disk_gb),
        record: Vec::new(),
        by_task: Vec::new(),
        days: Vec::new(),
        suggestion: None,
        queue: Vec::new(),
        parts: Vec::new(),
        plans: Vec::new(),
        read_ms: None,
    }
}

/// Works the meters, costs and estimates out again from the ledger and the measurements.
pub fn refresh(state: &mut State, now_ms: f64) {
    let mut spent_by_day: BTreeMap<String, f64> = BTreeMap::new();
    for line in &state.ledger.lines {
        *spent_by_day.entry(line.day.clone()).or_default() += line.usd;
    }
    today(state, now_ms);
    for (day, usd) in spent_by_day {
        match state.usage.days.iter_mut().find(|d| d.day == day) {
            Some(d) => d.usd = cents(usd),
            None => state.usage.days.push(UsageDay {
                day,
                usd: cents(usd),
                peak_cpu: 0.0,
                peak_memory_gb: 0.0,
                peak_disk_gb: 0.0,
            }),
        }
    }
    state.usage.days.sort_by(|a, b| a.day.cmp(&b.day));

    let all = cost(state, |_| true, |_| true);
    let used = all.usd.unwrap_or(0.0);
    let (mut spend, mut disk) = (used, state.usage.disk_gb.used);
    let mut unestimated = false;
    for (task, reservation) in &state.ledger.reservations {
        match reservation.usd {
            Some(usd) => spend += (usd - cost_of(state, *task).usd.unwrap_or(0.0)).max(0.0),
            None => unestimated = true,
        }
        if let Some(gb) = reservation.disk_gb {
            disk += (gb - state.ledger.worktree_gb.get(task).copied().unwrap_or(0.0)).max(0.0);
        }
    }
    let active = |m: &&Member| matches!(m.state, MemberState::Working | MemberState::Waiting) && m.session.is_some();
    let workers = state.members.iter().filter(active).count() as f64;
    // The IDE and what no member runs keep what they have; a member at work may take what one usually does.
    let others = state.usage.parts.iter().filter(|p| p.place != UsagePlace::Worktree || p.member.is_none());
    let others: f64 = others.map(|p| p.memory_gb).sum();
    let memory = others + typical(state.ledger.worker_memory_gb.values()).unwrap_or(0.0) * workers;
    let peaks = today(state, now_ms).clone();

    let limits = state.limits.clone();
    let unmeasured = state.ledger.unmeasured.clone();
    let usage = &mut state.usage;
    let set = |meter: &mut Meter, reserved: f64, peak: f64, limit: Option<f64>, estimate: bool| {
        meter.reserved = round(reserved.max(meter.used));
        meter.peak = peak;
        meter.limit = limit;
        meter.enforced = true;
        meter.estimate = estimate;
    };
    usage.spend_usd.used = used;
    let at_least = all.at_least;
    set(&mut usage.spend_usd, cents(spend), used, limits.spend_usd, at_least);
    usage.spend_usd.reserved = cents(spend.max(used));
    let cores = usage.cpu_cores.used;
    set(
        &mut usage.cpu_cores,
        cores,
        peaks.peak_cpu,
        limits.cpu_cores.map(f64::from),
        unmeasured.contains(&Resource::Cpu),
    );
    set(&mut usage.memory_gb, memory, peaks.peak_memory_gb, limits.memory_gb, unmeasured.contains(&Resource::Memory));
    set(&mut usage.disk_gb, disk, peaks.peak_disk_gb, limits.disk_gb, unmeasured.contains(&Resource::Disk));

    state.usage.by_task = by_task(state);
    state.usage.suggestion = suggestion(state, unestimated);
}

/// Finished tasks newest first with their cost, then estimates of running ones and the next.
fn by_task(state: &State) -> Vec<TaskCost> {
    let mut done: Vec<&crate::state::TaskRecord> = state.tasks.values().filter(|t| t.done_ms.is_some()).collect();
    done.sort_by(|a, b| b.done_ms.unwrap_or(0.0).total_cmp(&a.done_ms.unwrap_or(0.0)));
    let mut out: Vec<TaskCost> = done
        .into_iter()
        .map(|t| {
            let cost = cost_of(state, t.card.id);
            // Work done before the factory kept a ledger has no lines, only what the card says.
            let usd = cost.usd.or(t.card.cost_usd);
            TaskCost {
                task: t.card.id,
                title: t.card.title.clone(),
                usd,
                estimate: cost.at_least && usd.is_some(),
                done: true,
            }
        })
        .collect();
    for (id, reservation) in &state.ledger.reservations {
        if let Some(t) = state.tasks.get(id).filter(|t| t.done_ms.is_none()) {
            out.push(TaskCost {
                task: *id,
                title: t.card.title.clone(),
                usd: reservation.usd,
                estimate: true,
                done: false,
            });
        }
    }
    if let Some(next) =
        state.tasks.values().find(|t| t.card.next && !state.ledger.reservations.contains_key(&t.card.id))
    {
        let usd = expected(state, next.card.id).map(|e| e.usd);
        out.push(TaskCost { task: next.card.id, title: next.card.title.clone(), usd, estimate: true, done: false });
    }
    out
}

fn suggestion(state: &State, unestimated: bool) -> Option<String> {
    let unknown: BTreeSet<u32> = state.ledger.sessions.values().flat_map(|s| s.unknown.iter().copied()).collect();
    if !unknown.is_empty() {
        let tasks: Vec<String> = unknown.iter().filter(|t| **t != 0).take(3).map(|t| format!("#{t}")).collect();
        let of = if tasks.is_empty() { "some work".into() } else { list(&tasks) };
        return Some(format!(
            "The cost of {of} was not reported, so the spend is at least {}.",
            money(state.usage.spend_usd.used)
        ));
    }
    let next = state.tasks.values().find(|t| t.card.next);
    if let Some(next) = next
        && let Some(e) = expected(state, next.card.id)
    {
        let from: Vec<String> = e.from.iter().map(|t| format!("#{t}")).collect();
        return Some(format!(
            "#{} {}: about {}, based on {}.",
            next.card.id,
            next.card.title,
            money(e.usd),
            list(&from)
        ));
    }
    unestimated.then(|| "Nothing comparable has finished yet, so the cost of running tasks can't be estimated.".into())
}

// ---------------------------------------------------------------------------------------------
// Numbers and words

/// The middle of what was seen, so that one unusual task does not decide.
fn typical<'a>(values: impl Iterator<Item = &'a f64>) -> Option<f64> {
    let mut values: Vec<f64> = values.copied().filter(|v| *v > 0.0).collect();
    values.sort_by(f64::total_cmp);
    let mid = values.len() / 2;
    match values.len() {
        0 => None,
        n if n % 2 == 1 => Some(values[mid]),
        _ => Some((values[mid - 1] + values[mid]) / 2.0),
    }
}

pub fn round(v: f64) -> f64 {
    // An empty sum is -0.0, which people would read as "-0".
    (v * 100.0).round() / 100.0 + 0.0
}

/// Added-up floats, without the dust; a tenth of a cent still counts.
fn cents(v: f64) -> f64 {
    (v * 1e4).round() / 1e4
}

pub(crate) fn money(usd: f64) -> String {
    if (usd - usd.round()).abs() < 0.005 { format!("${usd:.0}") } else { format!("${usd:.2}") }
}

pub(crate) fn number(v: f64) -> String {
    if (v - v.round()).abs() < 0.05 { format!("{v:.0}") } else { format!("{v:.1}") }
}

pub(crate) fn list(items: &[String]) -> String {
    match items {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// The day in this host's time zone: `2026-12-22`.
pub fn day(at_ms: f64) -> String {
    jiff::Timestamp::from_millisecond(at_ms as i64)
        .unwrap_or(jiff::Timestamp::UNIX_EPOCH)
        .to_zoned(jiff::tz::TimeZone::system())
        .date()
        .to_string()
}

/// A small factory for the tests of this crate's record-only modules.
#[cfg(test)]
pub(crate) mod fixture {
    use super::*;
    use crate::state::TaskRecord;

    /// 22 December 2026, 12:00 UTC.
    pub const T0: f64 = 1_797_940_800_000.0;

    pub fn person() -> Actor {
        Actor::Person
    }

    pub fn lead() -> Actor {
        Actor::Member { name: "Lead".into(), role: Role::Lead }
    }

    fn setup(role: Role, count: u32) -> RoleSetup {
        RoleSetup {
            role,
            count,
            provider: "claude".into(),
            model: Some("sonnet".into()),
            effort: Some("high".into()),
            fallback: Vec::new(),
            when: "When there is work".into(),
            responsibility: "Do the work".into(),
            tools: Vec::new(),
        }
    }

    pub fn state() -> State {
        let limits = Limits {
            spend_usd: Some(60.0),
            cpu_cores: Some(8),
            memory_gb: Some(16.0),
            disk_gb: Some(40.0),
            builders: 3,
            testers: 2,
            review_ms: None,
            quick_tokens: quick_tokens(),
        };
        State {
            revision: 1,
            team: vec![setup(Role::Builder, 2), setup(Role::Tester, 1)],
            usage: no_usage(&limits),
            limits,
            alive_ms: T0,
            ..State::new("p", "Table for Two", "web")
        }
    }

    pub fn task(id: u32, size: TaskSize) -> TaskRecord {
        let mut task = TaskRecord::new(id, &format!("Task {id}"), T0);
        task.card.size = size;
        task
    }

    pub fn decision(id: &str, kind: DecisionKind) -> Decision {
        Decision {
            id: id.into(),
            kind,
            task: None,
            question: "?".into(),
            recommendation: None,
            why: None,
            impact: Vec::new(),
            options: Vec::new(),
            proof: Vec::new(),
            diff: None,
            blocks: Vec::new(),
            by: "Lead".into(),
            asked_ms: T0,
            state: DecisionState::Waiting,
            answer: None,
            answered_ms: None,
            revision: 1,
            repository: None,
            fault: None,
        }
    }

    pub fn message(id: &str, task: Option<u32>, author: &str, text: &str, at_ms: f64) -> Message {
        Message {
            id: id.into(),
            task,
            kind: MessageKind::Text,
            author: author.into(),
            text: text.into(),
            at_ms,
            edited_ms: None,
            earlier: Vec::new(),
            reply_to: None,
            round: None,
            candidate: None,
            deliveries: Vec::new(),
            proof: Vec::new(),
            grant: None,
            decision: None,
            change: None,
            links: Vec::new(),
            pin: None,
            trail: None,
            about: None,
            passed: Vec::new(),
            through: None,
            design: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fixture::*;
    use super::*;

    const HOST: Actor = Actor::Host;

    fn report(task: u32, run: &str, total: Option<f64>) -> SpendReport {
        SpendReport {
            session: "s1".into(),
            run: run.into(),
            member: "Builder-1".into(),
            task: Some(task),
            model: Some("sonnet".into()),
            total_usd: total,
        }
    }

    fn tell(s: &mut State, r: SpendReport) {
        spent(&mut Change::new(s, &HOST, T0), r);
    }

    fn done(s: &mut State, id: u32, usd: Option<f64>) {
        let mut t = task(id, TaskSize::Medium);
        t.card.state = TaskState::Done;
        t.card.cost_usd = usd;
        t.done_ms = Some(T0 + f64::from(id));
        s.tasks.insert(id, t);
    }

    fn set(s: &mut State, actor: &Actor, f: impl FnOnce(&mut Limits)) -> IdeResult<()> {
        let mut limits = s.limits.clone();
        f(&mut limits);
        apply(&mut Change::new(s, actor, T0), FactoryAction::SetLimits { limits })
    }

    #[test]
    fn a_repeated_or_late_report_adds_nothing() {
        let mut s = state();
        s.tasks.insert(1, task(1, TaskSize::Small));
        for total in [1.0, 1.0, 2.5, 1.0, 2.5] {
            tell(&mut s, report(1, "run1", Some(total)));
        }
        assert_eq!(s.usage.spend_usd.used, 2.5);
        // After a restart one provider goes on counting, another starts again.
        tell(&mut s, report(1, "run2", Some(3.0)));
        assert_eq!(s.usage.spend_usd.used, 3.0);
        tell(&mut s, report(1, "run3", Some(0.5)));
        assert_eq!(s.usage.spend_usd.used, 3.5);
        // After a crash it goes on from a total it had saved earlier, not from its last one.
        tell(&mut s, report(1, "run4", Some(3.25)));
        assert_eq!(s.usage.spend_usd.used, 3.75);
        assert_eq!(s.tasks[&1].spent_usd, Some(3.75));
        assert_eq!(s.usage.days.iter().map(|d| d.usd).sum::<f64>(), 3.75);
    }

    #[test]
    fn one_session_on_two_tasks_pays_for_each() {
        let mut s = state();
        tell(&mut s, report(1, "r", Some(2.0)));
        tell(&mut s, report(2, "r", Some(5.0)));
        assert_eq!((cost_of(&s, 1).usd, cost_of(&s, 2).usd), (Some(2.0), Some(3.0)));
        let day = day(T0);
        assert_eq!(spend_by(&s, &day, &day, |l| Some(l.member.clone()))["Builder-1"], 5.0);
    }

    #[test]
    fn an_unknown_cost_is_never_zero() {
        let mut s = state();
        s.tasks.insert(1, task(1, TaskSize::Small));
        tell(&mut s, report(1, "r", None));
        assert_eq!(cost_of(&s, 1), Cost { usd: None, at_least: true });
        assert!(s.usage.spend_usd.estimate);
        assert!(s.usage.suggestion.as_ref().unwrap().contains("#1"));
        settle(&mut Change::new(&mut s, &HOST, T0), 1, true);
        assert_eq!(s.tasks[&1].card.cost_usd, None);

        // Known money beside an unknown part: the total counts, the card stays without a cost.
        tell(&mut s, report(1, "r2", Some(2.0)));
        settle(&mut Change::new(&mut s, &HOST, T0), 1, true);
        assert_eq!((s.usage.spend_usd.used, s.tasks[&1].card.cost_usd), (2.0, None));
        assert!(s.usage.spend_usd.estimate);

        // A later total of the same run covers the turn that said nothing.
        let mut s = state();
        tell(&mut s, report(1, "r", None));
        tell(&mut s, report(1, "r", Some(2.0)));
        assert_eq!(cost_of(&s, 1), Cost { usd: Some(2.0), at_least: false });
    }

    #[test]
    fn the_spend_of_a_time_is_told_by_role_and_model() {
        const DAY: f64 = 24.0 * 3_600_000.0;
        let mut s = state();
        let from = |session: &str, member: &str, model: &str, total: Option<f64>| SpendReport {
            session: session.into(),
            member: member.into(),
            model: Some(model.into()),
            ..report(1, "r", total)
        };
        let at = |s: &mut State, now: f64, r: SpendReport| spent(&mut Change::new(s, &HOST, now), r);
        at(&mut s, T0 - 3.0 * DAY, from("old", "Builder-1", "opus", Some(9.0)));
        at(&mut s, T0, from("b1", "Builder-1", "opus", Some(3.0)));
        at(&mut s, T0, from("b2", "Builder-2", "opus", Some(1.5)));
        at(&mut s, T0, from("b3", "Builder-2", "opus", None));
        at(&mut s, T0, from("t1", "Tester-1", "sonnet", None));
        at(&mut s, T0, from("x1", "Somebody", "sonnet", Some(0.5)));
        let row = |role: Option<Role>, model: &str, usd: Option<f64>, unpriced: u32| RoleSpend {
            role,
            model: Some(model.into()),
            usd,
            unpriced,
        };
        let today = spend_by_role(&s, T0, T0 + 1.0);
        assert_eq!(
            today,
            [
                row(Some(Role::Builder), "opus", Some(4.5), 1),
                row(None, "sonnet", Some(0.5), 0),
                row(Some(Role::Tester), "sonnet", None, 1),
            ]
        );
        assert_eq!(spend_by_role(&s, T0 - 4.0 * DAY, T0 + 1.0)[0].usd, Some(13.5));
        assert!(spend_by_role(&s, T0 + 2.0 * DAY, T0 + 3.0 * DAY).is_empty());

        // A later total of the same run covers the turn that said nothing.
        at(&mut s, T0, from("t1", "Tester-1", "sonnet", Some(2.0)));
        assert_eq!(spend_by_role(&s, T0, T0 + 1.0)[1], row(Some(Role::Tester), "sonnet", Some(2.0), 0));
    }

    #[test]
    fn a_silent_session_of_a_version_before_is_dated_by_its_turns() {
        let mut s = state();
        let mut t = task(1, TaskSize::Small);
        let turn = |ended_ms: f64| TurnUse {
            number: 1,
            started_ms: ended_ms - 1000.0,
            ended_ms: Some(ended_ms),
            state: TaskState::Building,
            again: false,
            tokens: None,
            cost_usd: None,
            model_ms: 0.0,
            tool_ms: 0.0,
            wait_ms: 0.0,
            tools: Vec::new(),
            calls: Vec::new(),
            left_out: 0,
        };
        t.uses.push(SessionUse {
            session: "s1".into(),
            member: "Builder-1".into(),
            role: Role::Builder,
            provider: "claude".into(),
            model: Some("opus".into()),
            turns: vec![turn(T0), turn(T0 + 2000.0)],
            context: None,
            loaded: Vec::new(),
        });
        s.tasks.insert(1, t);
        let old: SessionSpend = serde_json::from_str(r#"{"run":"r","totalUsd":null,"unknown":[1]}"#).unwrap();
        s.ledger.sessions.insert("s1".into(), old);
        let rows = spend_by_role(&s, T0, T0 + 1.0);
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].role, rows[0].usd, rows[0].unpriced), (Some(Role::Builder), None, 1));
        // Nothing is written into the record for one that has nothing to say.
        assert!(!serde_json::to_string(&s.ledger.sessions["s1"]).unwrap().contains("silent"));
    }

    #[test]
    fn the_processor_is_called_by_one_name() {
        let mut s = state();
        s.limits.cpu_cores = Some(4);
        measured(&mut Change::new(&mut s, &HOST, T0), Sample { cpu_cores: Some(4.0), ..sample(1.0, 1.0) });
        assert!(s.usage.record.iter().any(|r| r.text.starts_with("Processor reached its limit: 4 cores of 4 cores")));
        let more = Limits { cpu_cores: Some(8), ..s.limits.clone() };
        assert_eq!(difference(&s.limits, &more), "processor from 4 cores to 8 cores");
        let refused = set(&mut s, &person(), |l| l.cpu_cores = Some(0)).unwrap_err();
        assert_eq!(refused.message, "Processor needs at least one core");
    }

    #[test]
    fn what_running_tasks_may_need_is_kept_for_them() {
        let mut s = state();
        done(&mut s, 1, Some(4.0));
        done(&mut s, 2, Some(6.0));
        done(&mut s, 3, None);
        for id in [10, 11] {
            s.tasks.insert(id, task(id, TaskSize::Medium));
        }
        assert_eq!(expected(&s, 10), Some(Expected { usd: 5.0, from: vec![1, 2] }));
        s.limits.spend_usd = Some(9.0);
        reserve(&mut Change::new(&mut s, &HOST, T0), 10).unwrap();
        reserve(&mut Change::new(&mut s, &HOST, T0), 10).unwrap();
        assert_eq!((s.usage.spend_usd.used, s.usage.spend_usd.reserved), (0.0, 5.0));
        // $4 left is not enough for another $5.
        assert!(matches!(fits(&s, 11), Some((HoldReason::Spend, _))));
        assert!(reserve(&mut Change::new(&mut s, &HOST, T0), 11).is_err());
        // Spending uses the reservation up instead of adding to it.
        tell(&mut s, report(10, "r", Some(3.0)));
        assert_eq!((s.usage.spend_usd.used, s.usage.spend_usd.reserved), (3.0, 5.0));
        settle(&mut Change::new(&mut s, &HOST, T0), 10, true);
        assert_eq!((s.usage.spend_usd.reserved, s.tasks[&10].card.cost_usd), (3.0, Some(3.0)));
        assert_eq!(fits(&s, 11), None);
    }

    #[test]
    fn a_first_task_starts_without_an_estimate_and_says_so() {
        let mut s = state();
        s.tasks.insert(1, task(1, TaskSize::Small));
        reserve(&mut Change::new(&mut s, &HOST, T0), 1).unwrap();
        assert_eq!(s.ledger.reservations[&1].usd, None);
        assert_eq!(s.usage.by_task[0].usd, None);
        assert!(s.usage.record[0].text.contains("can't be estimated"));
    }

    #[test]
    fn eighty_percent_warns_and_the_limit_stops() {
        assert_eq!(level(47.9, Some(60.0)), Level::Fine);
        assert_eq!(level(48.0, Some(60.0)), Level::Warning);
        assert_eq!(level(60.0, Some(60.0)), Level::Full);
        assert_eq!(level(1e9, None), Level::Fine);

        let mut s = state();
        tell(&mut s, report(1, "r", Some(48.0)));
        assert_eq!(hold(&s), None);
        assert_eq!(s.usage.record[0].kind, UsageKind::Peak);
        tell(&mut s, report(1, "r", Some(60.0)));
        assert!(matches!(stop(&s), Some((HoldReason::Spend, _))));
        assert!(hold(&s).is_some());
        tell(&mut s, report(1, "r", Some(61.0)));
        assert_eq!(s.usage.record.iter().filter(|r| r.kind == UsageKind::LimitReached).count(), 1);
        let asked: Vec<Decision> = s.decisions.clone();
        assert_eq!(asked.len(), 1);

        // Only the person's yes raises it, to what was asked.
        let l = lead();
        assert!(answered(&mut Change::new(&mut s, &l, T0), &asked[0], "raise").is_err());
        let p = person();
        assert!(answered(&mut Change::new(&mut s, &p, T0), &asked[0], "raise").unwrap());
        assert_eq!((s.limits.spend_usd, hold(&s)), (Some(90.0), None));
    }

    #[test]
    fn the_lead_moves_inside_the_owners_limits() {
        let mut s = state();
        set(&mut s, &lead(), |l| l.spend_usd = Some(40.0)).unwrap();
        let id = s.changes[0].id.clone();
        let c = &s.changes[0];
        assert_eq!((c.before.as_deref(), c.after.as_deref()), (Some("spend $60"), Some("spend $40")));
        set(&mut s, &lead(), |l| l.spend_usd = Some(60.0)).unwrap();
        for raise in [
            |l: &mut Limits| l.spend_usd = Some(60.01),
            |l: &mut Limits| l.spend_usd = None,
            |l: &mut Limits| l.builders = 4,
            |l: &mut Limits| l.disk_gb = Some(41.0),
        ] {
            assert!(set(&mut s, &lead(), raise).is_err());
        }
        assert!(
            set(&mut s, &Actor::Member { name: "Builder-1".into(), role: Role::Builder }, |l| l.builders = 1).is_err()
        );
        assert_eq!(s.limits, state().limits);

        // An undo never goes past what the person set in the meantime.
        set(&mut s, &lead(), |l| l.spend_usd = Some(40.0)).unwrap();
        let last = s.changes.last().unwrap().id.clone();
        set(&mut s, &person(), |l| l.disk_gb = Some(30.0)).unwrap();
        let p = person();
        assert!(undo(&mut Change::new(&mut s, &p, T0), &last).unwrap());
        assert_eq!((s.limits.spend_usd, s.limits.disk_gb), (Some(40.0), Some(30.0)));
        assert!(undo(&mut Change::new(&mut s, &p, T0), &id).unwrap());
        assert!(!undo(&mut Change::new(&mut s, &p, T0), &id).unwrap());
    }

    #[test]
    fn senseless_limits_are_refused() {
        let mut s = state();
        for bad in [
            |l: &mut Limits| l.spend_usd = Some(0.0),
            |l: &mut Limits| l.spend_usd = Some(f64::NAN),
            |l: &mut Limits| l.cpu_cores = Some(0),
            |l: &mut Limits| l.testers = 0,
        ] {
            assert!(set(&mut s, &person(), bad).is_err());
        }
    }

    fn sample(memory_gb: f64, disk_gb: f64) -> Sample {
        Sample {
            cpu_cores: Some(2.0),
            memory_bytes: Some(memory_gb * MEMORY_GB),
            disk_bytes: Some(Some(disk_gb * DISK_GB)),
            workers: vec![("Builder-1".into(), 4.0 * MEMORY_GB)],
            worktrees: vec![(1, 3.0 * DISK_GB)],
            parts: Vec::new(),
            machine: None,
        }
    }

    #[test]
    fn no_limit_goes_above_what_the_machine_has() {
        let mut s = state();
        s.limits.disk_gb = Some(900.0);
        let machine = HostSize { cores: Some(10), memory_gb: Some(18.0), disk_gb: Some(494.4) };
        measured(&mut Change::new(&mut s, &HOST, T0), Sample { machine: Some(machine), ..sample(11.0, 10.0) });
        let before = s.limits.clone();
        for (change, what) in [
            ((|l| l.cpu_cores = Some(11)) as fn(&mut Limits), "10 processor cores"),
            (|l| l.memory_gb = Some(18.5), "18 GB of memory"),
            (|l| l.disk_gb = Some(500.0), "494.4 GB of disk"),
        ] {
            let e = set(&mut s, &Actor::Person, change).unwrap_err();
            assert!(e.message.contains(what), "{}", e.message);
            assert_eq!(s.limits, before);
        }
        // All of it, no limit, and one set before the machine was known are no mistakes.
        set(&mut s, &Actor::Person, |l| (l.cpu_cores, l.memory_gb) = (Some(10), None)).unwrap();
        assert_eq!((s.limits.cpu_cores, s.limits.memory_gb, s.limits.disk_gb), (Some(10), None, Some(900.0)));

        // The factory doesn't offer more than that either.
        s.limits.memory_gb = Some(16.0);
        ask_to_raise(&mut Change::new(&mut s, &HOST, T0), Resource::Memory);
        assert_eq!(s.decisions.last().unwrap().options[0].label, "Raise to 18 GB");
        s.decisions.clear();
        s.limits.memory_gb = Some(18.0);
        ask_to_raise(&mut Change::new(&mut s, &HOST, T0), Resource::Memory);
        assert!(s.decisions.is_empty());
    }

    #[test]
    fn another_worker_waits_for_memory_it_would_need() {
        let mut s = state();
        measured(&mut Change::new(&mut s, &HOST, T0), sample(11.0, 10.0));
        assert_eq!(hold(&s), None);
        measured(&mut Change::new(&mut s, &HOST, T0), sample(12.5, 10.0));
        assert!(matches!(held(&s), Some((HoldReason::Memory, _))));
    }

    #[test]
    fn the_ide_and_the_persons_own_checkout_are_counted_beside_the_workers() {
        let part = |place, name: &str, member: Option<&str>, memory_gb| UsagePart {
            place,
            name: name.into(),
            task: None,
            member: member.map(Into::into),
            role: member.map(|_| Role::Builder),
            cpu_cores: 0.5,
            memory_gb,
            disk_gb: None,
            // Whose it is within a part changes no total and nothing that is reserved.
            agents_cpu: member.map(|_| 0.1),
            agents_memory_gb: member.map(|_| 0.8),
        };
        let mut s = state();
        let builder = serde_json::json!({
            "name": "Builder-1", "label": "Builder 1", "short": "B1", "role": "builder", "state": "working",
            "session": "s1", "queued": 0, "responsibility": "", "tools": [], "addedByLead": false,
        });
        s.members = vec![serde_json::from_value(builder).unwrap()];
        let mut look = sample(6.0, 10.0);
        look.parts = vec![
            part(UsagePlace::Ide, "OpenIDEA", None, 2.0),
            part(UsagePlace::Main, "shop", None, 1.0),
            part(UsagePlace::Worktree, "task-1", Some("Builder-1"), 3.0),
        ];
        assert!(worth_recording(&s, &look));
        measured(&mut Change::new(&mut s, &HOST, T0), look.clone());
        // Builder-1 has used 4 GB before, so that much stays reserved for it.
        assert_eq!((s.usage.memory_gb.used, s.usage.memory_gb.reserved), (6.0, 7.0));
        assert_eq!((s.usage.parts.len(), s.usage.read_ms), (3, Some(T0)));
        assert!(!worth_recording(&s, &look));
        look.parts.pop();
        assert!(worth_recording(&s, &look), "a worktree that went is news");
    }

    #[test]
    fn a_run_uses_what_was_reserved_for_its_session() {
        let mut s = state();
        measured(&mut Change::new(&mut s, &HOST, T0), sample(13.0, 10.0));
        assert!(matches!(room(&s, true, Coming::default()), Some((HoldReason::Memory, _))));
        assert_eq!(room(&s, false, Coming::default()), None);
        measured(&mut Change::new(&mut s, &HOST, T0), sample(16.0, 10.0));
        assert!(matches!(room(&s, false, Coming::default()), Some((HoldReason::Memory, _))));
        measured(&mut Change::new(&mut s, &HOST, T0), sample(1.0, 10.0));
        let coming = |starts| Coming { starts, workers: 0 };
        assert_eq!(room(&s, false, coming(5)), None);
        assert!(matches!(room(&s, false, coming(6)), Some((HoldReason::Capacity, _))), "2 of 8 cores are in use");
    }

    fn waiting(kind: StartKind, task: u32) -> WaitingStart {
        WaitingStart {
            kind,
            task: Some(task),
            member: None,
            what: None,
            reason: HoldReason::Memory,
            text: "Memory is full.".into(),
            since_ms: T0,
            id: Some(task.to_string()),
            yours: false,
            config: None,
            place: None,
            state: WaitingStartState::Held,
        }
    }

    #[test]
    fn the_persons_start_is_named_and_holds_no_card() {
        let mut s = state();
        let place = Some("#9".into());
        let yours =
            WaitingStart { yours: true, config: Some("Orders API".into()), place, ..waiting(StartKind::Server, 9) };
        in_line(&mut Change::new(&mut s, &HOST, T0), vec![yours.clone()]);
        assert_eq!(waits_in_line(&s, 9), None);
        assert!(!is_stuck(&s), "the person can start it now");
        let said = s.usage.record.iter().find(|r| r.kind == UsageKind::Wait).unwrap();
        assert_eq!(said.text, "Your start of Orders API waits in line. Memory is full.");
        in_line(&mut Change::new(&mut s, &HOST, T0), vec![yours, waiting(StartKind::Check, 9)]);
        assert_eq!(waits_in_line(&s, 9).unwrap().1, "A check run waits in line. Memory is full.");
        assert!(is_stuck(&s));
    }

    #[test]
    fn a_session_that_waits_for_a_place_says_only_that() {
        let mut s = state();
        let (reason, text) = crate::line::all_at_work(Role::Builder, 3, 3);
        let start = WaitingStart { reason, text: text.clone(), ..waiting(StartKind::Session, 9) };
        in_line(&mut Change::new(&mut s, &HOST, T0), vec![start]);
        assert_eq!(waits_in_line(&s, 9), Some((reason, text)));
    }

    #[test]
    fn what_other_factories_use_is_gone_here_too_and_their_builders_are_not_counted_here() {
        let coming = Coming::default();
        let mut s = state();
        measured(&mut Change::new(&mut s, &HOST, T0), sample(1.0, 1.0));
        (s.limits.memory_gb, s.limits.cpu_cores) = (Some(16.0), Some(8));
        s.elsewhere = Elsewhere { builders: 9, testers: 9, ..Default::default() };
        assert_eq!(room(&s, false, coming), None);
        s.elsewhere.cpu_cores = 7.5;
        let said = room(&s, false, coming).unwrap();
        assert_eq!(said, (HoldReason::Capacity, "All 8 cores are in use, here and in other projects.".into()));
        s.elsewhere = Elsewhere { memory_gb: 15.5, ..Default::default() };
        assert_eq!(room(&s, false, coming).unwrap().0, HoldReason::Memory);
        s.elsewhere = Elsewhere::default();
        assert_eq!(room(&s, false, coming), None);
    }

    #[test]
    fn the_queue_shows_runs_first_and_then_as_many_tasks_as_have_a_place() {
        let mut s = state();
        measured(&mut Change::new(&mut s, &HOST, T0), sample(16.0, 10.0));
        let (reason, text) = held(&s).unwrap();
        for id in 1..=4 {
            let mut t = task(id, TaskSize::Small);
            t.card.hold = Some(TaskHold { reason, text: text.clone(), since_ms: T0 });
            s.tasks.insert(id, t);
        }
        // This one waits for another task, not for a limit.
        s.tasks.get_mut(&2).unwrap().card.hold =
            Some(TaskHold { reason: HoldReason::Dependency, text: "After #1.".into(), since_ms: T0 });
        line_up(&mut s, &[1, 2, 3, 4], 2);
        in_line(&mut Change::new(&mut s, &HOST, T0), vec![waiting(StartKind::Check, 9)]);
        in_line(&mut Change::new(&mut s, &HOST, T0), vec![waiting(StartKind::Check, 9)]);
        let order: Vec<_> = s.usage.queue.iter().map(|q| (q.kind, q.task.unwrap())).collect();
        assert_eq!(order, [(StartKind::Check, 9), (StartKind::Task, 1), (StartKind::Task, 3)]);
        assert_eq!(waits_in_line(&s, 9).unwrap().1, "A check run waits in line. Memory is full.");
        assert_eq!(waits_in_line(&s, 1), None);
        assert_eq!(s.usage.record.iter().filter(|r| r.kind == UsageKind::Wait).count(), 1);
        in_line(&mut Change::new(&mut s, &HOST, T0), vec![]);
        line_up(&mut s, &[], 2);
        assert!(s.usage.queue.is_empty());
    }

    #[test]
    fn who_waits_for_memory_nobody_gives_back_asks_once() {
        let mut s = state();
        let mut c = Change::new(&mut s, &HOST, T0);
        stuck(&mut c);
        in_line(&mut c, vec![waiting(StartKind::Check, 9)]);
        stuck(&mut c);
        stuck(&mut c);
        assert_eq!(s.decisions.len(), 1);
        // "Not Now" is an answer for this start.
        s.decisions[0].state = DecisionState::Answered;
        assert!(!is_stuck(&s));
    }

    #[test]
    fn a_plan_window_stays_until_it_ends() {
        let window = |name: &str, used_percent, resets_ms| PlanWindow {
            provider: "claude".into(),
            window: name.into(),
            used_percent,
            resets_ms,
        };
        let mut s = state();
        let two = vec![window("seven_day", 61.0, None), window("five_hour", 38.0, Some(T0 + 1000.0))];
        plans(&mut Change::new(&mut s, &HOST, T0), two);
        plans(&mut Change::new(&mut s, &HOST, T0), vec![window("seven_day", 62.0, None)]);
        assert_eq!(s.usage.plans.iter().map(|p| p.used_percent).collect::<Vec<_>>(), [38.0, 62.0]);
        assert_eq!(plans_after(&s, T0 + 1000.0, vec![]).len(), 1);
    }

    #[test]
    fn limits_and_usage_of_the_previous_version_still_open() {
        let mut s = state();
        measured(&mut Change::new(&mut s, &HOST, T0), sample(4.0, 10.0));
        let mut json = serde_json::to_value(&s).unwrap();
        let usage = json["usage"].as_object_mut().unwrap();
        for new in ["queue", "parts", "plans", "readMs"] {
            assert!(usage.remove(new).is_some(), "{new}");
        }
        usage["memoryGb"]["enforced"] = false.into();
        let mut old: State = serde_json::from_value(json).unwrap();
        assert_eq!((&old.limits, old.usage.memory_gb.used), (&s.limits, 4.0));
        assert!(old.usage.queue.is_empty() && old.usage.parts.is_empty() && !old.usage.memory_gb.enforced);
        refresh(&mut old, T0);
        assert!(old.usage.memory_gb.enforced);
    }

    #[test]
    fn a_waiting_start_says_what_kind_of_wait_it_is() {
        for (state, wire) in [
            (WaitingStartState::Held, "held"),
            (WaitingStartState::Looking, "looking"),
            (WaitingStartState::Unmeasured, "unmeasured"),
        ] {
            let start = WaitingStart { state, ..waiting(StartKind::Check, 1) };
            let json = serde_json::to_value(&start).unwrap();
            assert_eq!(json["state"], wire);
            assert_eq!(serde_json::from_value::<WaitingStart>(json).unwrap(), start);
        }
        // Written before this was kept.
        let mut old = serde_json::to_value(waiting(StartKind::Check, 1)).unwrap();
        assert!(old.as_object_mut().unwrap().remove("state").is_some());
        assert_eq!(serde_json::from_value::<WaitingStart>(old).unwrap().state, WaitingStartState::Held);
    }

    #[test]
    fn a_planned_task_says_when_the_use_could_not_be_measured() {
        let mut s = state();
        s.tasks.insert(1, task(1, TaskSize::Small));
        let line = |s: &mut State| {
            let (reason, text) = held(s).unwrap();
            s.tasks.get_mut(&1).unwrap().card.hold = Some(TaskHold { reason, text, since_ms: T0 });
            line_up(s, &[1], 1);
            s.usage.queue[0].state
        };
        s.ledger.unmeasured = vec![Resource::Memory];
        assert_eq!(line(&mut s), WaitingStartState::Unmeasured);
        // A limit that is known to be reached comes first.
        s.usage.disk_gb.used = 40.0;
        assert_eq!(line(&mut s), WaitingStartState::Held);
    }

    #[test]
    fn what_can_not_be_measured_holds_only_where_a_limit_is_set() {
        let mut s = state();
        let blind = Sample { cpu_cores: Some(1.0), disk_bytes: Some(None), memory_bytes: None, ..Sample::default() };
        measured(&mut Change::new(&mut s, &HOST, T0), blind);
        assert!(held(&s).is_some());
        assert!(s.usage.memory_gb.estimate);
        s.limits.memory_gb = None;
        s.limits.disk_gb = None;
        assert_eq!(held(&s), None);
    }

    #[test]
    fn only_the_person_chooses_to_remove_old_saved_files() {
        let mut s = state();
        let clean_up = |old_saved| FactoryAction::CleanUp { old_saved };
        let mut c = Change::new(&mut s, &HOST, T0);
        assert!(apply(&mut c, clean_up(true)).is_err());
        assert!(c.effects.is_empty());
        apply(&mut c, clean_up(false)).unwrap();
        assert_eq!(c.effects, [(None, by_itself())]);
        let person = person();
        let mut c = Change::new(&mut s, &person, T0);
        apply(&mut c, clean_up(true)).unwrap();
        assert_eq!(c.effects, [(None, EffectKind::CleanUp { task: None, old_saved: true, by_person: true })]);
        // Data and callers from before the choice existed mean "no".
        let before: FactoryAction = serde_json::from_value(serde_json::json!({ "type": "cleanUp" })).unwrap();
        assert_eq!(before, clean_up(false));
    }

    #[test]
    fn a_filling_disk_cleans_once_and_asks_only_when_that_did_not_help() {
        let mut s = state();
        let mut c = Change::new(&mut s, &HOST, T0);
        measured(&mut c, sample(1.0, 33.0));
        assert_eq!(c.effects, [(None, by_itself())]);
        c.effects.clear();
        measured(&mut c, sample(1.0, 34.0));
        assert!(c.effects.is_empty());
        measured(&mut c, sample(1.0, 41.0));
        assert_eq!(c.effects.len(), 1);
        let receipt = CleanupReceipt {
            at_ms: T0,
            freed_bytes: 0.5 * DISK_GB,
            reclaimed: Vec::new(),
            kept: Vec::new(),
            left_alone: Vec::new(),
            old_saved_bytes: None,
        };
        cleaned(&mut c, None, receipt.clone());
        cleaned(&mut c, None, receipt);
        assert_eq!(s.usage.disk_gb.used, 40.5);
        assert_eq!(s.decisions.len(), 1);
        // Raising the limit answers it.
        set(&mut s, &person(), |l| l.disk_gb = Some(80.0)).unwrap();
        assert_eq!(s.decisions[0].state, DecisionState::Withdrawn);
    }

    #[test]
    fn the_review_date_stops_work() {
        let mut s = state();
        s.limits.review_ms = Some(T0);
        assert!(matches!(stop(&s), Some((HoldReason::Decision, _))));
        s.limits.review_ms = Some(T0 + 1.0);
        assert_eq!(stop(&s), None);
    }

    #[test]
    fn an_older_record_without_a_ledger_still_opens() {
        let mut json = serde_json::to_value(state()).unwrap();
        json.as_object_mut().unwrap().remove("ledger");
        let s: State = serde_json::from_value(json).unwrap();
        assert_eq!(s.ledger, Ledger::default());
        let mut s = state();
        s.ledger.reservations.insert(4, Reservation { usd: None, disk_gb: None, at_ms: T0 });
        let back: State = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert_eq!(back, s);
    }
}
