//! Landing by pull request ([`LandingMode::PullRequest`]): a task is for an existing ticket, its
//! proven work is pushed and a pull request opened once the person agrees, review comments start
//! new rounds, and it is done when the pull request is merged.

use super::Undo;
use super::{decide, outside, parts, talk, work, worked};
use crate::change::Change;
use crate::limits;
use crate::model::*;
use crate::state::{EffectKind, ReviewUpdate, State, TaskRecord, TicketLookup};
use ide_core::{IdeError, IdeResult};

/// Whether work in `repository` lands by pull request; `None` is home.
pub fn by_pull_request(state: &State, repository: Option<&str>) -> bool {
    matches!(state.terms(repository).landing, LandingMode::PullRequest { .. })
}

/// The branch pull requests of `repository` go into; `None` for its default.
pub(super) fn target(state: &State, repository: Option<&str>) -> Option<String> {
    match state.terms(repository).landing {
        LandingMode::PullRequest { target } => target.filter(|t| !t.trim().is_empty()),
        LandingMode::Merge => None,
    }
}

/// Whether the result of `task` goes out as a pull request. An answer changes nothing, so it has
/// none, and needs no ticket either.
pub(super) fn goes_out(state: &State, task: &TaskRecord) -> bool {
    by_pull_request(state, task.repository()) && !task.finds
}

pub(super) fn needs_ticket(state: &State, task: &TaskRecord) -> bool {
    goes_out(state, task) && task.ticket.is_none() && task.no_ticket.is_none()
}

/// Jira is asked again this long after it could not be reached.
const LOOK_AGAIN_MS: f64 = 2.0 * 60.0 * 1000.0;
/// The Lead is asked again when it said nothing about the ticket for this long.
const ASK_AGAIN_MS: f64 = 30.0 * 60.0 * 1000.0;

/// The keys the card names: the Jira card it came from, else those its title begins with, else
/// every key in its title.
pub(super) fn named_tickets(task: &TaskRecord) -> Vec<String> {
    if let Some(external) = task.card.external.as_ref().filter(|e| e.provider.eq_ignore_ascii_case("jira")) {
        return vec![external.label.clone()];
    }
    let mut keys: Vec<String> = Vec::new();
    for word in task.card.title.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-')).filter(|w| is_key(w)) {
        if !keys.iter().any(|k| k == word) {
            keys.push(word.to_owned());
        }
    }
    let projects = keys.iter().filter_map(|k| Some(k.split_once('-')?.0.to_owned())).collect();
    let first = worked::subjects(&task.card.title, &projects);
    if first.is_empty() { keys } else { first }
}

/// Why a planned task does not start yet: its branch is named after its ticket.
pub(super) fn waits_for_ticket(state: &State, task: &TaskRecord) -> Option<(HoldReason, String)> {
    if needs_ticket(state, task) && parts::wants_sub_task(state, task) {
        return Some((HoldReason::Blocked, "Its sub-task is being made in Jira.".into()));
    }
    let lookup = task.ticket_lookup.as_ref().filter(|_| needs_ticket(state, task))?;
    let text = if lookup.unreachable {
        let reason = lookup.reason.trim_end_matches('.');
        format!("Jira couldn't be asked about its ticket: {reason}. It is tried again.")
    } else {
        "The Lead is looking for its Jira ticket.".into()
    };
    Some((HoldReason::Blocked, text))
}

/// Finds the ticket of a task that needs one: the one it names is looked up in Jira, else the Lead
/// finds it. The person is not asked.
pub(super) fn find_ticket(c: &mut Change<'_>, id: u32) {
    let Some(task) = c.state.tasks.get(&id) else { return };
    if parts::wants_sub_task(c.state, task) {
        return parts::ask_sub_task(c, id);
    }
    let keys = named_tickets(task);
    if c.pending(Some(id), |k| matches!(k, EffectKind::FindTicket { .. })) {
        return;
    }
    match &task.ticket_lookup {
        Some(l) if l.keys == keys && !l.unreachable => ask_lead(c, id),
        Some(l) if l.keys == keys && c.now_ms - l.at_ms < LOOK_AGAIN_MS => {}
        _ if keys.is_empty() => {
            no_ticket(c, id, &keys, "It names no ticket.", false);
            ask_lead(c, id);
        }
        _ => c.effect(Some(id), EffectKind::FindTicket { keys }),
    }
}

