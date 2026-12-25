//! The brief of a ticket on its way: the Architect is asked for it, the person corrects and approves it,
//! and the work starts in the repositories it names.
//!
//! Until then the ticket is planned and in no repository ([`super::Book::unplaced`]), so nobody starts.

use super::view::{listed, number_word};
use super::{commits, decide, moved, outside, parts, repositories, talk, work};
use crate::brief::{
    Brief, BriefChange, BriefKept, BriefRow, BriefState, LandingWay, NewBrief, Verdict, WhyWaits, name_of,
};
use crate::change::Change;
use crate::limits;
use crate::model::*;
use crate::network::{NetworkChangeKind, ReadState};
use crate::policy::denied;
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, BTreeSet};

const APPROVE: &str = "approve";
const AGAIN: &str = "again";
/// So often in a row the Architect may give none.
const TRIES: u32 = 2;

fn question_id(task: u32) -> String {
    format!("brief-{task}")
}

fn is_writing(kind: &EffectKind) -> bool {
    matches!(kind, EffectKind::WriteBrief)
}

/// The brief of a task the team can still place.
fn brief(state: &State, id: u32) -> IdeResult<&Brief> {
    let t = work::get(state, id)?;
    let called = outside::called(t);
    if t.card.state == TaskState::Done {
        return Err(IdeError::invalid(format!("{called} is done.")));
    }
    if t.is_aside() {
        return Err(IdeError::invalid(format!("{called} is set aside. Take it back first.")));
    }
    t.brief.as_ref().ok_or_else(|| IdeError::invalid(format!("{called} has no brief.")))
}

fn brief_mut(state: &mut State, id: u32) -> IdeResult<&mut Brief> {
    let t = work::get_mut(state, id)?;
    t.brief.as_mut().ok_or_else(|| IdeError::invalid(format!("#{id} has no brief.")))
}

/// The brief as it waits for the person, when `revision` is the one they read.
fn waiting(state: &State, id: u32, revision: u32) -> IdeResult<Brief> {
    let brief = brief(state, id)?;
    let called = outside::called(work::get(state, id)?);
    match brief.state {
        BriefState::Waits => {}
        BriefState::Reading => {
            return Err(IdeError::unavailable(format!("The Architect is at the brief of {called}.")));
        }
        BriefState::Failed => return Err(IdeError::invalid(format!("There is no brief of {called} to go by."))),
        BriefState::Started | BriefState::Approved => {
            return Err(IdeError::invalid(format!("The brief of {called} waits for nothing any more.")));
        }
    }
    if brief.revision != revision {
        return Err(work::stale(format!(
            "The brief of {called} has changed since you read it (revision {}, you have {revision}). Read it again.",
            brief.revision
        )));
    }
    Ok(brief.clone())
}

/// Whether the Architect has something to choose from: a repository beside home that was read.
fn can_ask(state: &State) -> bool {
    let read = |n: &crate::network::NetworkRepository| !n.home && n.commit.is_some() && n.state != ReadState::LeftOut;
    state.has_others() && state.network.iter().any(read)
}

/// Whether the factory has this repository, to work in or only to know it.
fn is_known(state: &State, id: &str) -> bool {
    match state.network.iter().find(|n| n.id == id) {
        Some(n) => n.state != ReadState::LeftOut,
        None => state.knows(Some(id)),
    }
}

fn may_change(state: &State, id: &str) -> IdeResult<()> {
    if state.knows(Some(id)) {
        return Ok(());
    }
    Err(IdeError::invalid(format!("{} was not read yet. Read it first.", name_of(state, id))))
}

// ---------------------------------------------------------------------------------------------
// Asking for it

/// The person gave the task to the team and named no repository. With home alone there is nothing to say,
/// and what goes on from work of theirs stays where that is.
pub(super) fn begin(c: &mut Change<'_>, id: u32) {
    let Some(t) = c.state.tasks.get(&id) else { return };
    let goes_on = t.start_commit.is_some() || t.left_patch.is_some() || commits::change_comes(c.state, t);
    if can_ask(c.state) && !goes_on && !t.trial && t.repository().is_none() {
        read(c, id);
    }
}

/// The Architect is asked, whatever there was before. What the person said in an earlier brief counts.
fn read(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    let Some(t) = c.state.tasks.get_mut(&id) else { return };
    let before = t.brief.take();
    let mut brief = before.unwrap_or_else(|| Brief { revision: 0, ..Brief::asked(now) });
    brief.state = BriefState::Reading;
    brief.at_ms = now;
    brief.revision += 1;
    (brief.approved_ms, brief.why, brief.trouble) = (None, None, None);
    t.brief = Some(brief);
    c.state.book.unplaced.insert(id);
    c.state.book.no_brief.remove(&id);
    c.touch(id);
}

