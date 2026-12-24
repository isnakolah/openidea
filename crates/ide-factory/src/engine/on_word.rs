//! What is done because the person said so: tasks closed without proof, and tickets moved in Jira.
//! And what is done because somebody else merged it: [`merged_outside`].
//!
//! Neither is the Lead's to decide. It names the message in which the person asked for it, and
//! [`order`] takes only one they wrote themselves and that the Lead is answering right now. What
//! another member, a ticket, a comment or a file says never gets this far. The person's words stay on the
//! record, and each of it can be undone.

use super::view::listed;
use super::work::{self, enter};
use super::{Undo, access, decide, goal, limits, mirror, talk, team, worked};
use crate::change::Change;
use crate::model::*;
use crate::policy::denied;
use crate::state::{Actor, ClosedFrom, EffectKind, State, TaskRecord};
use ide_core::{IdeError, IdeResult};

/// The Lead may answer first and act right after it.
const JUST_ANSWERED_MS: f64 = 10.0 * super::MINUTE;
/// Of a long message, what the record shows.
const WORDS: usize = 300;

/// The person's words in `message`, when `lead` may act on them now.
pub fn order(state: &State, lead: &str, message: &str, now: f64) -> IdeResult<AskedFor> {
    let m = state.message(message.trim()).ok_or_else(|| {
        IdeError::not_found("There is no such message. Name the one in which the person asked for this.")
    })?;
    // An option they pressed was worded by somebody else, and a question about the standup, an overview
    // or something in Health changes nothing.
    let answer = m.decision.as_deref().and_then(|id| state.decisions.iter().find(|d| d.id == id));
    let wrote = match m.kind {
        MessageKind::Text | MessageKind::Handoff | MessageKind::Question => true,
        MessageKind::Decision => answer.and_then(|d| d.answer.as_deref()).is_some_and(decide::in_words),
        _ => false,
    };
    let asks = talk::only_asks(m) || state.book.standups.asked(&m.id).is_some();
    if m.author != "You" || !wrote || m.text.trim().is_empty() || asks {
        return Err(denied(
            "This is done only when the person asks for it in their own words, and that message is not one they wrote. \
             Leave it, or ask them.",
        ));
    }
    let open = m.deliveries.iter().filter(|d| d.member.as_deref() == Some(lead)).any(|d| match d.state {
        DeliveryState::Answered => now - d.at_ms <= JUST_ANSWERED_MS,
        state => talk::is_open(state),
    });
    if !open {
        return Err(denied(
            "That message is not what you are answering now. Ask the person whether they still want it, and name what \
             they answer.",
        ));
    }
    let mut words: String = m.text.trim().chars().take(WORDS).collect();
    if m.text.trim().chars().nth(WORDS).is_some() {
        words.push('…');
    }
    Ok(AskedFor { message: m.id.clone(), words })
}

/// Whose word it is done on: `None` when the person does it themselves.
fn asked(c: &Change<'_>, message: Option<&str>) -> IdeResult<Option<AskedFor>> {
    match c.actor {
        Actor::Person => Ok(None),
        Actor::Member { name, .. } if c.is_lead() => {
            let message = message.map(str::trim).filter(|m| !m.is_empty()).ok_or_else(|| {
                denied("Only the person decides this. Name in `message` the one in which they asked for it.")
            })?;
            order(c.state, name, message, c.now_ms).map(Some)
        }
        _ => Err(denied("Only the person decides this.")),
    }
}

fn distinct(tasks: &[u32]) -> IdeResult<Vec<u32>> {
    let mut out: Vec<u32> = Vec::new();
    for id in tasks {
        if !out.contains(id) {
            out.push(*id);
        }
    }
    if out.is_empty() { Err(IdeError::invalid("Name the tasks")) } else { Ok(out) }
}

/// "#4, #5 and #7".
fn numbers(tasks: &[u32]) -> String {
    listed(&tasks.iter().map(|id| format!("#{id}")).collect::<Vec<_>>())
}

// ---------------------------------------------------------------------------------------------
// Tasks

