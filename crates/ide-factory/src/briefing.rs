//! The Lead's rolling update and the recap, built from the record.
//!
//! Every line says something the record holds; what is not known is left out.

use crate::engine::starts_held;
use crate::engine::view::{digits, in_state, line, number_word, sent_back, stuck};
use crate::limits::{self, Level, level, money, number};
use crate::model::*;
use crate::standup::{finished, planned};
use crate::state::{State, TaskRecord};

const HOUR: f64 = 3_600_000.0;
/// Away for this long, the person gets a recap.
pub(crate) const AWAY_MS: f64 = 4.0 * HOUR;
/// The rolling update looks back at least this far.
const SINCE_MS: f64 = HOUR;
/// An update without a moved card is kept when the last one is older.
const KEEP_MS: f64 = HOUR / 2.0;
/// Updates kept besides the current one.
const EARLIER: usize = 12;
const LINES: usize = 6;
const EVENTS: usize = 40;

fn about(task: &TaskRecord, text: impl Into<String>, at_ms: Option<f64>) -> BriefLine {
    BriefLine { text: text.into(), task: Some(task.card.id), message: None, at_ms }
}

fn plain(text: impl Into<String>) -> BriefLine {
    BriefLine { text: text.into(), task: None, message: None, at_ms: None }
}

fn name(task: &TaskRecord) -> String {
    format!("#{} {}", task.card.id, task.card.title)
}

/// A sentence that ends once.
pub(crate) fn sentence(text: &str) -> String {
    let text = text.trim();
    if text.is_empty() || text.ends_with(['.', '?', '!', '…']) { text.into() } else { format!("{text}.") }
}

pub(crate) fn briefing(state: &State, now: f64) -> Briefing {
    let since = state.seen_ms.min(now - SINCE_MS).max(0.0);
    let mut past = events(state, since, now);
    past.truncate(LINES);
    Briefing {
        at_ms: now,
        since_ms: since,
        now: happening(state),
        since: past,
        next: coming(state),
        watch: watch(state, now),
        needs_you: needs_you(state),
    }
}

/// Keeps the update when it says something new: at once when a card has moved to another column,
/// else when the last one kept is old enough.
pub(crate) fn keep(state: &mut State, now: f64) {
    let is = briefing(state, now);
    let columns = || {
        state.tasks.values().filter(|t| !t.is_aside() && !t.is_mirror()).map(|t| (t.card.id, t.card.state)).collect()
    };
    if let Some(was) = state.book.briefings.last() {
        let old = now - was.at_ms > KEEP_MS;
        if !(old || state.book.briefed != columns()) || !news(was, &is) {
            return;
        }
    }
    state.book.briefed = columns();
    state.book.briefings.push(is);
    // The current one and those before it.
    let extra = state.book.briefings.len().saturating_sub(EARLIER + 1);
    state.book.briefings.drain(..extra);
}

/// Whether `is` says something `was` didn't. What only got too old to be told is no news.
fn news(was: &Briefing, is: &Briefing) -> bool {
    let said = |lines: &[BriefLine]| lines.iter().map(|l| (l.text.clone(), l.task)).collect::<Vec<_>>();
    let before = said(&was.since);
    said(&was.now) != said(&is.now)
        || said(&was.next) != said(&is.next)
        || said(&was.watch) != said(&is.watch)
        || said(&was.needs_you) != said(&is.needs_you)
        || said(&is.since).iter().any(|l| !before.contains(l))
}

/// The updates before the current one, newest first.
pub(crate) fn earlier(state: &State) -> Vec<Briefing> {
    state.book.briefings.iter().rev().skip(1).cloned().collect()
}

fn happening(state: &State) -> Vec<BriefLine> {
    let (building, testing) = (in_state(state, TaskState::Building), in_state(state, TaskState::Testing));
    let mut out = Vec::new();
    if state.paused {
        let why = state.paused_reason.as_deref().map(|r| format!(" {}", sentence(r))).unwrap_or_default();
        out.push(plain(format!("The factory is paused.{why}")));
    }
    out.push(plain(match (building, testing) {
        (0, 0) => "Nothing is being built.".to_owned(),
        (b, 0) => format!("{b} building."),
        (0, t) => format!("{t} in testing."),
        (b, t) => format!("{b} building, {t} in testing."),
    }));
    let mut active: Vec<&TaskRecord> = state
        .tasks
        .values()
        .filter(|t| matches!(t.card.state, TaskState::Building | TaskState::Testing) && !t.is_aside() && !t.is_mirror())
        .filter(|t| t.parts.is_empty())
        .collect();
    active.sort_by(|a, b| b.card.since_ms.total_cmp(&a.card.since_ms));
    for task in active.into_iter().take(LINES) {
        let line = line(state, task);
        let text =
            if line.is_empty() { format!("{}.", name(task)) } else { format!("{}: {}", name(task), sentence(&line)) };
        out.push(about(task, text, Some(task.card.since_ms)));
    }
    out
}