fn ask_lead(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    let Some(lookup) = c.state.tasks.get_mut(&id).and_then(|t| t.ticket_lookup.as_mut()) else { return };
    if lookup.asked_ms.is_some_and(|at| now - at < ASK_AGAIN_MS) {
        return;
    }
    lookup.asked_ms = Some(now);
    let text = format!(
        "#{id} waits for its Jira ticket. {} Find the ticket that is about it with jira_search and jira_read_issue and link \
         it with board_lead linkTicket {{task: {id}, ticket, why}}. When none is about it, say so with board_lead noTicket \
         {{task: {id}, why}}: it then goes out without one. Decide it yourself; the person links nothing by hand.",
        lookup.reason
    );
    talk::tell_lead(c, None, &text);
}

/// Planned tasks whose ticket can be looked up again, or whose Lead said nothing.
pub(super) fn look_up_tickets(c: &mut Change<'_>) {
    let open = |t: &&TaskRecord| {
        t.card.state == TaskState::Planned && !t.is_mirror() && !t.is_aside() && t.ticket_lookup.is_some()
    };
    let waiting: Vec<u32> =
        c.state.tasks.values().filter(open).filter(|t| needs_ticket(c.state, t)).map(|t| t.card.id).collect();
    for id in waiting {
        find_ticket(c, id);
    }
}

/// An earlier version asked the person which ticket a task is for. The Lead finds it now.
pub(super) fn ask_no_more(c: &mut Change<'_>) {
    let asked: Vec<Option<u32>> =
        c.state.waiting().filter(|d| d.kind == DecisionKind::Ticket).map(|d| d.task).collect();
    for id in asked.into_iter().flatten() {
        decide::withdraw(c, id, |d| d.kind == DecisionKind::Ticket);
        let alone = !c.state.waiting().any(|d| d.task == Some(id));
        if alone && c.state.tasks.get(&id).is_some_and(|t| t.card.state == TaskState::NeedsYou) {
            work::go_back_to_work(c, id);
        }
    }
}

/// Puts the ticket on the task, on the record with an Undo.
fn put(c: &mut Change<'_>, id: u32, ticket: Ticket, because: &str) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    task.card.ticket = Some(ticket.key.clone());
    task.ticket_lookup = None;
    task.no_ticket = None;
    let what = format!("Linked {} ({because})", ticket.key);
    let why = format!("{} · {}", ticket.key, ticket.title);
    task.ticket = Some(ticket);
    decide::did(c, Some(id), &what, &why, Some("Which ticket it is for".into()), Some(Undo::Ticket { task: id }));
    c.touch(id);
    Ok(())
}

/// Jira knows the ticket the task names.
pub(super) fn found_ticket(c: &mut Change<'_>, id: u32, keys: &[String], ticket: Ticket) -> IdeResult<()> {
    let task = work::get(c.state, id)?;
    // The person may have taken it back from the team while Jira was asked.
    if task.is_mirror() || named_tickets(task) != keys {
        return Ok(());
    }
    link_named(c, id, ticket)
}

pub(super) fn link_named(c: &mut Change<'_>, id: u32, ticket: Ticket) -> IdeResult<()> {
    let task = work::get(c.state, id)?;
    if task.ticket.is_some() {
        return Ok(());
    }
    let from = if task.card.external.is_some() { "its Jira card" } else { "its title" };
    put(c, id, ticket, &format!("named in {from}"))
}