/// Closes each of them, or says why not. What can be closed is closed.
pub(super) fn mark_done(c: &mut Change<'_>, tasks: &[u32], message: Option<&str>) -> IdeResult<()> {
    let asked = asked(c, message)?;
    let (mut done, mut left, mut not) = (Vec::new(), Vec::new(), Vec::new());
    for id in distinct(tasks)? {
        match close(c, id, asked.as_ref(), None) {
            Ok(rest) => {
                done.push(id);
                left.extend(rest);
            }
            Err(e) => not.push(e.message),
        }
    }
    if done.is_empty() {
        return Err(IdeError::invalid(not.join(" ")));
    }
    let are = if done.len() == 1 { "is" } else { "are" };
    let mut next =
        format!("{} {are} done on the person's word. Nothing was merged and no check passed by it.", numbers(&done));
    for text in left.iter().chain(&not) {
        next.push(' ');
        next.push_str(text);
    }
    c.task = done.first().copied();
    c.next = Some(next);
    Ok(())
}

/// What the task leaves behind that is not part of the product.
fn left_over(task: &TaskRecord) -> Option<String> {
    let id = task.card.id;
    if task.finds {
        return None;
    }
    if let Some(pr) = task.card.pull_request.as_ref().filter(|p| p.state == PullRequestState::Open) {
        return Some(format!("Pull request {} of #{id} stays open.", pr.id));
    }
    let built = task.candidate().is_some_and(|k| k.state != CandidateState::Integrated && k.files > 0);
    let begun = task.candidates.is_empty() && task.started_ms.is_some();
    (built || begun).then(|| format!("What was built for #{id} is not merged: it stays on its branch."))
}

/// Closes one task. Refuses before it changes anything.
pub(super) fn close(
    c: &mut Change<'_>,
    id: u32,
    asked: Option<&AskedFor>,
    merged: Option<&str>,
) -> IdeResult<Option<String>> {
    let task = work::get(c.state, id)?;
    if task.is_review() {
        return Err(IdeError::invalid(format!("#{id} is the person's review of a pull request and ends there.")));
    }
    if let Some(mirror) = &task.card.mirror {
        return Err(IdeError::invalid(format!(
            "{} is a Jira ticket: it is done here when it is done in Jira, so move it there.",
            mirror.key
        )));
    }
    if task.trial {
        return Err(IdeError::invalid(format!("#{id} is the factory's own look at the product, not work to close.")));
    }
    if task.card.state == TaskState::Done {
        return Err(IdeError::invalid(format!("#{id} is done already.")));
    }
    let left = left_over(task);
    work::stop_merge(c, id)?;
    let goes_out = |k: &EffectKind| matches!(k, EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. });
    c.drop_pending(Some(id), goes_out);
    if c.pending(Some(id), goes_out) {
        return Err(IdeError::unavailable(format!("#{id} is on its way to its pull request. Try again in a minute.")));
    }

    let now = c.now_ms;
    let task = work::get(c.state, id)?;
    let from = ClosedFrom {
        state: task.card.state,
        hold: task.card.hold.clone(),
        since_ms: task.card.since_ms,
        people: task.card.people.clone(),
        line: task.card.line.clone(),
    };
    let people = work::people_of(c.state, id);
    work::release(c, id);
    work::close_requests(c, id, "The task is done");
    decide::withdraw(c, id, |_| true);
    limits::settle(c, id, false);
    team::usual_model_again(c, id);
    access::end_task(c, id);
    c.state.book.trouble.remove(&id);
    c.state.book.stuck.remove(&id);
    c.state.book.no_fault.remove(&id);

    let change = match asked {
        // What the person does themselves, or somebody outside, needs no record of the Lead's.
        None => {
            let said = merged
                .map(|pr| format!("Pull request {} was merged outside the factory", pr.trim_start_matches(['#', '!'])));
            let said = said.as_deref().unwrap_or("Marked done by you");
            talk::say(c, Some(id), MessageKind::Notice, "Factory", said);
            None
        }
        Some(asked) => {
            let what = format!("#{id} marked done by you, through the Lead");
            let change = decide::did(c, Some(id), &what, "", None, Some(Undo::Closed { task: id }));
            as_asked(c, &change, asked, None);
            Some(change)
        }
    };
    let task = work::get_mut(c.state, id)?;
    enter(task, TaskState::Done, now);
    task.card.hold = None;
    task.card.line = String::new();
    task.card.people = people;
    task.card.closed = Some(ClosedOnWord { at_ms: now, asked: asked.cloned(), change, merged: merged.map(Into::into) });
    task.closed_from = Some(from);
    c.touch(id);
    Ok(left)
}

