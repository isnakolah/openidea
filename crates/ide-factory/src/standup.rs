//! The standup: what was finished, what moves, what is held up and what comes next.
//!
//! Which task stands where is worked out from the record every time. The Lead writes sentences for
//! it ([`FactoryAction::StandupWrite`]); one that no longer fits where its task is gives way to a
//! plain sentence from the record, so the standup is always there and always true.

use crate::briefing::sentence;
use crate::engine::ASKED;
use crate::engine::view::{back_for, count, digits, in_state, listed, number_word, stuck, talk_line, waits_in};
use crate::limits;
use crate::model::*;
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fmt::Write as _;

const DAY_MS: f64 = 24.0 * 3_600_000.0;
/// Days that are kept, with today.
const KEPT: usize = 8;
/// Planned tasks it names; the board has the rest.
const NEXT: usize = 5;

pub(crate) const SECTIONS: [StandupSectionId; 4] =
    [StandupSectionId::Done, StandupSectionId::Moving, StandupSectionId::Held, StandupSectionId::Next];

/// What is kept of the standups.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Standups {
    /// Oldest first.
    pub(crate) days: Vec<Day>,
    /// The Lead's sentences, by task.
    pub(crate) words: BTreeMap<u32, Words>,
    pub(crate) summary: Option<Summary>,
    pub(crate) form: StandupForm,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Day {
    pub day: String,
    pub range: StandupRange,
    /// When the person first used it that day: the next one tells what happened since.
    pub taken_ms: Option<f64>,
    pub since_ms: f64,
    pub at_ms: f64,
    pub summary: String,
    pub written_ms: Option<f64>,
    pub sections: Vec<StandupSection>,
    pub notes: Vec<StandupNote>,
    pub asked: Vec<Asked>,
}