/// The ticket could not be linked by itself.
pub(super) fn no_ticket(c: &mut Change<'_>, id: u32, keys: &[String], reason: &str, unreachable: bool) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id).filter(|t| t.ticket.is_none() && !t.is_mirror()) else { return };
    task.ticket_lookup = Some(TicketLookup {
        keys: keys.to_vec(),
        at_ms: now,
        reason: reason.trim().into(),
        unreachable,
        asked_ms: None,
    });
    c.touch(id);
}

/// Undo of a link, or of going without a ticket: the Lead looks again.
pub(super) fn unlink(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let task = work::get(c.state, id)?;
    // Its branch carries the ticket's key.
    if task.started_ms.is_some() && task.card.state != TaskState::Done && goes_out(c.state, task) {
        return Err(IdeError::unavailable(format!(
            "#{id} started on the ticket's branch already. Set it aside instead."
        )));
    }
    let keys = named_tickets(task);
    let task = work::get_mut(c.state, id)?;
    let reason = match task.ticket.take() {
        Some(t) => format!("The person took back the link to {}.", t.key),
        None => "The person wants a ticket for it.".into(),
    };
    task.card.ticket = None;
    task.no_ticket = None;
    no_ticket(c, id, &keys, &reason, false);
    Ok(())
}

/// `ORD-719`: capital letters (and digits after the first), a hyphen, a number.
fn is_key(word: &str) -> bool {
    let Some((project, number)) = word.split_once('-') else { return false };
    project.chars().next().is_some_and(|c| c.is_ascii_uppercase())
        && project.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
        && !number.is_empty()
        && number.chars().all(|c| c.is_ascii_digit())
}

fn because(why: &str) -> IdeResult<String> {
    let why = talk::first_line(why);
    let why = why.trim().trim_end_matches('.');
    if why.is_empty() { Err(IdeError::invalid("Say why")) } else { Ok(why.to_owned()) }
}

fn not_started(task: &TaskRecord) -> IdeResult<()> {
    if task.started_ms.is_some() {
        return Err(IdeError::invalid(format!("#{} started already. Its branch has its name.", task.card.id)));
    }
    Ok(())
}

/// The Lead's link. The ticket must be the one the host found in Jira.
pub(super) fn link(c: &mut Change<'_>, id: u32, key: &str, why: &str) -> IdeResult<()> {
    let (key, why) = (key.trim(), because(why)?);
    let task = work::get(c.state, id)?;
    if task.card.ticket.as_deref().is_some_and(|k| k.eq_ignore_ascii_case(key)) {
        return Ok(());
    }
    if goes_out(c.state, task) {
        not_started(task)?;
    }
    let found = c.ticket.clone().filter(|t| t.key.eq_ignore_ascii_case(key));
    let ticket = found.ok_or_else(|| {
        IdeError::unavailable(format!("{key} could not be found in Jira. Check the key and try again."))
    })?;
    c.task = Some(id);
    put(c, id, ticket, &why)
}

/// The Lead looked, and no ticket is about the task.
pub(super) fn goes_without(c: &mut Change<'_>, id: u32, why: &str) -> IdeResult<()> {
    let why = because(why)?;
    let task = work::get_mut(c.state, id)?;
    if let Some(key) = &task.card.ticket {
        return Err(IdeError::invalid(format!("There is a ticket for it already: {key}.")));
    }
    c.task = Some(id);
    if task.no_ticket.as_ref() == Some(&why) {
        return Ok(());
    }
    not_started(task)?;
    task.no_ticket = Some(why.clone());
    task.ticket_lookup = None;
    let undo = Some(Undo::Ticket { task: id });
    decide::did(c, Some(id), "Goes out without a ticket", &why, Some("Which ticket it is for".into()), undo);
    c.touch(id);
    Ok(())
}