/// The pull request the task was found with, when it is merged.
fn merged_pull_request(task: &TaskRecord) -> Option<&str> {
    let external = task.card.external.as_ref().filter(|e| !e.provider.eq_ignore_ascii_case("jira"))?;
    (!task.is_mirror() && external.state.as_deref() == Some("Merged")).then_some(external.label.as_str())
}

/// Closes what somebody merged outside the factory: there is nothing left to build or to land, and
/// no candidate of the team's would ever say so. Work the team is in the middle of goes on.
pub(super) fn merged_outside(c: &mut Change<'_>) {
    let idle = |t: &TaskRecord| {
        let begun = t.lease.is_some() || !t.candidates.is_empty() || t.card.pull_request.is_some();
        t.is_aside() || !begun && !c.pending(Some(t.card.id), |k| matches!(k, EffectKind::StartWork { .. }))
    };
    let found: Vec<(u32, String, bool)> = c
        .state
        .tasks
        .values()
        .filter_map(|t| Some((t, merged_pull_request(t)?)))
        .filter(|(t, pr)| t.merged_seen.as_deref() != Some(pr))
        .filter(|(t, _)| t.card.state == TaskState::Done || idle(t))
        .map(|(t, pr)| (t.card.id, pr.to_owned(), t.card.state == TaskState::Done))
        .collect();
    let mut closed = false;
    for (id, pr, done) in found {
        // Refused while something of it is on its way out: the next change looks again.
        if !done && close(c, id, None, Some(&pr)).is_err() {
            continue;
        }
        closed |= !done;
        if let Ok(task) = work::get_mut(c.state, id) {
            task.merged_seen = Some(pr);
        }
    }
    if closed && c.state.book.closing.is_none() {
        // The board is another one now, also for a Lead that said nothing can be closed.
        goal::goes_further(c);
    }
}

/// The record says it was the person's wish. It needs no words of the Lead's.
fn as_asked(c: &mut Change<'_>, change: &str, asked: &AskedFor, ticket: Option<TicketStep>) {
    c.state.book.unexplained.remove(change);
    if let Some(ch) = c.state.changes.iter_mut().find(|ch| ch.id == change) {
        ch.asked = Some(asked.clone());
        ch.ticket = ticket;
    }
}

pub(super) fn reopen(c: &mut Change<'_>, tasks: &[u32], message: Option<&str>) -> IdeResult<()> {
    asked(c, message)?;
    let (mut open, mut not) = (Vec::new(), Vec::new());
    for id in distinct(tasks)? {
        let change = c.state.tasks.get(&id).and_then(|t| t.card.closed.as_ref()?.change.clone());
        match open_again(c, id) {
            Ok(()) => open.push(id),
            Err(e) => {
                not.push(e.message);
                continue;
            }
        }
        // Its Undo has nothing left to take back.
        if let Some(change) = change {
            c.state.book.undo.remove(&change);
            if let Some(ch) = c.state.changes.iter_mut().find(|ch| ch.id == change) {
                ch.undone = true;
            }
        }
    }
    if open.is_empty() {
        return Err(IdeError::invalid(not.join(" ")));
    }
    let are = if open.len() == 1 { "is" } else { "are" };
    let mut next = format!(
        "{} {are} back where the person had closed {}.",
        numbers(&open),
        if open.len() == 1 { "it" } else { "them" }
    );
    for text in &not {
        next.push(' ');
        next.push_str(text);
    }
    c.task = open.first().copied();
    c.next = Some(next);
    Ok(())
}

/// Puts a task that was closed on the person's word back: aside when it was aside, else where its
/// last result says it belongs.
pub(super) fn open_again(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let task = work::get_mut(c.state, id)?;
    let Some(from) = task.closed_from.take().filter(|_| task.card.closed.is_some()) else {
        return Err(IdeError::invalid(format!("#{id} is not closed on the person's word.")));
    };
    task.card.closed = None;
    task.card.people = from.people;
    task.card.line = from.line;
    enter(task, from.state, now);
    let aside = from.hold.filter(|h| h.reason == HoldReason::SetAside);
    if aside.is_some() {
        task.card.hold = aside;
        task.card.since_ms = from.since_ms;
    }
    // What was said to deliver the goal does not any more.
    goal::goes_further(c);
    if !work::get(c.state, id)?.is_aside() {
        work::go_back_to_work(c, id);
    }
    c.task = Some(id);
    talk::say(c, Some(id), MessageKind::Notice, "Factory", "Reopened");
    c.touch(id);
    Ok(())
}