fn coming(state: &State) -> Vec<BriefLine> {
    planned(state)
        .into_iter()
        .take(3)
        .map(|t| {
            let text = match &t.card.hold {
                None => format!("{} starts as soon as there is room.", name(t)),
                Some(hold) => format!("{}: {}", name(t), sentence(&hold.text)),
            };
            about(t, text, None)
        })
        .collect()
}

fn watch(state: &State, now: f64) -> Vec<BriefLine> {
    let mut out = Vec::new();
    for task in stuck(state).iter().filter_map(|id| state.tasks.get(id)) {
        if let Some(hold) = &task.card.hold {
            out.push(about(task, format!("{}: {}", name(task), sentence(&hold.text)), Some(hold.since_ms)));
        }
    }
    for task in state
        .tasks
        .values()
        .filter(|t| t.card.state != TaskState::Done && t.card.returns >= 2 && !t.is_aside() && !t.is_mirror())
    {
        let times = number_word(task.card.returns as usize, false);
        out.push(about(task, format!("{} was sent back {times} times.", name(task)), None));
    }
    for m in state.members.iter().filter(|m| m.state == MemberState::NotAnswering) {
        out.push(BriefLine { at_ms: m.since_ms, ..plain(format!("{} is not answering.", m.label)) });
    }
    let usage = &state.usage;
    let limits = &state.limits;
    if let Some(limit) = limits.spend_usd.filter(|l| level(usage.spend_usd.used, Some(*l)) >= Level::Warning) {
        let least = if usage.spend_usd.estimate { "at least " } else { "" };
        out.push(plain(format!("{least}{} of {} is spent.", money(usage.spend_usd.used), money(limit))));
    }
    for (what, meter, limit) in
        [("Memory", &usage.memory_gb, limits.memory_gb), ("Disk", &usage.disk_gb, limits.disk_gb)]
    {
        if let Some(limit) = limit.filter(|l| level(meter.used, Some(*l)) >= Level::Warning) {
            out.push(plain(format!("{what}: {} of {} GB is in use.", number(meter.used), number(limit))));
        }
    }
    if let Some(review) = limits.review_ms.filter(|r| *r - now < 48.0 * HOUR) {
        out.push(plain(if review <= now {
            format!("The review date, {}, has come.", limits::day(review))
        } else {
            format!("Work stops for your review on {}.", limits::day(review))
        }));
    }
    let edits = state.edits.iter().filter(|e| e.task.is_none()).count();
    if edits > 0 {
        out.push(plain(format!("{} by hand belong to no task yet.", digits(edits, "edit", "edits"))));
    }
    out
}

fn needs_you(state: &State) -> Vec<BriefLine> {
    let mut waiting: Vec<&Decision> = state.waiting().collect();
    waiting.sort_by(|a, b| a.asked_ms.total_cmp(&b.asked_ms));
    let line = |d: &Decision| BriefLine {
        text: d.task.map_or_else(|| d.question.clone(), |t| format!("#{t}: {}", d.question)),
        task: d.task,
        message: state.messages.iter().find(|m| m.decision.as_ref() == Some(&d.id)).map(|m| m.id.clone()),
        at_ms: Some(d.asked_ms),
    };
    if !crate::policy::starts_wait(state) || starts_held(state).is_none() {
        return waiting.into_iter().map(line).collect();
    }
    // An answer to a brief starts nothing but its own ticket: those come after what is said of the others.
    let (briefs, others): (Vec<&Decision>, _) = waiting.into_iter().partition(|d| d.kind == DecisionKind::Brief);
    let mut out: Vec<BriefLine> = others.into_iter().map(line).collect();
    out.push(plain("Nothing new starts until you answer one."));
    out.extend(briefs.into_iter().map(line));
    out
}