/// The pull request's title and description: the ticket, the goal and what proved it.
pub fn text(state: &State, task: &TaskRecord) -> (String, String) {
    let title = match &task.ticket {
        Some(t) => format!("[{}] {}", t.key, task.card.title),
        None => task.card.title.clone(),
    };
    let mut body = String::new();
    if !task.goal.trim().is_empty() {
        body.push_str(task.goal.trim());
        body.push_str("\n\n");
    }
    if let Some(t) = &task.ticket {
        let at = t.url.as_deref().map(|u| format!(" ({u})")).unwrap_or_default();
        body.push_str(&format!("Ticket: {}{at}\n\n", t.key));
    }
    if !task.checks.is_empty() {
        body.push_str("## Checks\n\n");
        for k in &task.checks {
            let proof: Vec<&str> = k.proof.iter().map(|p| p.title.as_str()).collect();
            let how = if proof.is_empty() { String::new() } else { format!(" ({})", proof.join(", ")) };
            let state = if k.state == CheckState::Passed { "passed" } else { "not passed" };
            body.push_str(&format!("- {}: {state}{how}\n", k.text));
        }
        body.push('\n');
    }
    // The number of the task says nothing to those who read it there.
    let candidate = task.candidate().map(|k| format!(" (candidate {})", k.letter)).unwrap_or_default();
    body.push_str(&format!("Built and tested by the {} software factory{candidate}.", state.title));
    (title, body)
}

/// Every check of `candidate` passed: push it to the open pull request, or ask to open one.
pub(super) fn conclude(c: &mut Change<'_>, id: u32, candidate: &str) {
    let Some(t) = c.state.tasks.get(&id) else { return };
    if t.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Open) {
        push(c, id, candidate);
        return;
    }
    let now = c.now_ms;
    if parts::held_back(c.state, t).is_some() {
        return hold_back(c, id);
    }
    let closed = t.card.pull_request.as_ref().filter(|p| p.state == PullRequestState::Abandoned);
    if let Some(number) = closed.filter(|p| p.candidate == candidate).map(|p| p.id)
        && !decide::opens_again(c.state, id, number)
    {
        if let Some(t) = c.state.tasks.get_mut(&id) {
            work::enter(t, TaskState::NeedsYou, now);
        }
        decide::abandoned(c, id, number);
        c.touch(id);
        return;
    }
    if decide::opened(c.state, id, candidate) {
        let _ = open(c, id, candidate);
        return;
    }
    if let Some(t) = c.state.tasks.get_mut(&id) {
        work::enter(t, TaskState::NeedsYou, now);
    }
    decide::pull_request(c, id, candidate);
    let described =
        c.state.decisions.iter().any(|d| d.id == decide::pull_request_id(id, candidate) && d.diff.is_some());
    let asked = |k: &EffectKind| matches!(k, EffectKind::DescribePullRequest { candidate: o } if o == candidate);
    if !described && !c.pending(Some(id), asked) {
        c.effect(Some(id), EffectKind::DescribePullRequest { candidate: candidate.into() });
    }
    c.touch(id);
}

/// Its work is ready and waits for the parts it lands together with ([`parts::let_go`]).
fn hold_back(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    if let Some(t) = c.state.tasks.get_mut(&id) {
        work::enter(t, TaskState::Testing, now);
    }
    c.touch(id);
}

fn newest_passed(c: &Change<'_>, id: u32, candidate: &str) -> IdeResult<()> {
    let task = work::get(c.state, id)?;
    if task.candidate().is_none_or(|k| k.letter != candidate || k.state != CandidateState::Passed) {
        return Err(work::stale(format!("Candidate {candidate} of #{id} is not the newest one any more.")));
    }
    Ok(())
}