/// A message to the Lead about the standup.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Asked {
    pub message: String,
    pub task: Option<u32>,
    pub section: Option<StandupSectionId>,
    /// `None`: it is asked to write the standup.
    pub question: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Words {
    pub title: String,
    pub detail: Option<String>,
    pub ask: Option<StandupQuestion>,
    /// How the task stood ([`stand`]).
    pub stand: String,
    pub at_ms: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Summary {
    pub text: String,
    /// What it sums up.
    pub of: Vec<(u32, StandupSectionId)>,
    pub at_ms: f64,
}

impl Standups {
    pub(crate) fn asked(&self, message: &str) -> Option<&Asked> {
        self.days.iter().flat_map(|d| &d.asked).find(|a| a.message == message)
    }

    fn day(&self, day: &str) -> Option<&Day> {
        self.days.iter().find(|d| d.day == day)
    }
}

// ---------------------------------------------------------------------------------------------
// The facts

/// Finished after `from`, the first one first.
pub(crate) fn finished(state: &State, from: f64) -> Vec<&TaskRecord> {
    let mut done: Vec<(f64, &TaskRecord)> =
        state.tasks.values().filter_map(|t| Some((t.ended_ms().filter(|d| *d > from)?, t))).collect();
    done.sort_by(|a, b| a.0.total_cmp(&b.0));
    done.into_iter().map(|(_, t)| t).collect()
}

/// What the team has yet to start, in the order it will.
pub(crate) fn planned(state: &State) -> Vec<&TaskRecord> {
    let mut planned: Vec<&TaskRecord> = state
        .tasks
        .values()
        .filter(|t| t.card.state == TaskState::Planned && !t.is_aside() && !t.is_mirror() && t.parts.is_empty())
        .collect();
    planned.sort_by_key(|t| (!t.card.next, t.card.order, t.card.id));
    planned
}

fn local(at_ms: f64) -> jiff::Zoned {
    jiff::Timestamp::from_millisecond(at_ms as i64)
        .unwrap_or(jiff::Timestamp::UNIX_EPOCH)
        .to_zoned(jiff::tz::TimeZone::system())
}

/// Midnight, a number of days before the day of `now`.
fn midnight(now: f64, days_before: i64) -> f64 {
    let day = local(now).date().checked_sub(jiff::Span::new().days(days_before));
    day.ok()
        .and_then(|d| d.to_zoned(jiff::tz::TimeZone::system()).ok())
        .map_or(now - days_before as f64 * DAY_MS, |z| z.timestamp().as_millisecond() as f64)
}

/// From when a standup of this range tells.
pub(crate) fn since(state: &State, range: StandupRange, now: f64) -> f64 {
    let weekday = i64::from(local(now).date().weekday().to_monday_zero_offset());
    match range {
        StandupRange::Today => midnight(now, 0),
        StandupRange::Monday => midnight(now, weekday),
        StandupRange::TwoWeeks => midnight(now, 14),
        StandupRange::LastWorkday => {
            let start = midnight(
                now,
                match weekday {
                    0 => 3,
                    6 => 2,
                    _ => 1,
                },
            );
            // The last standup was told then, not at midnight.
            state.book.standups.day(&limits::day(start)).and_then(|d| d.taken_ms).unwrap_or(start)
        }
    }
}

fn question(state: &State, task: u32) -> Option<&Decision> {
    state.waiting().find(|d| d.task == Some(task))
}

/// Where a task belongs in the standup; `None` leaves it out.
fn place(state: &State, task: &TaskRecord, since: f64, held: &[u32]) -> Option<(StandupSectionId, StandupPlace)> {
    use StandupPlace as P;
    use StandupSectionId as S;
    let card = &task.card;
    if task.is_aside() || task.is_mirror() {
        return None;
    }
    // Its parts say how far it is.
    if !task.parts.is_empty() && question(state, card.id).is_none() {
        return None;
    }
    Some(match card.state {
        TaskState::Done => {
            task.ended_ms().filter(|d| *d > since)?;
            let how = match (card.version, task.finds) {
                _ if task.is_closed_on_word() => P::Finished,
                (Some(_), _) => P::Released,
                (None, true) => P::Answered,
                (None, false) => P::Finished,
            };
            (S::Done, how)
        }
        TaskState::NeedsYou => (S::Held, P::Question),
        TaskState::Planned if question(state, card.id).is_some() => (S::Held, P::Question),
        TaskState::Planned => {
            let full = in_state(state, TaskState::Building) >= state.limits.builders as usize
                || !crate::engine::room_for(state, task);
            let how = match card.hold.as_ref().map(|h| h.reason) {
                None if card.next => P::Ready,
                None => P::Planned,
                Some(HoldReason::Dependency) => P::After,
                Some(HoldReason::Capacity) if full => P::NoBuilder,
                Some(_) => P::Waits,
            };
            (S::Next, how)
        }
        _ if held.contains(&card.id) => (S::Held, P::Stopped),
        TaskState::Building if back_for(task).is_some() => (S::Held, P::SentBack),
        TaskState::Building => {
            let open = card.pull_request.as_ref().is_some_and(|pr| pr.state == PullRequestState::Open);
            let asked = task
                .candidate()
                .is_some_and(|k| k.state == CandidateState::Returned && k.note.as_deref() == Some(ASKED));
            (S::Moving, if open && asked { P::ChangesAsked } else { P::Building })
        }
        TaskState::Testing => (S::Moving, P::Testing),
        TaskState::Review => {
            let rejected = card.pull_request.as_ref().is_some_and(|pr| pr.rejections > 0);
            (S::Moving, if rejected { P::ChangesAsked } else { P::Review })
        }
    })
}

/// One or two sentences from the record alone.
fn detail(state: &State, task: &TaskRecord, place: StandupPlace) -> Option<String> {
    use StandupPlace as P;
    let hold = || task.card.hold.as_ref().map(|h| h.text.clone());
    let about = match place {
        P::NoBuilder | P::After | P::Ready | P::Planned => return None,
        P::Waits => return hold().map(|h| sentence(&h)),
        P::Answered => talk_line(task.findings.as_deref().unwrap_or_default()),
        P::Finished if task.is_closed_on_word() => return Some(crate::engine::on_word::line(task)),
        P::Released | P::Finished => task.news.clone().unwrap_or_else(|| talk_line(&task.goal)),
        _ => talk_line(&task.goal),
    };
    let more = match place {
        P::Question => question(state, task.card.id).map(|d| d.why.clone().unwrap_or_else(|| d.question.clone())),
        P::Stopped => hold(),
        P::SentBack => back_for(task).map(|why| format!("It was sent back: {why}")),
        P::ChangesAsked => match task.card.pull_request.as_ref().map_or(0, |pr| pr.threads as usize) {
            0 => Some("Its review asked for changes".into()),
            1 => Some("One comment on its pull request is open".into()),
            n => Some(format!("{} comments on its pull request are open", number_word(n, true))),
        },
        P::Review | P::Testing | P::Building => match task.card.returns {
            0 => None,
            1 => Some("It was sent back once".into()),
            n => Some(format!("It was sent back {} times", number_word(n as usize, false))),
        },
        _ => None,
    };
    let title = task.card.title.trim();
    let mut said: Vec<String> = Vec::new();
    for text in [Some(about), more].into_iter().flatten() {
        let text = sentence(&text);
        if !text.is_empty() && text.trim_end_matches('.') != title && !said.contains(&text) {
            said.push(text);
        }
    }
    (!said.is_empty()).then(|| said.join(" "))
}

fn people(state: &State, task: &TaskRecord) -> Vec<StandupPerson> {
    let mut names: Vec<&str> = task.card.people.iter().map(String::as_str).collect();
    if let Some(holder) = task.holder().filter(|h| !names.contains(h)) {
        names.push(holder);
    }
    let of = |name: &str| {
        let m = state.member(name)?;
        Some(StandupPerson { name: m.name.clone(), label: m.label.clone(), role: m.role })
    };
    names.into_iter().filter_map(of).collect()
}

/// The API flow a check names as its test.
fn flow_of(test: &str) -> Option<&str> {
    let end = [".http", ".rest"].iter().find_map(|kind| Some(test.find(kind)? + kind.len()))?;
    let whole = !test[end..].starts_with(char::is_alphanumeric);
    whole.then(|| test[..end].trim_start_matches("./"))
}

/// How many API flows prove the task; none when a check has another proof or does not pass.
fn flows(task: &TaskRecord) -> u32 {
    let mut found = Vec::new();
    for check in &task.checks {
        let test = check.test.as_deref().filter(|_| check.state == CheckState::Passed);
        let Some(flow) = test.and_then(flow_of) else { return 0 };
        found.push(flow);
    }
    found.sort_unstable();
    found.dedup();
    found.len() as u32
}

fn item(state: &State, task: &TaskRecord, place: StandupPlace) -> StandupItem {
    let card = &task.card;
    let candidate = task.candidate().filter(|k| k.files > 0 && k.state != CandidateState::Returned);
    let ready = task.workspace.state == WorkspaceState::Ready && card.state != TaskState::Done;
    let folder = task.workspace.path.as_ref().filter(|_| ready).and_then(|p| {
        let path = p.0.to_string_lossy();
        path.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().filter(|n| !n.is_empty()).map(str::to_owned)
    });
    StandupItem {
        task: card.id,
        state: waits_in(task).unwrap_or(card.state),
        ticket: card.ticket.clone().or_else(|| task.ticket.as_ref().map(|t| t.key.clone())),
        ticket_url: task.ticket.as_ref().and_then(|t| t.url.clone()),
        title: card.title.clone(),
        detail: detail(state, task, place),
        place,
        place_ms: task.ended_ms().filter(|_| card.state == TaskState::Done).unwrap_or(card.since_ms),
        version: card.version,
        returns: card.returns,
        after: if place == StandupPlace::After { card.after.clone() } else { Vec::new() },
        checks_total: card.checks_total,
        checks_passed: card.checks_passed,
        checks_failed: card.checks_failed,
        flows: flows(task),
        // When it was last looked at says nothing here, and would make every look a change.
        pull_request: card.pull_request.clone().map(|pr| PullRequest { checked_ms: None, ..pr }),
        diff: candidate.map(|k| StandupDiff { files: k.files, added: k.added, removed: k.removed }),
        worktree: folder,
        people: people(state, task),
        decision: question(state, card.id).map(|d| d.id.clone()),
        ask: None,
    }
}

/// Every section, without a word of the Lead's.
pub(crate) fn facts(state: &State, since: f64) -> Vec<StandupSection> {
    let held = stuck(state);
    let mut found: Vec<(StandupSectionId, StandupItem)> = Vec::new();
    let mut done = finished(state, since);
    done.reverse();
    let mut at_work: Vec<&TaskRecord> =
        state.tasks.values().filter(|t| !matches!(t.card.state, TaskState::Done | TaskState::Planned)).collect();
    // What is closest to done comes first.
    at_work.sort_by(|a, b| b.card.state.cmp(&a.card.state).then(a.card.since_ms.total_cmp(&b.card.since_ms)));
    for task in done.into_iter().chain(at_work).chain(planned(state)) {
        if let Some((section, place)) = place(state, task, since, &held) {
            found.push((section, item(state, task, place)));
        }
    }
    SECTIONS
        .into_iter()
        .map(|id| {
            let mut items: Vec<StandupItem> = found.iter().filter(|(s, _)| *s == id).map(|(_, i)| i.clone()).collect();
            let total = items.len() as u32;
            if id == StandupSectionId::Held {
                // What waits for the person is theirs to move.
                items.sort_by_key(|i| i.decision.is_none());
            }
            if id == StandupSectionId::Next {
                items.truncate(NEXT);
            }
            StandupSection { id, total, items }
        })
        .collect()
}

/// How a task stands. The Lead's sentence about it holds while this stays the same.
pub(crate) fn stand(state: &State, section: StandupSectionId, item: &StandupItem) -> String {
    let candidate = state.tasks.get(&item.task).and_then(|t| t.candidate()).map_or("", |k| k.letter.as_str());
    let threads = item.pull_request.as_ref().map_or(0, |pr| pr.threads);
    let decision = item.decision.as_deref().unwrap_or_default();
    format!("{section:?} {:?} {} {threads} {candidate} {decision}", item.place, item.returns)
}

pub(crate) fn of(sections: &[StandupSection]) -> Vec<(u32, StandupSectionId)> {
    sections.iter().flat_map(|s| s.items.iter().map(|i| (i.task, s.id))).collect()
}

fn summary(sections: &[StandupSection]) -> String {
    let of = |id: StandupSectionId| sections.iter().find(|s| s.id == id);
    let total = |id| of(id).map_or(0, |s| s.total as usize);
    let (done, moving, held) =
        (total(StandupSectionId::Done), total(StandupSectionId::Moving), total(StandupSectionId::Held));
    let is = |n: usize| if n == 1 { "is" } else { "are" };
    let released = of(StandupSectionId::Done)
        .is_some_and(|s| s.items.iter().all(|i| i.place == StandupPlace::Released) && !s.items.is_empty());
    let how = if released { "released" } else { "finished" };
    let was = if done == 1 { "was" } else { "were" };
    let mut out = vec![match (done, moving) {
        (0, 0) => "Nothing was finished and nothing is moving.".to_owned(),
        (0, m) => format!("{} {} moving.", number_word(m, true), is(m)),
        (d, 0) => format!("{} {was} {how}.", count(d, "thing", "things")),
        (d, m) => {
            format!("{} {was} {how} and {} {} moving.", count(d, "thing", "things"), number_word(m, false), is(m))
        }
    }];
    if held > 0 {
        let waiting = of(StandupSectionId::Held).map_or(0, |s| s.items.iter().filter(|i| i.decision.is_some()).count());
        let yours = match (held, waiting) {
            (_, 0) => String::new(),
            (1, _) => ", and it waits for you".into(),
            (h, w) if h == w => ", and all of them wait for you".into(),
            (_, 1) => ", and one of those waits for you".into(),
            (_, w) => format!(", and {} of those wait for you", number_word(w, false)),
        };
        out.push(format!("{} {} held up{yours}.", number_word(held, true), is(held)));
    }
    let asks = sections.iter().flat_map(|s| &s.items).filter(|i| i.ask.is_some()).count();
    match asks {
        0 => {}
        1 => out.push("There is one question to take to standup.".into()),
        n => out.push(format!("There are {} questions to take to standup.", number_word(n, false))),
    }
    out.join(" ")
}

// ---------------------------------------------------------------------------------------------
// With the Lead's sentences

struct Told {
    since_ms: f64,
    sections: Vec<StandupSection>,
    summary: String,
    written_ms: Option<f64>,
    outdated: bool,
}

fn told(state: &State, range: StandupRange, now: f64) -> Told {
    let since_ms = since(state, range, now);
    let mut sections = facts(state, since_ms);
    let book = &state.book.standups;
    let mut written: Option<f64> = None;
    let mut outdated = false;
    for section in &mut sections {
        for item in &mut section.items {
            let started = section.id != StandupSectionId::Next;
            let Some(words) = book.words.get(&item.task) else {
                outdated |= started;
                continue;
            };
            let fits = words.stand == stand(state, section.id, item);
            item.title.clone_from(&words.title);
            written = Some(written.map_or(words.at_ms, |w| w.max(words.at_ms)));
            if fits {
                item.detail = words.detail.clone().or(item.detail.take());
                item.ask.clone_from(&words.ask);
            }
            outdated |= started && !fits;
        }
    }
    let theirs = book.summary.as_ref().filter(|s| s.of == of(&sections));
    if let Some(s) = theirs {
        written = Some(written.map_or(s.at_ms, |w| w.max(s.at_ms)));
    }
    let summary = theirs.map_or_else(|| summary(&sections), |s| s.text.clone());
    Told { since_ms, summary, written_ms: written, outdated: outdated && written.is_some(), sections }
}

/// The record of today's standup, begun when there is none. `range`: what the person looks at.
pub(crate) fn today(state: &mut State, now: f64, range: Option<StandupRange>) -> &mut Day {
    let day = limits::day(now);
    let days = &mut state.book.standups.days;
    let at = match days.iter().position(|d| d.day == day) {
        Some(at) => at,
        None => {
            days.push(Day {
                day,
                range: range.unwrap_or_default(),
                taken_ms: None,
                since_ms: now,
                at_ms: now,
                summary: String::new(),
                written_ms: None,
                sections: Vec::new(),
                notes: Vec::new(),
                asked: Vec::new(),
            });
            let extra = days.len().saturating_sub(KEPT);
            days.drain(..extra);
            days.len() - 1
        }
    };
    let entry = &mut days[at];
    if let Some(range) = range {
        entry.range = range;
        entry.taken_ms.get_or_insert(now);
    }
    entry
}

/// Keeps today's standup as it is now, so that it can be opened on another day.
pub(crate) fn keep(state: &mut State, now: f64) {
    let kept = state.book.standups.day(&limits::day(now));
    let is = told(state, kept.map_or_else(StandupRange::default, |d| d.range), now);
    if kept.is_none() && is.sections.iter().all(|s| s.items.is_empty()) {
        return;
    }
    let entry = today(state, now, None);
    if entry.sections == is.sections
        && entry.summary == is.summary
        && entry.written_ms == is.written_ms
        && entry.since_ms == is.since_ms
    {
        return;
    }
    entry.at_ms = now;
    entry.since_ms = is.since_ms;
    entry.sections = is.sections;
    entry.summary = is.summary;
    entry.written_ms = is.written_ms;
}

fn open(state: &State, asked: &Asked) -> bool {
    let waits =
        |d: &Delivery| matches!(d.state, DeliveryState::Queued | DeliveryState::PickedUp | DeliveryState::NotDelivered);
    state.message(&asked.message).is_some_and(|m| m.deliveries.iter().any(waits))
}

/// Whether the Lead was asked to write it and has not yet.
pub(crate) fn is_writing(state: &State) -> bool {
    let days = &state.book.standups.days;
    days.iter().flat_map(|d| &d.asked).any(|a| a.question.is_none() && open(state, a))
}

fn pending(state: &State, day: &Day) -> Vec<StandupPending> {
    let mut out = Vec::new();
    for asked in &day.asked {
        let (Some(question), Some(message)) = (&asked.question, state.message(&asked.message)) else { continue };
        let blocked = message.deliveries.iter().find(|d| d.state == DeliveryState::Blocked);
        if blocked.is_none() && !open(state, asked) {
            continue;
        }
        out.push(StandupPending {
            message: asked.message.clone(),
            task: asked.task,
            section: asked.section,
            question: question.clone(),
            at_ms: message.at_ms,
            blocked: blocked.map(|d| d.reason.clone().unwrap_or_else(|| "The Lead could not answer it.".into())),
        });
    }
    out
}

/// The standup of today, or of an earlier day as it last was.
pub fn standup(state: &State, range: StandupRange, day: Option<&str>, now: f64) -> IdeResult<Standup> {
    let book = &state.book.standups;
    let today = limits::day(now);
    let days: Vec<String> = book.days.iter().rev().map(|d| d.day.clone()).filter(|d| *d != today).collect();
    if let Some(day) = day.filter(|d| *d != today) {
        let kept = book.day(day).ok_or_else(|| IdeError::not_found("The standup of this day is not kept any more"))?;
        return Ok(Standup {
            day: kept.day.clone(),
            today: false,
            range: kept.range,
            since_ms: kept.since_ms,
            at_ms: kept.at_ms,
            summary: kept.summary.clone(),
            written_ms: kept.written_ms,
            outdated: false,
            writing: false,
            sections: kept.sections.clone(),
            notes: kept.notes.clone(),
            pending: Vec::new(),
            form: book.form.clone(),
            days,
        });
    }
    let kept = book.day(&today);
    let is = told(state, range, now);
    Ok(Standup {
        today: true,
        range,
        since_ms: is.since_ms,
        at_ms: now,
        summary: is.summary,
        written_ms: is.written_ms,
        outdated: is.outdated,
        writing: is_writing(state),
        sections: is.sections,
        notes: kept.map(|d| d.notes.clone()).unwrap_or_default(),
        pending: kept.map(|d| pending(state, d)).unwrap_or_default(),
        form: book.form.clone(),
        days,
        day: today,
    })
}

// ---------------------------------------------------------------------------------------------
// What the Lead may write

/// The numbers that follow a word in a text: `#` in "after #52".
pub(crate) fn numbers(text: &str, word: &str) -> Vec<u32> {
    let text = text.to_lowercase();
    text.match_indices(word)
        .filter(|(at, _)| !text[..*at].chars().next_back().is_some_and(char::is_alphanumeric))
        .filter_map(|(at, _)| {
            let rest = text[at + word.len()..].trim_start();
            let end = rest.find(|ch: char| !ch.is_ascii_digit()).unwrap_or(rest.len());
            rest[..end].parse().ok()
        })
        .collect()
}

/// A sentence of the Lead's, refused when it is too long or names something the record lacks.
pub(crate) fn checked(state: &State, what: &str, text: &str, longest: usize) -> IdeResult<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Err(IdeError::invalid(format!("{what} is empty.")));
    }
    if text.chars().count() > longest {
        return Err(IdeError::invalid(format!("{what} is too long: {longest} characters at most.")));
    }
    let is_pull_request = |n: u32| {
        let mut all = state.tasks.values().filter_map(|t| t.card.pull_request.as_ref());
        all.any(|pr| pr.id == n)
    };
    if let Some(n) = numbers(&text, "#").into_iter().find(|n| !state.tasks.contains_key(n) && !is_pull_request(*n)) {
        return Err(IdeError::invalid(format!("{what} names #{n}, and there is no such task.")));
    }
    let versions = numbers(&text, "version ");
    if let Some(n) = versions.into_iter().find(|n| !state.versions.iter().any(|v| v.number == *n)) {
        return Err(IdeError::invalid(format!("{what} names Version {n}, and there is no such version.")));
    }
    let requests = [numbers(&text, "pull request "), numbers(&text, "pr ")].concat();
    if let Some(n) = requests.into_iter().find(|n| !is_pull_request(*n)) {
        return Err(IdeError::invalid(format!("{what} names pull request {n}, and no task has it.")));
    }
    Ok(text)
}