/// Carried on after every change: who is to be asked for a brief, and what the person is asked.
pub(super) fn settle(c: &mut Change<'_>) {
    show_kept(c);
    let tasks = &c.state.tasks;
    c.state.book.no_brief.retain(|id, _| tasks.get(id).is_some_and(|t| t.brief.is_some()));
    let open: Vec<(u32, BriefState, bool)> = tasks
        .values()
        .filter_map(|t| {
            let over = t.is_aside() || t.is_mirror() || t.card.state == TaskState::Done || !t.parts.is_empty();
            Some((t.card.id, t.brief.as_ref()?.state, over))
        })
        .collect();
    let mut asked = BTreeSet::new();
    for (id, state, over) in open {
        match state {
            BriefState::Reading if !over => {
                c.state.book.unplaced.insert(id);
                if !c.pending(Some(id), is_writing) && may_write(c.state) {
                    c.effect(Some(id), EffectKind::WriteBrief);
                }
            }
            BriefState::Waits | BriefState::Failed if !over => {
                asked.insert(id);
                ask(c, id);
            }
            _ => c.drop_pending(Some(id), is_writing),
        }
    }
    let now = c.now_ms;
    let open = |d: &&mut Decision| d.kind == DecisionKind::Brief && d.state == DecisionState::Waiting;
    for d in c.state.decisions.iter_mut().filter(open).filter(|d| d.task.is_none_or(|t| !asked.contains(&t))) {
        d.state = DecisionState::Withdrawn;
        d.answered_ms = Some(now);
        d.revision += 1;
    }
}

/// At a limit nothing that costs is begun.
fn may_write(state: &State) -> bool {
    !state.paused && limits::stop(state).is_none()
}

/// What the factory did on the way may have been taken back in Repositories.
fn show_kept(c: &mut Change<'_>) {
    let undone: BTreeSet<&str> = c.state.notices.iter().filter(|n| n.undone).map(|n| n.id.as_str()).collect();
    for t in c.state.tasks.values_mut() {
        for kept in t.brief.iter_mut().flat_map(|b| &mut b.kept) {
            let now = undone.contains(kept.id.as_str());
            if kept.undone != now {
                kept.undone = now;
                c.tasks.insert(t.card.id);
            }
        }
    }
}

/// It could not be written, for the last time.
pub(super) fn failed(c: &mut Change<'_>, id: u32, why: &str) {
    c.state.book.no_brief.remove(&id);
    let Some(brief) = c.state.tasks.get_mut(&id).and_then(|t| t.brief.as_mut()) else { return };
    if brief.state != BriefState::Reading {
        return;
    }
    brief.state = BriefState::Failed;
    brief.trouble = Some(why.trim().to_owned()).filter(|w| !w.is_empty());
    brief.revision += 1;
    c.touch(id);
}

/// The host is through. The brief came before this, or there is none.
pub(super) fn ended(c: &mut Change<'_>, id: u32) {
    let reads = |t: &TaskRecord| t.brief.as_ref().is_some_and(|b| b.state == BriefState::Reading) && !t.is_aside();
    if !c.state.tasks.get(&id).is_some_and(reads) {
        c.state.book.no_brief.remove(&id);
        return;
    }
    let times = c.state.book.no_brief.entry(id).or_default();
    *times += 1;
    if *times >= TRIES {
        failed(c, id, "The Architect gave no usable brief twice.");
    } else if may_write(c.state) {
        c.effect(Some(id), EffectKind::WriteBrief);
    }
}

// ---------------------------------------------------------------------------------------------
// The question

/// Whether nothing is open in it but the person's yes.
fn is_ready(brief: &Brief) -> bool {
    brief.changes().next().is_some()
        && open_things(brief).is_empty()
        && brief.questions.iter().all(|q| q.answer.is_some())
}

/// The names of what the change depends on and nobody could read or find.
fn open_things(brief: &Brief) -> Vec<&str> {
    let of = |verdict| brief.open_rows(verdict).map(|r| r.name.as_str());
    of(Verdict::Unread).chain(of(Verdict::NoOwner)).collect()
}

/// Puts the brief that waits to the person, or brings the question up to date.
pub(super) fn ask(c: &mut Change<'_>, id: u32) {
    let Some(t) = c.state.tasks.get(&id) else { return };
    let Some(brief) = &t.brief else { return };
    let (question, why, options) = words(brief, &outside::called(t));
    c.state.book.unplaced.insert(id);
    let known = question_id(id);
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == known && d.state == DecisionState::Waiting) {
        if d.question != question || d.why != why || d.options != options {
            (d.question, d.why, d.options) = (question, why, options);
            // An answer to what was asked before does not count.
            d.revision += 1;
        }
        return;
    }
    let mut d = decide::blank(DecisionKind::Brief, Some(id), question);
    d.id = known;
    d.why = why;
    d.options = options;
    d.blocks = vec![id];
    // The receipt names what was asked for, not this.
    let made = c.made.take();
    decide::ask_anew(c, d);
    c.made = made;
}