pub(super) fn open(c: &mut Change<'_>, id: u32, candidate: &str) -> IdeResult<()> {
    newest_passed(c, id, candidate)?;
    c.task = Some(id);
    if decide::holds(c.state, id) {
        // Something else it asked still waits; it goes out after that.
        return Ok(());
    }
    if work::on_other_branch(c, id) {
        return Ok(());
    }
    let now = c.now_ms;
    let waits = parts::held_back(c.state, work::get(c.state, id)?).is_some();
    let task = work::get_mut(c.state, id)?;
    task.card.hold = None;
    if waits {
        // Another part went back since the person agreed.
        hold_back(c, id);
        return Ok(());
    }
    work::enter(task, TaskState::Testing, now);
    let like = |k: &EffectKind| matches!(k, EffectKind::OpenPullRequest { .. });
    if !c.pending(Some(id), like) {
        c.effect(Some(id), EffectKind::OpenPullRequest { candidate: candidate.into() });
    }
    c.touch(id);
    Ok(())
}

/// Opens a new pull request after the last one was abandoned.
pub(super) fn open_again(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let task = work::get(c.state, id)?;
    let candidate = task
        .candidate()
        .filter(|k| k.state == CandidateState::Passed)
        .map(|k| k.letter.clone())
        .ok_or_else(|| IdeError::invalid(format!("#{id} has no candidate that passed every check.")))?;
    open(c, id, &candidate)
}

/// A later candidate goes to the pull request that is open: agreed once, it needs no new answer.
fn push(c: &mut Change<'_>, id: u32, candidate: &str) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id) else { return };
    work::enter(task, TaskState::Testing, now);
    let like = |k: &EffectKind| matches!(k, EffectKind::PushUpdate { candidate: o } if o == candidate);
    if !c.pending(Some(id), like) {
        c.effect(Some(id), EffectKind::PushUpdate { candidate: candidate.into() });
    }
    c.touch(id);
}

/// Waiting for review needs nobody: the task is let go and its card shows the pull request.
fn to_review(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    work::release(c, id);
    limits::settle(c, id, false);
    let now = c.now_ms;
    let task = work::get_mut(c.state, id)?;
    if task.is_aside() {
        return Ok(());
    }
    task.card.hold = None;
    work::enter(task, TaskState::Review, now);
    c.touch(id);
    Ok(())
}

/// Whether the push of a candidate may still go out. The host asks right before it pushes: the person
/// may have put the task aside while the push was under way, and what is pushed can't be taken back.
pub fn may_go_out(state: &State, id: u32, candidate: &str) -> IdeResult<()> {
    let task = work::get(state, id)?;
    let called = outside::called(task);
    if task.is_aside() {
        return Err(IdeError::invalid(format!("{called} was set aside, so nothing is pushed.")));
    }
    if task.workspace.on.is_some() {
        return Err(IdeError::invalid(format!("The folder of {called} is on another branch, so nothing is pushed.")));
    }
    if !task.candidate().is_some_and(|k| k.letter == candidate && k.state == CandidateState::Passed) {
        return Err(IdeError::invalid(format!(
            "Candidate {candidate} of {called} is not the newest one any more, so it is not pushed."
        )));
    }
    Ok(())
}