/// The one task of the standup a question names.
pub(crate) fn only_task(text: &str, sections: &[StandupSection]) -> Option<u32> {
    let mut named = numbers(text, "#");
    named.sort_unstable();
    named.dedup();
    let [one] = named.as_slice() else { return None };
    sections.iter().flat_map(|s| &s.items).any(|i| i.task == *one).then_some(*one)
}

pub(crate) fn section_name(id: StandupSectionId) -> &'static str {
    match id {
        StandupSectionId::Done => "Done",
        StandupSectionId::Moving => "Moving",
        StandupSectionId::Held => "Held up",
        StandupSectionId::Next => "Next",
    }
}

fn section_id(id: StandupSectionId) -> &'static str {
    match id {
        StandupSectionId::Done => "done",
        StandupSectionId::Moving => "moving",
        StandupSectionId::Held => "held",
        StandupSectionId::Next => "next",
    }
}

/// A state by the name it has on the board and in the standup the person reads.
fn state_name(state: TaskState) -> &'static str {
    match state {
        TaskState::Planned => "planned",
        TaskState::Building => "building",
        TaskState::Testing => "testing",
        TaskState::Review => "in review",
        TaskState::NeedsYou => "needs the person",
        TaskState::Done => "done",
    }
}

fn where_it_is(item: &StandupItem) -> String {
    use StandupPlace as P;
    let state = state_name(item.state);
    match item.place {
        P::Released => format!("released as Version {}", item.version.unwrap_or_default()),
        P::Answered => "answered".into(),
        P::Finished => "finished".into(),
        P::Review | P::Testing | P::Building => state.into(),
        P::ChangesAsked => format!("{state}, changes asked"),
        P::Question => state_name(TaskState::NeedsYou).into(),
        P::SentBack if item.returns <= 1 => format!("{state}, sent back once"),
        P::SentBack => format!("{state}, sent back {} times", item.returns),
        P::Stopped => "stuck".into(),
        P::NoBuilder => "waits for a free Builder".into(),
        P::After => {
            let after: Vec<String> = item.after.iter().map(|id| format!("#{id}")).collect();
            format!("comes after {}", listed(&after))
        }
        P::Waits => "waits".into(),
        P::Ready => "starts next".into(),
        P::Planned => "planned".into(),
    }
}