fn words(brief: &Brief, called: &str) -> (String, Option<String>, Vec<DecisionOption>) {
    if brief.state == BriefState::Failed {
        return (
            format!("The Architect could not place {called}."),
            brief.trouble.clone(),
            vec![
                decide::option(AGAIN, "Try Again", "The Architect is asked once more.", true),
                decide::option(decide::OPEN, "Choose Its Repository", "You say where it belongs.", false),
            ],
        );
    }
    let changes: Vec<&str> = brief.changes().map(|r| r.name.as_str()).collect();
    let things = open_things(brief);
    let questions = brief.questions.iter().filter(|q| q.answer.is_none()).count();
    let question = match (things.len(), questions, &changes[..]) {
        (1, _, _) => "One thing is open in its brief".to_owned(),
        (n @ 2.., _, _) => format!("{} things are open in its brief", number_word(n, true)),
        (_, 1, _) => "One question is open in its brief".to_owned(),
        (_, n @ 2.., _) => format!("{} questions are open in its brief", number_word(n, true)),
        (_, _, []) => "Its brief names no repository that changes. Which one is it?".to_owned(),
        (_, _, [one]) => format!("Only {one} changes. Is the brief right?"),
        (_, _, more) => format!("{} repositories change. Is the brief right?", number_word(more.len(), true)),
    };
    let open = decide::option(decide::OPEN, "Open the Brief", "It decides nothing yet.", false);
    let options = if is_ready(brief) {
        let (label, detail) = match &changes[..] {
            [one] => (format!("Approve, Start in {one}"), "Nothing starts before."),
            more => (format!("Approve, Make {} Sub-tasks", more.len()), "In Jira, as you. Nothing starts before."),
        };
        vec![decide::option(APPROVE, &label, detail, true), open]
    } else {
        vec![open, decide::option(AGAIN, "Plan It Again", "The Architect writes another one.", false)]
    };
    (question, why_it_waits(brief), options)
}

fn row_name<'a>(brief: &'a Brief, id: &'a str) -> &'a str {
    brief.rows.iter().find(|r| r.repository == id).map_or(id, |r| r.name.as_str())
}

fn why_it_waits(brief: &Brief) -> Option<String> {
    let mut out = Vec::new();
    let (first, then): (Vec<_>, Vec<_>) = brief.steps.iter().partition(|s| s.after.is_empty());
    if brief.landing == LandingWay::InOrder && !first.is_empty() && !then.is_empty() {
        let names = |steps: Vec<&crate::brief::BriefStep>| {
            listed(&steps.iter().map(|s| row_name(brief, &s.repository)).collect::<Vec<_>>())
        };
        out.push(format!("{} first, then {}.", names(first), names(then)));
    }
    let unread = |needed: bool| {
        let of = |r: &&BriefRow| r.verdict == Verdict::Unread && !r.without && r.needed == needed;
        brief.rows.iter().filter(of).map(|r| r.name.as_str()).collect::<Vec<_>>()
    };
    let (needed, others) = (unread(true), unread(false));
    if !needed.is_empty() {
        out.push(format!("{} could not be read.", listed(&needed)));
    }
    if !others.is_empty() {
        out.push(format!("{} could not be read; nothing depends on it.", listed(&others)));
    }
    let nobodys: Vec<&str> = brief.open_rows(Verdict::NoOwner).map(|r| r.name.as_str()).collect();
    if !nobodys.is_empty() {
        out.push(format!("Nobody is known to own {}.", listed(&nobodys)));
    }
    if out.is_empty() { brief.why.clone() } else { Some(out.join(" ")) }
}

/// Records the answer to the question, however it was given. The message it left.
fn answer(c: &mut Change<'_>, id: u32, chosen: &str, text: &str) {
    let (known, now) = (question_id(id), c.now_ms);
    let asked = c.state.decisions.iter_mut().find(|d| d.id == known && d.state == DecisionState::Waiting);
    let was_asked = asked.is_some();
    if let Some(d) = asked {
        d.state = DecisionState::Answered;
        d.answer = Some(chosen.into());
        d.answered_ms = Some(now);
        d.revision += 1;
    }
    let message = talk::say(c, Some(id), MessageKind::Decision, "You", text);
    if let Some(m) = c.state.message_mut(&message).filter(|_| was_asked) {
        m.decision = Some(known);
    }
    c.message = Some(message);
}