pub(super) fn opened(
    c: &mut Change<'_>,
    id: u32,
    mut pull_request: PullRequest,
    note: Option<String>,
) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    pull_request.repository.clone_from(&task.card.repository);
    let known = task.card.pull_request.as_ref().is_some_and(|p| p.id == pull_request.id);
    let (number, url) = (pull_request.id, pull_request.url.clone());
    let candidate = pull_request.candidate.clone();
    task.card.pull_request = Some(pull_request);
    let called = outside::called(task);
    let passed = task.candidate().filter(|k| k.state == CandidateState::Passed).map(|k| k.letter.clone());
    let aside = task.is_aside();
    outside::went_out(c.state, || format!("A pull request was opened for {called}"));
    if !known {
        let at = url.map(|u| format!(": {u}")).unwrap_or_default();
        let mut text = format!("Pull request {number} is open{at}");
        if let Some(note) = note {
            text.push_str(&format!("\n{note}"));
        }
        talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    }
    match passed {
        Some(newest) if newest == candidate => to_review(c, id),
        // A later one passed while this one was on its way: it follows into the same pull request.
        Some(newest) if !aside => {
            decide::withdraw(c, id, |d| d.kind == DecisionKind::PullRequest);
            if !decide::holds(c.state, id) {
                conclude(c, id, &newest);
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

pub(super) fn pushed(c: &mut Change<'_>, id: u32, candidate: &str, commit: String) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    let (over, aside) = (task.card.state == TaskState::Done, task.is_aside());
    let newest = task.candidate().is_some_and(|k| k.letter == candidate && k.state == CandidateState::Passed);
    let Some(pr) = task.card.pull_request.as_mut() else { return Ok(()) };
    if pr.pushed == commit {
        return Ok(());
    }
    let (number, state) = (pr.id, pr.state);
    // One that was merged meanwhile has what it had then.
    if state != PullRequestState::Merged {
        pr.pushed = commit;
        pr.candidate = candidate.into();
        let text = format!("What was built is added to pull request {number}.");
        talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    }
    outside::went_out(c.state, || format!("Work was pushed to pull request {number}"));
    if !newest {
        return Ok(());
    }
    if state == PullRequestState::Open {
        return to_review(c, id);
    }
    // It was closed or merged while this was on its way there, so this needs another one.
    if !over && !aside && !decide::holds(c.state, id) {
        conclude(c, id, candidate);
    }
    Ok(())
}

/// What the host read of the pull request: its numbers, new comments, a merge or an abandon.
pub fn seen(c: &mut Change<'_>, id: u32, update: ReviewUpdate) -> IdeResult<()> {
    let now = c.now_ms;
    let task = work::get_mut(c.state, id)?;
    let (state, aside) = (task.card.state, task.is_aside());
    let Some(pr) = task.card.pull_request.as_mut() else { return Ok(()) };
    let before = pr.clone();
    pr.approvals = update.approvals;
    pr.rejections = update.rejections;
    pr.checks = update.checks;
    pr.threads = update.threads;
    // The policies can't always be read; how many have to approve does not change with that.
    pr.required = update.required.or(pr.required);
    (pr.build, pr.build_url) = (update.build, update.build_url);
    pr.checked_ms = Some(now);
    let (number, target, candidate) = (pr.id, pr.target.clone(), pr.candidate.clone());
    match update.state {
        PullRequestState::Merged if before.state != PullRequestState::Merged => {
            pr.state = PullRequestState::Merged;
            pr.merge_commit.clone_from(&update.merge_commit);
            let commit = update.merge_commit.unwrap_or_else(|| pr.pushed.clone());
            let landing = Landing {
                // The record gives the number.
                version: 0,
                commit,
                branch: target,
                at_ms: now,
                candidate: candidate.clone(),
                rechecked: 0,
                suite_passed: None,
                suite_total: None,
                recovery_kept: false,
                unsteady: Vec::new(),
                unchecked: Vec::new(),
                built: false,
            };
            work::landed(c, id, &candidate, landing)?;
            if let Some(note) = &update.note {
                talk::say(c, Some(id), MessageKind::Notice, "Factory", note);
            }
            let text = format!("Pull request {number} was merged");
            outside::mark(work::get_mut(c.state, id)?, outside::PULL_REQUESTS, CardUpdateKind::Merged, None, text, now);
            c.effect(Some(id), EffectKind::CleanUp { task: Some(id), old_saved: false, by_person: false });
        }
        PullRequestState::Abandoned if before.state == PullRequestState::Open => {
            pr.state = PullRequestState::Abandoned;
            // One that is set aside asks when it is taken back.
            if state == TaskState::Review && !aside {
                decide::abandoned(c, id, number);
                work::wait_for_person(c, id);
            }
        }
        PullRequestState::Open if state == TaskState::Review && !aside => {
            let task = work::get_mut(c.state, id)?;
            let new: Vec<_> = update.comments.into_iter().filter(|k| !task.seen_threads.contains(&k.thread)).collect();
            // What it said of an earlier push is no news.
            let conflicts = task.conflict.is_none() && update.conflict.as_deref() == Some(before.pushed.as_str());
            if new.is_empty() && conflicts {
                work::review_conflicts(c, id, &target, number)?;
                return Ok(());
            }
            if new.is_empty() {
                c.touch(id);
                return Ok(());
            }
            task.seen_threads.extend(new.iter().map(|k| k.thread));
            outside::comments(task, &new, now);
            let asked: Vec<String> = new
                .iter()
                .map(|k| match &k.place {
                    Some(place) => format!("{} on {place}: {}", k.author, k.text.trim()),
                    None => format!("{}: {}", k.author, k.text.trim()),
                })
                .collect();
            let lines: Vec<String> = asked.iter().map(|a| format!("- {a}")).collect();
            let text = format!(
                "Review comments on pull request {number}:\n{}\nFix what they ask. Replies in the pull request are the person's.",
                lines.join("\n")
            );
            work::next_round(c, id, asked, &text)?;
        }
        _ => {}
    }
    c.touch(id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::project;
    use crate::state::Actor;

    #[test]
    fn a_pull_request_goes_out_and_shows_its_build_and_who_has_to_approve() {
        let mut state = project(1, 1);
        let mut task = TaskRecord::new(1, "Refuse orders after closing", 0.0);
        task.ticket = Some(Ticket { key: "ORD-733".into(), title: String::new(), kind: None, url: None });
        state.tasks.insert(1, task);
        let mut c = Change::new(&mut state, &Actor::Host, 1e12);
        let pull_request = PullRequest {
            provider: "azureDevOps".into(),
            id: 8768,
            url: None,
            title: "Late orders".into(),
            source: "fix/ORD-733-late-orders".into(),
            target: "main".into(),
            state: PullRequestState::Open,
            approvals: 0,
            rejections: 0,
            checks: None,
            threads: 0,
            candidate: "A".into(),
            pushed: "c".into(),
            merge_commit: None,
            opened_ms: 1e12,
            checked_ms: None,
            required: None,
            build: None,
            build_url: None,
            repository: None,
        };
        opened(&mut c, 1, pull_request, None).unwrap();
        assert_eq!(c.state.outward.as_deref(), Some("A pull request was opened for ORD-733"));

        let update = |required, build| ReviewUpdate {
            state: PullRequestState::Open,
            approvals: 1,
            rejections: 0,
            checks: None,
            threads: 0,
            comments: vec![],
            merge_commit: None,
            note: None,
            conflict: None,
            required,
            build,
            build_url: None,
        };
        seen(&mut c, 1, update(Some(2), Some(BuildState::Running))).unwrap();
        // The policies could not be read this time.
        seen(&mut c, 1, update(None, None)).unwrap();
        let pr = c.state.tasks[&1].card.pull_request.as_ref().unwrap();
        assert_eq!((pr.approvals, pr.required, pr.build), (1, Some(2), None));
    }

    #[test]
    fn a_ticket_key_is_found_in_a_title() {
        assert!(is_key("ORD-719") && is_key("AB2-1"));
        assert!(!is_key("ord-719") && !is_key("ORD-") && !is_key("ORD-7a") && !is_key("-719") && !is_key("2AB-1"));
        let mut task = TaskRecord::new(1, "Store the round table (ORD-719, ORD-719)", 0.0);
        assert_eq!(named_tickets(&task), ["ORD-719"]);
        task.card.title = "Merge ORD-1 into ORD-2".into();
        assert_eq!(named_tickets(&task), ["ORD-1", "ORD-2"]);
        task.card.title = "[ORD-1] Do what ORD-2 asks".into();
        assert_eq!(named_tickets(&task), ["ORD-1"]);
        task.card.external = Some(ExternalRef {
            provider: "Jira".into(),
            label: "ORD-12".into(),
            url: None,
            state: None,
            pending: None,
        });
        assert_eq!(named_tickets(&task), ["ORD-12"]);
    }
}