/// What the Lead needs to know about the messages of the standup it was woken for: the facts, what
/// they are about and how to answer. `None` when none of them is about the standup.
pub fn brief(state: &State, messages: &[&str], now: f64) -> Option<String> {
    let book = &state.book.standups;
    let asked: Vec<&Asked> = messages.iter().filter_map(|m| book.asked(m)).collect();
    if asked.is_empty() {
        return None;
    }
    let range = book.day(&limits::day(now)).map_or_else(StandupRange::default, |d| d.range);
    let is = told(state, range, now);
    let mut out = format!(
        "The standup the person reads, with what the board knows (since {}):\n",
        local(is.since_ms).strftime("%A, %-d %B, %H:%M")
    );
    let _ = writeln!(out, "Summary: {}", is.summary);
    for section in is.sections.iter().filter(|s| !s.items.is_empty()) {
        let _ = writeln!(out, "{} (section \"{}\"):", section_name(section.id), section_id(section.id));
        for item in &section.items {
            let _ = write!(out, "- #{} “{}” [{}]", item.task, item.title, where_it_is(item));
            if item.checks_total > 0 {
                let _ = write!(out, "; {} of {} checks passed", item.checks_passed, item.checks_total);
            }
            if item.checks_failed > 0 {
                let _ = write!(out, ", {} failed", item.checks_failed);
            }
            if let Some(pr) = &item.pull_request {
                let threads = digits(pr.threads as usize, "open comment", "open comments");
                let _ = write!(out, "; pull request {} with {threads}", pr.id);
            }
            if let Some(d) = question(state, item.task) {
                let _ = write!(out, "; asks the person: {}", d.question);
            }
            out.push('\n');
            if let Some(detail) = &item.detail {
                let _ = writeln!(out, "  {detail}");
            }
        }
    }
    if !book.form.wishes.is_empty() {
        out.push_str("How they want it to read, from earlier:\n");
        for wish in &book.form.wishes {
            let _ = writeln!(out, "> {wish}");
        }
    }
    for a in &asked {
        if a.question.is_some() {
            let about = match (a.task, a.section) {
                (Some(task), _) => format!("#{task}"),
                (None, Some(section)) => format!("the section {}", section_name(section)),
                (None, None) => "the whole standup".into(),
            };
            let _ = writeln!(out, "Message {} is about {about}.", a.message);
        }
    }
    if asked.iter().any(|a| a.question.is_none()) {
        out.push_str(
            "Write the standup now with board_standup: a summary and every task above, and nothing else. It needs no \
             board_note.\n",
        );
    }
    if asked.iter().any(|a| a.question.is_some()) {
        out.push_str(
            "A question: look it up on the board, then answer with board_note and reply_to in one to three sentences; the \
             answer is put into the standup. A wish how the standup should read: rewrite that part with board_standup and \
             the message as reply_to, and put the wish in remember when it holds for the next ones too.\n",
        );
    }
    out.push_str(
        "In the standup task numbers, tickets and pull requests may be named. The title says what the task does for \
         somebody who uses the product, never how it is built; the text says what happened and why it is where it is. \
         Name a state as the brackets above do: the person reads the same names on the board.",
    );
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::project;

    const HOUR: f64 = 3_600_000.0;

    /// Noon in this computer's time zone.
    fn noon(year: i16, month: i8, day: i8) -> f64 {
        let at = jiff::civil::date(year, month, day).at(12, 0, 0, 0).to_zoned(jiff::tz::TimeZone::system());
        at.unwrap().timestamp().as_millisecond() as f64
    }

    /// Tuesday, 22 December 2026.
    fn tuesday() -> f64 {
        noon(2026, 12, 22)
    }

    fn add<'a>(state: &'a mut State, id: u32, title: &str, is: TaskState, since: f64) -> &'a mut TaskRecord {
        let mut task = TaskRecord::new(id, title, since);
        task.card.state = is;
        task.card.since_ms = since;
        task.goal = format!("{title}, as a guest");
        if is == TaskState::Done {
            task.done_ms = Some(since);
        }
        state.tasks.insert(id, task);
        state.tasks.get_mut(&id).unwrap()
    }

    fn candidate(letter: &str, state: CandidateState, note: Option<&str>) -> Candidate {
        Candidate {
            letter: letter.into(),
            round: 1,
            commit: "c".into(),
            base: "b".into(),
            branch: "factory/work".into(),
            by: "Builder-1".into(),
            at_ms: 0.0,
            files: 3,
            added: 27,
            removed: 2,
            state,
            note: note.map(Into::into),
        }
    }

    fn pull_request(id: u32, threads: u32) -> PullRequest {
        PullRequest {
            provider: "azureDevOps".into(),
            id,
            url: None,
            title: String::new(),
            source: "factory/work".into(),
            target: "main".into(),
            state: PullRequestState::Open,
            approvals: 0,
            rejections: 0,
            checks: None,
            threads,
            candidate: "A".into(),
            pushed: "c".into(),
            merge_commit: None,
            opened_ms: 0.0,
            checked_ms: Some(5.0),
            required: None,
            build: None,
            build_url: None,
            repository: None,
        }
    }

    fn decision(id: &str, task: u32) -> Decision {
        Decision {
            id: id.into(),
            kind: DecisionKind::Protected,
            task: Some(task),
            question: "Allow a change to a payment rule?".into(),
            recommendation: None,
            why: Some("A deposit is held when the table is booked".into()),
            impact: vec![],
            options: vec![],
            proof: vec![],
            diff: None,
            blocks: vec![],
            by: "Lead".into(),
            asked_ms: 0.0,
            state: DecisionState::Waiting,
            answer: None,
            answered_ms: None,
            revision: 1,
            repository: None,
            fault: None,
        }
    }

    fn hold(reason: HoldReason, text: &str) -> Option<TaskHold> {
        Some(TaskHold { reason, text: text.into(), since_ms: 0.0 })
    }

    fn section(sections: &[StandupSection], id: StandupSectionId) -> Vec<(u32, StandupPlace)> {
        let found = sections.iter().find(|s| s.id == id).unwrap();
        found.items.iter().map(|i| (i.task, i.place)).collect()
    }

    fn get(sections: &[StandupSection], id: u32) -> StandupItem {
        sections.iter().flat_map(|s| &s.items).find(|i| i.task == id).unwrap().clone()
    }

    #[test]
    fn what_was_finished_in_the_range_is_done_with_the_newest_first() {
        let now = tuesday();
        let mut state = project(1, 1);
        add(&mut state, 1, "Too long ago", TaskState::Done, now - 40.0 * HOUR);
        let t = add(&mut state, 2, "Book a table", TaskState::Done, now - 20.0 * HOUR);
        t.card.version = Some(6);
        t.news = Some("Guests can book a table now".into());
        t.card.people = vec!["Builder-1".into(), "Tester-1".into(), "Somebody".into()];
        t.candidates = vec![candidate("A", CandidateState::Integrated, None)];
        let t = add(&mut state, 3, "Why is it slow", TaskState::Done, now - HOUR);
        t.finds = true;
        t.findings = Some("The menu loads every photo at once\nMore".into());
        let sections = facts(&state, since(&state, StandupRange::LastWorkday, now));
        assert_eq!(
            section(&sections, StandupSectionId::Done),
            [(3, StandupPlace::Answered), (2, StandupPlace::Released)]
        );
        let booked = get(&sections, 2);
        assert_eq!(booked.detail.as_deref(), Some("Guests can book a table now."));
        assert_eq!(booked.diff, Some(StandupDiff { files: 3, added: 27, removed: 2 }));
        assert_eq!(booked.flows, 0);
        // Who is not in the record is not named.
        assert_eq!(booked.people.iter().map(|p| p.role).collect::<Vec<_>>(), [Role::Builder, Role::Tester]);
        assert_eq!(get(&sections, 3).detail.as_deref(), Some("The menu loads every photo at once."));
    }

    #[test]
    fn what_moves_says_where_it_is_and_why() {
        let now = tuesday();
        let mut state = project(3, 1);
        let t = add(&mut state, 4, "Waiting list", TaskState::Building, now - HOUR);
        t.workspace.state = WorkspaceState::Ready;
        t.workspace.path = Some(ide_core::IpcPath("/work/task-4/".into()));
        let t = add(&mut state, 5, "Small phones", TaskState::Building, now - HOUR);
        t.candidates = vec![candidate("A", CandidateState::Returned, Some(ASKED))];
        t.card.pull_request = Some(pull_request(8761, 2));
        let t = add(&mut state, 6, "Closing time", TaskState::Review, now - HOUR);
        t.card.pull_request = Some(pull_request(8768, 0));
        t.card.returns = 1;
        add(&mut state, 7, "Photos", TaskState::Testing, now - HOUR);
        let sections = facts(&state, since(&state, StandupRange::Today, now));
        assert_eq!(
            section(&sections, StandupSectionId::Moving),
            [
                (6, StandupPlace::Review),
                (7, StandupPlace::Testing),
                (4, StandupPlace::Building),
                (5, StandupPlace::ChangesAsked)
            ]
        );
        let named = [4, 5, 6, 7].map(|id| where_it_is(&get(&sections, id)));
        assert_eq!(named, ["building", "building, changes asked", "in review", "testing"]);
        assert_eq!(get(&sections, 4).worktree.as_deref(), Some("task-4"));
        let small = get(&sections, 5);
        assert_eq!(
            small.detail.as_deref(),
            Some("Small phones, as a guest. Two comments on its pull request are open.")
        );
        // A look at the pull request that found nothing new is no change of the standup.
        assert_eq!(small.pull_request.unwrap().checked_ms, None);
        assert_eq!(get(&sections, 6).detail.as_deref(), Some("Closing time, as a guest. It was sent back once."));
    }

    #[test]
    fn what_is_held_up_comes_with_its_reason_and_the_persons_first() {
        let now = tuesday();
        let mut state = project(3, 1);
        let t = add(&mut state, 8, "Zoom", TaskState::Building, now - 3.0 * HOUR);
        t.candidates = vec![candidate("A", CandidateState::Returned, Some("The Pay button leaves the screen"))];
        t.card.returns = 1;
        let t = add(&mut state, 9, "Sign in", TaskState::Building, now - 2.0 * HOUR);
        t.card.hold = hold(HoldReason::Blocked, "It needs a key nobody has");
        add(&mut state, 10, "Deposits", TaskState::NeedsYou, now - HOUR);
        state.decisions.push(decision("d1", 10));
        let t = add(&mut state, 11, "Put away", TaskState::Building, now);
        t.card.hold = hold(HoldReason::SetAside, "Later");
        let sections = facts(&state, since(&state, StandupRange::Today, now));
        assert_eq!(
            section(&sections, StandupSectionId::Held),
            [(10, StandupPlace::Question), (8, StandupPlace::SentBack), (9, StandupPlace::Stopped)]
        );
        let named = [8, 9, 10].map(|id| where_it_is(&get(&sections, id)));
        assert_eq!(named, ["building, sent back once", "stuck", "needs the person"]);
        assert_eq!(where_it_is(&StandupItem { returns: 2, ..get(&sections, 8) }), "building, sent back 2 times");
        let deposits = get(&sections, 10);
        assert_eq!(deposits.decision.as_deref(), Some("d1"));
        assert!(deposits.detail.unwrap().ends_with("A deposit is held when the table is booked."));
        assert!(get(&sections, 8).detail.unwrap().ends_with("It was sent back: The Pay button leaves the screen."));
        assert!(get(&sections, 9).detail.unwrap().ends_with("It needs a key nobody has."));
        // The numbers of work that came back are of a result nobody has any more.
        assert_eq!(get(&sections, 8).diff, None);
        assert_eq!(
            summary(&sections),
            "Nothing was finished and nothing is moving. Three are held up, and one of those waits for you."
        );
    }

    #[test]
    fn a_task_that_waits_for_the_person_keeps_the_column_it_goes_on_from() {
        let now = tuesday();
        let mut state = project(3, 1);
        let t = add(&mut state, 12, "Closing time", TaskState::NeedsYou, now);
        t.card.pull_request = Some(pull_request(8768, 0));
        add(&mut state, 13, "Deposits", TaskState::NeedsYou, now).started_ms = Some(now);
        let sections = facts(&state, since(&state, StandupRange::Today, now));
        assert_eq!(get(&sections, 12).state, TaskState::Review);
        assert_eq!(get(&sections, 13).state, TaskState::Building);
    }

    #[test]
    fn flows_are_counted_once_and_only_when_they_are_all_the_proof() {
        let check = |test: &str, state: CheckState| TaskCheck {
            test: Some(test.into()),
            state,
            ..serde_json::from_value(serde_json::json!({
                "id": test, "text": "", "state": "notRun", "proof": [], "fromComment": false
            }))
            .unwrap()
        };
        let mut task = TaskRecord::new(1, "Book a table", 0.0);
        assert_eq!(flows(&task), 0);
        task.checks = vec![
            check("flows/book.http", CheckState::Passed),
            check("./flows/book.http:12", CheckState::Passed),
            check("flows/full.rest", CheckState::Passed),
        ];
        assert_eq!(flows(&task), 2);
        task.checks[2].state = CheckState::Failed;
        assert_eq!(flows(&task), 0);
        task.checks[2] = check("tests/book.httpx.ts", CheckState::Passed);
        assert_eq!(flows(&task), 0);
    }

    #[test]
    fn next_names_the_first_of_what_is_planned_and_counts_all() {
        let now = tuesday();
        let mut state = project(1, 1);
        add(&mut state, 1, "At work", TaskState::Building, now);
        for id in 20..28 {
            add(&mut state, id, "Later", TaskState::Planned, now);
        }
        state.tasks.get_mut(&22).unwrap().card.next = true;
        let t = state.tasks.get_mut(&20).unwrap();
        t.card.hold = hold(HoldReason::Dependency, "After #1.");
        t.card.after = vec![1];
        state.tasks.get_mut(&21).unwrap().card.hold = hold(HoldReason::Capacity, "Waits for a free Builder.");
        state.tasks.get_mut(&23).unwrap().card.hold = hold(HoldReason::Paused, "The factory is paused.");
        let sections = facts(&state, 0.0);
        assert_eq!(
            section(&sections, StandupSectionId::Next),
            [
                (22, StandupPlace::Ready),
                (20, StandupPlace::After),
                (21, StandupPlace::NoBuilder),
                (23, StandupPlace::Waits),
                (24, StandupPlace::Planned)
            ]
        );
        assert_eq!(sections[3].total, 8);
        assert_eq!(get(&sections, 20).after, [1]);
        assert_eq!(get(&sections, 23).detail.as_deref(), Some("The factory is paused."));
        assert_eq!(get(&sections, 22).detail, None);
    }

    #[test]
    fn the_range_begins_on_the_last_workday_or_when_its_standup_was_told() {
        let mut state = project(1, 1);
        let start = |state: &State, range, now| limits::day(since(state, range, now));
        assert_eq!(start(&state, StandupRange::LastWorkday, tuesday()), "2026-12-21");
        assert_eq!(start(&state, StandupRange::LastWorkday, noon(2026, 12, 21)), "2026-12-18");
        assert_eq!(start(&state, StandupRange::LastWorkday, noon(2026, 12, 20)), "2026-12-18");
        assert_eq!(start(&state, StandupRange::LastWorkday, noon(2026, 12, 19)), "2026-12-18");
        assert_eq!(start(&state, StandupRange::Monday, tuesday()), "2026-12-21");
        assert_eq!(start(&state, StandupRange::Monday, noon(2026, 12, 20)), "2026-12-14");
        assert_eq!(start(&state, StandupRange::Today, tuesday()), "2026-12-22");
        assert_eq!(start(&state, StandupRange::TwoWeeks, tuesday()), "2026-12-08");
        let told = noon(2026, 12, 21) - 2.0 * HOUR;
        today(&mut state, told, Some(StandupRange::LastWorkday));
        assert_eq!(since(&state, StandupRange::LastWorkday, tuesday()), told);
        assert!(since(&state, StandupRange::Monday, tuesday()) < told);
    }

    #[test]
    fn an_earlier_day_stays_as_it_was_and_only_the_last_ones_are_kept() {
        let mut state = project(1, 1);
        let first = noon(2026, 12, 1);
        add(&mut state, 1, "Book a table", TaskState::Building, first);
        for day in 0..10 {
            keep(&mut state, first + f64::from(day) * DAY_MS);
        }
        let now = first + 10.0 * DAY_MS;
        let t = state.tasks.get_mut(&1).unwrap();
        t.card.state = TaskState::Done;
        t.done_ms = Some(now - HOUR);
        keep(&mut state, now);
        let before = state.clone();
        keep(&mut state, now + HOUR / 60.0);
        assert_eq!(state, before);
        let is = standup(&state, StandupRange::Today, None, now).unwrap();
        assert!(is.today);
        assert_eq!(is.days.len(), KEPT - 1);
        assert_eq!(is.days[0], "2026-12-10");
        let was = standup(&state, StandupRange::Today, Some("2026-12-10"), now).unwrap();
        assert!(!was.today);
        assert_eq!(section(&was.sections, StandupSectionId::Moving), [(1, StandupPlace::Building)]);
        assert!(standup(&state, StandupRange::Today, Some("2026-12-01"), now).is_err());
    }

    #[test]
    fn an_empty_factory_has_a_standup_and_keeps_none() {
        let mut state = project(1, 1);
        keep(&mut state, tuesday());
        assert!(state.book.standups.days.is_empty());
        let is = standup(&state, StandupRange::LastWorkday, None, tuesday()).unwrap();
        assert_eq!(is.summary, "Nothing was finished and nothing is moving.");
        assert_eq!((is.written_ms, is.outdated, is.writing), (None, false, false));
        assert_eq!(is.sections.len(), 4);
    }

    #[test]
    fn a_text_may_only_name_what_the_record_has() {
        let mut state = project(1, 1);
        add(&mut state, 5, "Small phones", TaskState::Building, 0.0).card.pull_request = Some(pull_request(8761, 2));
        let check = |text: &str| checked(&state, "The text", text, 80);
        assert_eq!(check("  After  #5,\n pull request 8761 ").unwrap(), "After #5, pull request 8761");
        assert!(check("PR 8761 of #5").is_ok());
        assert!(check("After #6").unwrap_err().message.contains("#6"));
        assert!(check("Released as Version 3").unwrap_err().message.contains("Version 3"));
        assert!(check("Pull request 99 is open").unwrap_err().message.contains("99"));
        assert!(check(" ").is_err());
        assert!(check(&"a".repeat(81)).is_err());
    }

    #[test]
    fn a_record_written_before_the_standup_loads() {
        let state = project(1, 1);
        let mut old = serde_json::to_value(&state).unwrap();
        old["book"].as_object_mut().unwrap().remove("standups");
        let loaded: State = serde_json::from_value(old).unwrap();
        assert_eq!(loaded, state);
    }
}