/// The person answered the question itself.
pub(super) fn decided(c: &mut Change<'_>, d: &Decision, chosen: &str, note: Option<&str>) -> IdeResult<()> {
    let id = d.task.ok_or_else(|| IdeError::internal("the question names no task"))?;
    let now = brief(c.state, id)?;
    match chosen {
        APPROVE => {
            let (landing, revision) = (now.landing, now.revision);
            approve(c, id, landing, BTreeMap::new(), revision)
        }
        AGAIN => {
            answer(c, id, AGAIN, note.unwrap_or("Plan it again."));
            read(c, id);
            Ok(())
        }
        decide::OPEN => {
            c.next = Some("Its page shows the brief. Nothing is decided yet.".into());
            Ok(())
        }
        // In their own words, which the Architect finds in the conversation of the task.
        own => {
            answer(c, id, own, note.unwrap_or_default());
            read(c, id);
            Ok(())
        }
    }
}

// ---------------------------------------------------------------------------------------------
// What the cards say

/// The holds of the tasks whose brief is open, as they were before [`work::show_holds`].
pub(super) fn holds(c: &Change<'_>) -> BTreeMap<u32, (Option<TaskHold>, bool)> {
    let open = |t: &&TaskRecord| {
        t.card.state == TaskState::Planned && !t.is_aside() && t.brief.as_ref().is_some_and(Brief::is_open)
    };
    let of = |t: &TaskRecord| (t.card.id, (t.card.hold.clone(), c.tasks.contains(&t.card.id)));
    c.state.tasks.values().filter(open).map(of).collect()
}