/// What happened after `from`, newest first.
fn events(state: &State, from: f64, to: f64) -> Vec<BriefLine> {
    let within = |at: f64| at > from && at <= to;
    let mut out: Vec<BriefLine> = Vec::new();
    for v in state.versions.iter().filter(|v| within(v.at_ms)) {
        let text = match v.restores {
            Some(earlier) => format!("Went back to Version {earlier}. It is Version {} now.", v.number),
            None => match v.task {
                Some(task) => format!("#{task} {} landed as Version {}.", v.title, v.number),
                None => format!("{} landed as Version {}.", v.title, v.number),
            },
        };
        out.push(BriefLine { task: v.task, at_ms: Some(v.at_ms), ..plain(text) });
    }
    for (task, message) in sent_back(state, from, to) {
        let letter = message.candidate.as_deref().unwrap_or_default();
        let why =
            task.candidates.iter().find(|k| k.letter == letter).and_then(|k| k.note.as_deref()).unwrap_or_default();
        out.push(BriefLine {
            message: Some(message.id.clone()),
            ..about(task, format!("{} was sent back: {}", name(task), sentence(why)), Some(message.at_ms))
        });
    }
    for d in state.decisions.iter().filter(|d| d.state == DecisionState::Waiting && within(d.asked_ms)) {
        out.push(BriefLine { task: d.task, at_ms: Some(d.asked_ms), ..plain(format!("Asks you: {}", d.question)) });
    }
    // What was linked to a ticket the team does not work on is no news about the team.
    let ours = |ch: &&LeadChange| !ch.task.and_then(|t| state.tasks.get(&t)).is_some_and(TaskRecord::is_mirror);
    for ch in state.changes.iter().filter(|ch| within(ch.at_ms) && !ch.undone).filter(ours) {
        out.push(BriefLine {
            task: ch.task,
            at_ms: Some(ch.at_ms),
            ..plain(format!("The Lead decided: {}", sentence(&ch.what)))
        });
    }
    for r in state.usage.record.iter().filter(|r| within(r.at_ms)) {
        if matches!(r.kind, UsageKind::LimitReached | UsageKind::Cleanup) {
            out.push(BriefLine { task: r.task, at_ms: Some(r.at_ms), ..plain(sentence(&r.text)) });
        }
    }
    if let Some(r) = state.resumed.as_ref().filter(|r| within(r.up_ms) && !r.tasks.is_empty()) {
        out.push(BriefLine {
            at_ms: Some(r.up_ms),
            ..plain(format!("{}. {} went on.", r.reason, digits(r.tasks.len(), "task", "tasks")))
        });
    }
    out.sort_by(|a, b| b.at_ms.unwrap_or_default().total_cmp(&a.at_ms.unwrap_or_default()));
    out
}

/// What happened while the person was away; `None` when they were not, or nothing did.
pub(crate) fn recap(state: &State, now: f64) -> Option<Recap> {
    let from = state.seen_ms;
    if from <= 0.0 || now - from < AWAY_MS {
        return None;
    }
    let mut events = events(state, from, now);
    if events.is_empty() {
        return None;
    }
    events.truncate(EVENTS);
    let mut back: Vec<u32> = sent_back(state, from, now).map(|(t, _)| t.card.id).collect();
    back.sort_unstable();
    back.dedup();
    let meter = &state.usage.spend_usd;
    let freed: f64 = state
        .usage
        .record
        .iter()
        .filter(|r| r.kind == UsageKind::Cleanup && r.at_ms > from)
        .filter_map(|r| r.bytes)
        .sum();
    Some(Recap {
        from_ms: from,
        to_ms: now,
        done: finished(state, from).into_iter().map(|t| t.card.id).collect(),
        sent_back: back,
        // Left out when a part was never reported.
        spent_usd: state.book.seen_spend_usd.filter(|_| !meter.estimate).map(|before| (meter.used - before).max(0.0)),
        freed_bytes: freed,
        events,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::project;

    #[test]
    fn an_empty_factory_claims_nothing() {
        let state = project(1, 1);
        let b = briefing(&state, 1e12);
        assert_eq!(b.now.len(), 1);
        assert_eq!(b.now[0].text, "Nothing is being built.");
        assert!(b.since.is_empty() && b.next.is_empty() && b.watch.is_empty() && b.needs_you.is_empty());
        assert!(recap(&state, 1e12).is_none());
    }

    #[test]
    fn a_recap_needs_time_away_and_something_that_happened() {
        let mut state = project(1, 1);
        let now = 1e12;
        state.seen_ms = now - 5.0 * HOUR;
        assert!(recap(&state, now).is_none());
        let mut task = TaskRecord::new(7, "Sign in", now - 9.0 * HOUR);
        task.card.state = TaskState::Done;
        task.done_ms = Some(now - HOUR);
        state.tasks.insert(7, task);
        state.versions.push(Version {
            number: 1,
            task: Some(7),
            title: "Sign in".into(),
            commit: "c".into(),
            at_ms: now - HOUR,
            current: true,
            playable: false,
            restores: None,
            needed_by: vec![],
            repository: None,
        });
        let r = recap(&state, now).unwrap();
        assert_eq!(r.done, [7]);
        assert_eq!(r.events[0].text, "#7 Sign in landed as Version 1.");
        // Nobody noted what had been spent before, so it is not made up.
        assert_eq!(r.spent_usd, None);
        state.seen_ms = now - HOUR;
        assert!(recap(&state, now).is_none());
    }
}