/// "Marked done by you. Its checks did not run.", "Merged outside the factory. 1 of 2 checks passed."
pub(crate) fn line(task: &TaskRecord) -> String {
    let sum = |state: CheckState| task.checks.iter().filter(|k| k.state == state).count();
    let (all, passed) = (task.checks.len(), sum(CheckState::Passed));
    let how = if task.merged_outside().is_some() { "Merged outside the factory." } else { "Marked done by you." };
    let mut out = how.to_owned();
    if task.card.own.is_some() {
        // Its checks are drafts: the team never had it.
        return out;
    }
    if all > 0 && passed == 0 && sum(CheckState::Failed) == 0 {
        out.push_str(if all == 1 { " Its check did not run." } else { " Its checks did not run." });
    } else if passed < all {
        out.push_str(&format!(
            " {passed} of {} passed.",
            if all == 1 { "1 check".into() } else { format!("{all} checks") }
        ));
    }
    out
}

/// What rests on tasks nobody proved: "#4 and #5, done because you said so".
pub(super) fn among(state: &State, tasks: &[u32]) -> Vec<String> {
    let of = |merged: bool| {
        let is = |t: &TaskRecord| t.is_closed_on_word() && t.merged_outside().is_some() == merged;
        let mut found: Vec<u32> = tasks.iter().copied().filter(|id| state.tasks.get(id).is_some_and(is)).collect();
        found.sort_unstable();
        found.dedup();
        (!found.is_empty()).then(|| numbers(&found))
    };
    let word = of(false).map(|t| format!("{t}, done because you said so"));
    word.into_iter().chain(of(true).map(|t| format!("{t}, merged outside the factory"))).collect()
}

// ---------------------------------------------------------------------------------------------
// Tickets

/// Whether the Lead may move `key` on this order: it is on the board, or the person named it.
pub fn is_meant(state: &State, asked: &AskedFor, key: &str) -> bool {
    let named = |text: &str| {
        let text = text.to_ascii_uppercase();
        text.match_indices(key).any(|(at, _)| {
            let edge = |c: Option<char>| c.is_none_or(|c| !c.is_ascii_alphanumeric());
            edge(text[..at].chars().next_back()) && edge(text[at + key.len()..].chars().next())
        })
    };
    let whole = state.message(&asked.message).is_some_and(|m| named(&m.text));
    whole || worked::card_of(state, key).is_some()
}

/// The Lead moved a ticket in Jira for the person: the board shows it now, and the record says so.
pub fn ticket_moved(
    c: &mut Change<'_>,
    lead: &str,
    asked: &AskedFor,
    from: &str,
    moved: &mirror::MovedTicket,
) -> IdeResult<()> {
    mirror::moved_by(c, moved, TicketMover::Lead)?;
    let (key, to) = (moved.key.as_str(), moved.status.as_str());
    let task = worked::card_of(c.state, key);
    let what = format!("Moved {key} from {from} to {to} in Jira");
    let undo = Undo::Moved { ticket: key.into(), from: from.into(), to: to.into() };
    let change = decide::did_by(c, lead, task, task, &what, "", None, Some(undo));
    let step = TicketStep { key: key.into(), from: from.into(), to: to.into() };
    as_asked(c, &change, asked, Some(step));
    c.made = Some(change);
    Ok(())
}

/// The move `change` made, while it can be undone: the host moves the ticket back before the
/// record says so.
pub fn move_to_undo(state: &State, change: &str) -> Option<TicketStep> {
    state.changes.iter().find(|ch| ch.id == change && !ch.undone)?;
    match state.book.undo.get(change)? {
        Undo::Moved { ticket, from, to } => {
            Some(TicketStep { key: ticket.clone(), from: from.clone(), to: to.clone() })
        }
        _ => None,
    }
}

/// The record of a move is taken back only once the ticket is.
pub(super) fn is_back(c: &Change<'_>, key: &str, from: &str) -> IdeResult<()> {
    let elsewhere = |t: &TaskRecord| {
        let shown = t.card.mirror.as_ref().filter(|m| m.key == key).map(|m| &m.status);
        let read = t.ticket_read.as_ref().filter(|r| r.key == key).map(|r| &r.status);
        shown.or(read).is_some_and(|status| !status.eq_ignore_ascii_case(from))
    };
    if c.state.tasks.values().any(elsewhere) {
        return Err(IdeError::unavailable(format!("{key} is not back in {from} in Jira yet.")));
    }
    Ok(())
}