/// A task without a repository says why it has none.
pub(super) fn show_holds(c: &mut Change<'_>, before: BTreeMap<u32, (Option<TaskHold>, bool)>) {
    let now = c.now_ms;
    let stop = if c.state.paused {
        Some((HoldReason::Paused, "The factory is paused.".to_owned()))
    } else {
        limits::stop(c.state)
    };
    for (id, (was, touched)) in before {
        let asked = c.state.waiting().find(|d| d.kind == DecisionKind::Brief && d.task == Some(id));
        let asked = asked.map(|d| format!("Waits for your answer: {}", d.question));
        let Some(t) = c.state.tasks.get_mut(&id) else { continue };
        let hold = match t.brief.as_ref().map(|b| b.state) {
            Some(BriefState::Reading) => {
                stop.clone().or_else(|| Some((HoldReason::Repository, "The Architect is placing it.".into())))
            }
            Some(BriefState::Waits) => asked.map(|text| (HoldReason::Decision, text)),
            _ => None,
        };
        // Else "Choose the repository of …" stands.
        let hold = hold.or_else(|| t.card.hold.take().map(|h| (h.reason, h.text)));
        t.card.hold.clone_from(&was);
        work::set_hold(t, now, hold);
        if t.card.hold != was {
            c.tasks.insert(id);
        } else if !touched {
            c.tasks.remove(&id);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The Architect's answer

/// [`FactoryAction::WriteBrief`]. The host has looked up every line in it.
pub(super) fn write(c: &mut Change<'_>, id: u32, new: NewBrief) -> IdeResult<()> {
    c.task = Some(id);
    let old = brief(c.state, id)?.clone();
    let t = work::get(c.state, id)?;
    let called = outside::called(t);
    if old.state != BriefState::Reading {
        return Err(work::stale(format!("Nobody asks for the brief of {called} any more.")));
    }
    check(c.state, t, &new.rows)?;
    let mut brief = Brief {
        state: BriefState::Waits,
        rows: new.rows,
        questions: new.questions,
        landing: new.landing,
        steps: new.steps,
        why: new.why,
        kept: Vec::new(),
        read: new.read,
        took_ms: if new.took_ms > 0.0 { new.took_ms } else { (c.now_ms - old.at_ms).max(0.0) },
        at_ms: c.now_ms,
        approved_ms: None,
        trouble: None,
        revision: old.revision + 1,
    };
    keep_what_was_said(&old, &mut brief, &t.ruled_out);
    order(&mut brief);
    let on_the_way = |n: &&crate::network::NetworkChange| {
        matches!(n.kind, NetworkChangeKind::New | NetworkChangeKind::Learned)
            && !n.undone
            && n.at_ms >= old.at_ms
            && brief.rows.iter().any(|r| r.repository == n.repository)
    };
    let kept = |n: &crate::network::NetworkChange| BriefKept { id: n.id.clone(), text: n.text.clone(), undone: false };
    brief.kept = c.state.notices.iter().filter(on_the_way).map(kept).collect();

    let starts = match &crate::brief::decide(c.state, &brief)[..] {
        [] | [WhyWaits::FirstWork(_)] => brief.changes().next().map(|r| r.repository.clone()),
        _ => None,
    };
    if starts.is_some() {
        brief.state = BriefState::Started;
    }
    say_parts(&work::get(c.state, id)?.card.title, &mut brief);
    work::get_mut(c.state, id)?.brief = Some(brief);
    c.state.book.no_brief.remove(&id);
    if let Some(repository) = starts {
        repositories::choose(c, id, &repository)?;
        let (by, name) = (c.author(), name_of(c.state, &repository));
        c.message = Some(talk::say(c, Some(id), MessageKind::Change, &by, &format!("Placed in {name}.")));
    }
    c.touch(id);
    Ok(())
}

fn check(state: &State, t: &TaskRecord, rows: &[BriefRow]) -> IdeResult<()> {
    if rows.is_empty() {
        return Err(IdeError::invalid("The brief names no repository."));
    }
    let mut seen = BTreeSet::new();
    for row in rows {
        let id = &row.repository;
        if id.trim().is_empty() || !seen.insert(id) {
            return Err(IdeError::invalid(format!("The brief names “{id}” twice, or not at all.")));
        }
        if row.verdict != Verdict::NoOwner && !is_known(state, id) {
            return Err(IdeError::invalid(format!("The factory knows no repository {id}.")));
        }
        if row.verdict == Verdict::Changes {
            may_change(state, id)?;
            if t.ruled_out.contains(id) {
                let (called, name) = (outside::called(t), name_of(state, id));
                return Err(IdeError::invalid(format!("The person said that {called} does not belong in {name}.")));
            }
        }
    }
    Ok(())
}

/// What the person said in the brief before counts in the new one.
fn keep_what_was_said(old: &Brief, new: &mut Brief, ruled_out: &BTreeSet<RepositoryId>) {
    for was in &old.rows {
        let gone = was.verdict == Verdict::Changes && ruled_out.contains(&was.repository);
        let now = new.rows.iter_mut().find(|r| r.repository == was.repository);
        match now {
            Some(row) if was.by_you && !gone => {
                (row.verdict, row.by_you, row.without) = (was.verdict, true, was.without);
                row.title = row.title.take().or_else(|| was.title.clone());
                row.goal = row.goal.take().or_else(|| was.goal.clone());
            }
            Some(row) if was.without && matches!(row.verdict, Verdict::Unread | Verdict::NoOwner) => {
                row.without = true;
            }
            None if was.by_you && !gone => new.rows.push(was.clone()),
            _ => {}
        }
    }
    for q in new.questions.iter_mut().filter(|q| q.answer.is_none()) {
        let was = old.questions.iter().find(|o| o.text == q.text).and_then(|o| o.answered());
        // The ids of the options may be others now.
        q.answer =
            was.map(|said| q.options.iter().find(|o| o.label == said).map_or(said, |o| o.id.as_str()).to_owned());
    }
}

/// Each repository that changes becomes a part with a title and a goal, which its sub-task says too. The
/// person reads them before they approve, so what is missing is there now and not only when it is made.
fn say_parts(title: &str, brief: &mut Brief) {
    if brief.changes().count() < 2 {
        return;
    }
    let is_empty = |t: &Option<String>| t.as_deref().is_none_or(|t| t.trim().is_empty());
    for row in brief.rows.iter_mut().filter(|r| r.verdict == Verdict::Changes) {
        if is_empty(&row.title) {
            row.title = Some(format!("{title}: {}", row.name));
        }
        if is_empty(&row.goal) {
            row.goal = Some(row.text.trim().to_owned());
        }
    }
}

/// Steps for what changes now. An order that goes round in a circle is none.
fn order(brief: &mut Brief) {
    brief.put_steps_in_line();
    if brief.goes_round() {
        brief.steps.iter_mut().for_each(|s| s.after.clear());
    }
}

// ---------------------------------------------------------------------------------------------
// The person's corrections and their yes

/// [`FactoryAction::ChangeBrief`]. It waits until they approve it.
pub(super) fn change(
    c: &mut Change<'_>,
    id: u32,
    repository: &str,
    change: BriefChange,
    revision: u32,
) -> IdeResult<()> {
    c.task = Some(id);
    let mut brief = waiting(c.state, id, revision)?;
    let at = brief.rows.iter().position(|r| r.repository == repository);
    let row = at.ok_or_else(|| IdeError::not_found(format!("The brief says nothing of {repository}.")));
    let is_open = |r: &BriefRow| matches!(r.verdict, Verdict::Unread | Verdict::NoOwner);
    let not_open = || IdeError::invalid(format!("Nothing is open about {repository}."));
    match change {
        BriefChange::Verdict { verdict } => {
            let at = row?;
            if matches!(verdict, Verdict::Unread | Verdict::NoOwner) {
                return Err(IdeError::invalid("The Architect finds that out. Choose another word."));
            }
            if brief.rows[at].verdict == Verdict::NoOwner {
                return Err(IdeError::invalid(format!("Say first whose {} is.", brief.rows[at].name)));
            }
            if verdict == Verdict::Changes {
                may_change(c.state, repository)?;
                let t = work::get(c.state, id)?;
                let (title, goal) = (t.card.title.clone(), t.goal.clone());
                brief.rows[at].title.get_or_insert(title);
                brief.rows[at].goal.get_or_insert(goal);
            }
            let row = &mut brief.rows[at];
            (row.verdict, row.by_you, row.without) = (verdict, true, false);
        }
        BriefChange::Owner { repository: owner } => {
            let at = row?;
            if brief.rows[at].verdict != Verdict::NoOwner {
                return Err(not_open());
            }
            if !is_known(c.state, &owner) {
                return Err(IdeError::not_found(format!("The factory knows no repository {owner}")));
            }
            match brief.rows.iter().position(|r| r.repository == owner) {
                Some(there) => {
                    let of_it = brief.rows[at].clone();
                    let row = &mut brief.rows[there];
                    if row.verdict == Verdict::NotAffected {
                        (row.verdict, row.text) = (Verdict::Affected, of_it.text);
                    }
                    row.by_you = true;
                    row.evidence.extend(of_it.evidence);
                    brief.rows.remove(at);
                }
                None => {
                    let name = name_of(c.state, &owner);
                    let row = &mut brief.rows[at];
                    (row.repository, row.name, row.verdict) = (owner, name, Verdict::Affected);
                    (row.by_you, row.without) = (true, false);
                }
            }
        }
        BriefChange::Nobody => {
            let row = &mut brief.rows[row?];
            if row.verdict != Verdict::NoOwner {
                return Err(not_open());
            }
            (row.verdict, row.needed, row.by_you) = (Verdict::NotAffected, false, true);
        }
        BriefChange::Without => {
            let row = &mut brief.rows[row?];
            if !is_open(row) {
                return Err(not_open());
            }
            row.without = true;
        }
        BriefChange::Add => {
            if at.is_some() {
                return Err(IdeError::invalid(format!("{} is in the brief already.", name_of(c.state, repository))));
            }
            if !is_known(c.state, repository) {
                return Err(IdeError::not_found(format!("The factory knows no repository {repository}")));
            }
            brief.rows.push(added(c.state, repository, Verdict::Affected));
        }
        BriefChange::TakeOut => {
            brief.rows.remove(row?);
        }
    }
    order(&mut brief);
    say_parts(&work::get(c.state, id)?.card.title, &mut brief);
    brief.revision += 1;
    *brief_mut(c.state, id)? = brief;
    c.touch(id);
    Ok(())
}

fn added(state: &State, repository: &str, verdict: Verdict) -> BriefRow {
    BriefRow {
        repository: repository.to_owned(),
        name: name_of(state, repository),
        verdict,
        text: "Added by you".into(),
        title: None,
        goal: None,
        evidence: Vec::new(),
        needed: false,
        without: false,
        by_you: true,
    }
}

/// [`FactoryAction::ApproveBrief`]: with one repository the ticket itself starts there, with several each
/// gets a part.
pub(super) fn approve(
    c: &mut Change<'_>,
    id: u32,
    landing: LandingWay,
    answers: BTreeMap<String, String>,
    revision: u32,
) -> IdeResult<()> {
    c.task = Some(id);
    let mut brief = waiting(c.state, id, revision)?;
    for q in &mut brief.questions {
        if let Some(said) = answers.get(&q.id).map(|a| a.trim()).filter(|a| !a.is_empty()) {
            q.answer = Some(said.to_owned());
        }
    }
    if let Some(q) = brief.questions.iter().find(|q| q.answer.is_none()) {
        return Err(IdeError::invalid(format!("Answer this first: {}", q.text)));
    }
    let things = open_things(&brief);
    if !things.is_empty() {
        return Err(IdeError::invalid(format!("First settle what is open: {}.", listed(&things))));
    }
    let changes: Vec<RepositoryId> = brief.changes().map(|r| r.repository.clone()).collect();
    if changes.is_empty() {
        return Err(IdeError::invalid("Say first which repository changes."));
    }
    for repository in &changes {
        may_change(c.state, repository)?;
    }
    brief.landing = landing;
    order(&mut brief);
    brief.state = BriefState::Approved;
    brief.approved_ms = Some(c.now_ms);
    brief.revision += 1;
    let t = work::get_mut(c.state, id)?;
    t.brief = Some(brief);
    for repository in &changes {
        t.ruled_out.remove(repository);
    }
    let text = match &changes[..] {
        [one] => {
            let t = work::get(c.state, id)?;
            let goes = t.repository().unwrap_or(HOME) != one && !t.candidates.is_empty();
            if goes {
                // Work on it was handed over before: only what moves a task takes it along.
                moved::move_task(c, id, one)?;
            } else {
                repositories::choose(c, id, one)?;
            }
            format!("Approved the brief. The work is in {}.", name_of(c.state, one))
        }
        more => {
            c.state.book.unplaced.remove(&id);
            parts::split(c, id)?;
            format!("Approved the brief: {} sub-tasks.", more.len())
        }
    };
    c.task = Some(id);
    answer(c, id, APPROVE, &text);
    c.touch(id);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Planned again

/// [`FactoryAction::PlanAgain`]. Without a repository to leave out, an approval is only taken back: the
/// brief waits as it was. Else the Architect writes another one. What was written stays in its folder.
pub(super) fn again(c: &mut Change<'_>, id: u32, not: Option<RepositoryId>) -> IdeResult<()> {
    c.task = Some(id);
    let was = brief(c.state, id)?.state;
    let t = work::get(c.state, id)?;
    let called = outside::called(t);
    let committed = !t.candidates.is_empty()
        || t.sheet.is_some()
        || t.card.pull_request.is_some()
        || t.landing.is_some()
        || commits::held_back(t);
    if committed {
        let name = c.state.repository_name(t.repository());
        return Err(IdeError::invalid(format!("Something was committed for {called} already, so it stays in {name}.")));
    }
    let (begun, has_parts) = (t.started_ms.is_some() || t.lease.is_some(), !t.parts.is_empty());
    if has_parts {
        take_parts_away(c, id)?;
        c.state.book.unplaced.insert(id);
    } else {
        if begun && !work::only_given(c, id) {
            decide::withdraw(c, id, |_| true);
            moved::leave(c, id)?;
            limits::settle(c, id, false);
        }
        repositories::unplace(c, id)?;
    }
    if let Some(not) = &not {
        work::get_mut(c.state, id)?.ruled_out.insert(not.clone());
        let text = format!("Not in {}.", name_of(c.state, not));
        c.message = Some(talk::say(c, Some(id), MessageKind::Change, "You", &text));
    }
    if was == BriefState::Approved && not.is_none() {
        return open_again(c, id);
    }
    if was != BriefState::Reading || not.is_some() {
        read(c, id);
    }
    Ok(())
}

/// The approval is taken back before anybody began on a part. The parts are set aside, not deleted, and
/// the sub-tasks that were made for them go from Jira.
fn take_parts_away(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let t = work::get(c.state, id)?;
    let (called, all) = (outside::called(t), t.parts.clone());
    let begun = |part: &u32| {
        let t = c.state.tasks.get(part)?;
        let begun = t.card.state != TaskState::Planned || t.started_ms.is_some();
        Some(begun && !t.is_aside() && !work::only_given(c, *part))
    };
    if all.iter().any(|part| begun(part).unwrap_or(false)) {
        return Err(IdeError::invalid(format!("{called} is worked on in its sub-tasks.")));
    }
    for part in all {
        if !c.state.tasks.contains_key(&part) {
            continue;
        }
        if work::only_given(c, part) {
            work::not_given(c, part, "The brief is open again")?;
        }
        c.drop_pending(Some(part), |k| matches!(k, EffectKind::MakeSubTask));
        work::set_aside(c, part, &format!("The brief of {called} is open again."))?;
        // Jira may have made one without anybody hearing of it: the host looks, so that it goes too.
        if c.state.book.sub_task_tries.contains_key(&part) {
            super::parts::ask_sub_task(c, part);
        }
        if let Some(key) = c.state.book.sub_tasks.get(&part).cloned() {
            drop_sub_task(c, part, key);
        }
    }
    let now = c.now_ms;
    let t = work::get_mut(c.state, id)?;
    t.parts.clear();
    t.card.parts = None;
    // A part that was only given to a Builder had made it one that is built.
    t.card.line.clear();
    (t.started_ms, t.done_ms, t.checks_locked) = (None, None, false);
    work::enter(t, TaskState::Planned, now);
    c.task = Some(id);
    Ok(())
}

fn drop_sub_task(c: &mut Change<'_>, part: u32, key: String) {
    if !c.pending(Some(part), |k| matches!(k, EffectKind::DropSubTask { .. })) {
        c.effect(Some(part), EffectKind::DropSubTask { key });
    }
}

/// The host made the sub-task of a part. When the approval was taken back meanwhile, it goes again. One
/// the record knows no request for was only linked: it is never deleted.
pub(super) fn sub_task_made(c: &mut Change<'_>, part: u32, key: &str) {
    let asked = c.state.book.sub_task_tries.remove(&part);
    if asked.is_none_or(|t| t.known.contains(key)) {
        return;
    }
    c.state.book.sub_tasks.insert(part, key.to_owned());
    let parent = c.state.tasks.get(&part).and_then(|t| t.card.part_of).and_then(|id| c.state.tasks.get(&id));
    if parent.is_some_and(|t| !t.parts.contains(&part)) {
        drop_sub_task(c, part, key.to_owned());
    }
}

/// The sub-task is still there: the person hears why, at the ticket it belonged to, and closes it.
pub(super) fn not_dropped(c: &mut Change<'_>, part: u32, why: &str) {
    c.state.book.sub_tasks.remove(&part);
    let about = c.state.tasks.get(&part).and_then(|t| t.card.part_of).unwrap_or(part);
    talk::say(c, Some(about), MessageKind::Notice, "Factory", why);
}

/// The sub-task of a part is gone from Jira.
pub(super) fn dropped(c: &mut Change<'_>, part: u32, key: &str) {
    c.state.book.sub_tasks.remove(&part);
    let Some(t) = c.state.tasks.get_mut(&part) else { return };
    if t.ticket.as_ref().is_some_and(|k| k.key == key) {
        t.ticket = None;
        t.card.ticket = None;
    }
    if t.card.external.as_ref().is_some_and(|e| e.label == key) {
        t.card.external = None;
    }
    c.touch(part);
}

// ---------------------------------------------------------------------------------------------
// The repository chosen by hand

/// Where a ticket belongs is said by its brief or by the person.
pub(super) fn may_choose(c: &Change<'_>, id: u32) -> IdeResult<()> {
    let t = work::get(c.state, id)?;
    if c.is_lead() && t.brief.as_ref().is_some_and(Brief::is_open) {
        return Err(denied(format!(
            "The brief says where {} belongs, or the person does. Leave it.",
            outside::called(t)
        )));
    }
    Ok(())
}

/// The person chose the repository of a task: that is what its brief says from now on.
pub(super) fn chosen(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let t = work::get(c.state, id)?;
    let at = t.repository().unwrap_or(HOME).to_owned();
    let row = added(c.state, &at, Verdict::Changes);
    let t = work::get_mut(c.state, id)?;
    t.ruled_out.remove(&at);
    let Some(mut brief) = t.brief.take() else { return Ok(()) };
    c.touch(id);
    if brief.rows.is_empty() {
        c.drop_pending(Some(id), is_writing);
        return Ok(());
    }
    for r in brief.rows.iter_mut().filter(|r| r.repository != at && r.verdict == Verdict::Changes) {
        (r.verdict, r.by_you) = (Verdict::Affected, true);
    }
    match brief.rows.iter_mut().find(|r| r.repository == at) {
        Some(r) if r.verdict == Verdict::Changes => {}
        Some(r) => (r.verdict, r.by_you, r.without) = (Verdict::Changes, true, false),
        None => brief.rows.insert(0, row),
    }
    order(&mut brief);
    brief.state = BriefState::Approved;
    brief.approved_ms = Some(now);
    brief.trouble = None;
    brief.revision += 1;
    work::get_mut(c.state, id)?.brief = Some(brief);
    Ok(())
}

/// The task is in no repository again: its brief waits as it was.
pub(super) fn open_again(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let Some(brief) = work::get_mut(c.state, id)?.brief.as_mut().filter(|b| !b.is_open()) else { return Ok(()) };
    brief.state = BriefState::Waits;
    brief.approved_ms = None;
    brief.revision += 1;
    c.touch(id);
    Ok(())
}

/// The person said that tasks are not in `repository`: those that came out of it by that are planned
/// again without it. One the Lead made has no brief, and the person chooses.
pub(super) fn refused(c: &mut Change<'_>, repository: &str, before: &BTreeSet<u32>) -> IdeResult<()> {
    let out: Vec<u32> = c.state.book.unplaced.difference(before).copied().collect();
    for id in out {
        let asks = can_ask(c.state) && c.state.book.handed.contains_key(&id);
        let t = work::get_mut(c.state, id)?;
        t.ruled_out.insert(repository.to_owned());
        if t.brief.is_some() || asks {
            read(c, id);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
