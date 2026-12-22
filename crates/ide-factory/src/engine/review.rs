//! Landing by pull request ([`LandingMode::PullRequest`]): a task is for an existing ticket, its
//! proven work is pushed and a pull request opened once the person agrees, review comments start
//! new rounds, and it is done when the pull request is merged.

use super::Undo;
use super::{decide, outside, talk, work};
use crate::change::Change;
use crate::limits;
use crate::model::*;
use crate::state::{EffectKind, ReviewUpdate, State, TaskRecord, TicketLookup};
use ide_core::{IdeError, IdeResult};

pub(super) fn by_pull_request(state: &State) -> bool {
    matches!(state.delegation.landing, LandingMode::PullRequest { .. })
}

/// The branch pull requests go into; `None` for the repository's default.
pub(super) fn target(state: &State) -> Option<String> {
    match &state.delegation.landing {
        LandingMode::PullRequest { target } => target.clone().filter(|t| !t.trim().is_empty()),
        LandingMode::Merge => None,
    }
}

/// Whether the result of `task` goes out as a pull request. An answer changes nothing, so it has
/// none, and needs no ticket either.
pub(super) fn goes_out(state: &State, task: &TaskRecord) -> bool {
    by_pull_request(state) && !task.finds
}

pub(super) fn needs_ticket(state: &State, task: &TaskRecord) -> bool {
    goes_out(state, task) && task.ticket.is_none()
}

/// Jira is asked again this long after it could not be reached.
const LOOK_AGAIN_MS: f64 = 2.0 * 60.0 * 1000.0;

/// The keys the card names: the Jira card it came from, else every key in its title.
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
    keys
}

/// The key the question recommends: the only one named, unless Jira didn't know it.
pub(super) fn recommended_ticket(task: &TaskRecord) -> Option<String> {
    match (named_tickets(task).as_slice(), &task.ticket_lookup) {
        ([key], Some(l)) if !l.unreachable && l.keys.contains(key) => None,
        ([key], _) => Some(key.clone()),
        _ => None,
    }
}

pub(super) fn ticket_why(task: &TaskRecord) -> String {
    const WHY: &str = "Finished work lands through a pull request, and its branch is named after the ticket. Write the \
                       key of an existing ticket. The factory never makes one.";
    match &task.ticket_lookup {
        Some(l) if l.unreachable => {
            let reason = l.reason.trim_end_matches('.');
            format!("Jira couldn't be reached: {reason}. Link it here, or sign in to Jira and it links itself.")
        }
        Some(l) => format!("{} {WHY}", l.reason),
        None => WHY.into(),
    }
}

/// Starts a lookup of the ticket the task names, so it is linked without a question; whether
/// the task waits for one.
pub(super) fn find_ticket(c: &mut Change<'_>, id: u32) -> bool {
    let Some(task) = c.state.tasks.get(&id) else { return false };
    let keys = named_tickets(task);
    if keys.is_empty() {
        return false;
    }
    if c.pending(Some(id), |k| matches!(k, EffectKind::FindTicket { .. })) {
        return true;
    }
    let due = match &task.ticket_lookup {
        Some(l) if l.keys == keys => l.unreachable && c.now_ms - l.at_ms >= LOOK_AGAIN_MS,
        _ => true,
    };
    if due {
        c.effect(Some(id), EffectKind::FindTicket { keys });
    }
    due
}

/// Waiting ticket questions whose task names a ticket that can be looked up (again).
pub(super) fn look_up_tickets(c: &mut Change<'_>) {
    if !by_pull_request(c.state) {
        return;
    }
    let asked: Vec<u32> = c
        .state
        .waiting()
        .filter(|d| d.kind == DecisionKind::Ticket)
        .filter_map(|d| d.task)
        .filter(|id| c.state.tasks.get(id).is_some_and(|t| t.ticket.is_none()))
        .collect();
    for id in asked {
        find_ticket(c, id);
    }
}

/// Jira knows the ticket the task names: it is linked, on the record with an Undo.
pub(super) fn found_ticket(c: &mut Change<'_>, id: u32, keys: &[String], ticket: Ticket) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    if task.ticket.is_some() || named_tickets(task) != keys {
        return Ok(());
    }
    let from = if task.card.external.is_some() { "its Jira card" } else { "its title" };
    task.card.ticket = Some(ticket.key.clone());
    task.ticket_lookup = None;
    let what = format!("Linked {} (named in {from})", ticket.key);
    let why = format!("{} · {}", ticket.key, ticket.title);
    task.ticket = Some(ticket);
    let waited = task.card.state == TaskState::NeedsYou;
    decide::withdraw(c, id, |d| d.kind == DecisionKind::Ticket);
    decide::did(c, Some(id), &what, &why, Some("Which ticket it is for".into()), Some(Undo::Ticket { task: id }));
    if waited && !c.state.waiting().any(|d| d.task == Some(id)) {
        work::go_back_to_work(c, id);
    }
    c.touch(id);
    Ok(())
}

/// The ticket could not be linked by itself: the question says why.
pub(super) fn no_ticket(c: &mut Change<'_>, id: u32, keys: &[String], reason: &str, unreachable: bool) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id) else { return };
    if task.ticket.is_some() {
        return;
    }
    task.ticket_lookup =
        Some(TicketLookup { keys: keys.to_vec(), at_ms: now, reason: reason.trim().into(), unreachable });
    let (why, recommendation) = (ticket_why(task), recommended_ticket(task).map(|key| format!("Link {key}")));
    let asked = decide::ticket_id(id);
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == asked && d.state == DecisionState::Waiting) {
        if d.why.as_deref() != Some(why.as_str()) || d.recommendation != recommendation {
            d.why = Some(why);
            d.recommendation = recommendation;
            d.revision += 1;
        }
    } else if !c.state.waiting().any(|d| d.kind == DecisionKind::Ticket)
        && c.state.tasks.get(&id).is_some_and(|t| t.card.state == TaskState::Planned)
    {
        ask_ticket(c, id);
    }
    c.touch(id);
}

/// Undo of a ticket the factory linked: the task asks which ticket it is for.
pub(super) fn unlink(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let task = work::get_mut(c.state, id)?;
    if task.started_ms.is_some() {
        return Err(IdeError::unavailable(format!(
            "#{id} started on the ticket's branch already. Set it aside instead."
        )));
    }
    let key = task.ticket.take().map(|t| t.key).unwrap_or_default();
    task.card.ticket = None;
    task.ticket_lookup = Some(TicketLookup {
        keys: named_tickets(task),
        at_ms: now,
        reason: format!("You took back the link to {key}."),
        unreachable: false,
    });
    c.touch(id);
    Ok(())
}

/// `CRT-719`: capital letters (and digits after the first), a hyphen, a number.
fn is_key(word: &str) -> bool {
    let Some((project, number)) = word.split_once('-') else { return false };
    project.chars().next().is_some_and(|c| c.is_ascii_uppercase())
        && project.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
        && !number.is_empty()
        && number.chars().all(|c| c.is_ascii_digit())
}

pub(super) fn ask_ticket(c: &mut Change<'_>, id: u32) {
    decide::ticket(c, id);
    work::wait_for_person(c, id);
}

/// The ticket of a linking answer must be the one the host found.
pub(super) fn check_link(c: &Change<'_>, key: &str) -> IdeResult<()> {
    let key = key.trim();
    match &c.ticket {
        Some(t) if t.key.eq_ignore_ascii_case(key) => Ok(()),
        _ => Err(IdeError::unavailable(format!("{key} could not be found in Jira. Check the key and try again."))),
    }
}

pub(super) fn link(c: &mut Change<'_>, id: u32, key: &str) -> IdeResult<()> {
    check_link(c, key)?;
    let ticket = c.ticket.clone().ok_or_else(|| IdeError::internal("no ticket was read"))?;
    let task = work::get_mut(c.state, id)?;
    task.card.ticket = Some(ticket.key.clone());
    let text = format!("For {} · {}", ticket.key, ticket.title);
    task.ticket = Some(ticket);
    talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    work::go_back_to_work(c, id);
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
    let candidate = task.candidate().map(|k| format!(", candidate {}", k.letter)).unwrap_or_default();
    body.push_str(&format!(
        "Built and tested by the {} software factory (task #{}{candidate}).",
        state.title, task.card.id
    ));
    (title, body)
}

/// Every check of `candidate` passed: push it to the open pull request, or ask to open one.
pub(super) fn conclude(c: &mut Change<'_>, id: u32, candidate: &str) {
    let Some(t) = c.state.tasks.get(&id) else { return };
    if t.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Open) {
        push(c, id, candidate);
        return;
    }
    if decide::opened(c.state, id, candidate) {
        let _ = open(c, id, candidate);
        return;
    }
    let now = c.now_ms;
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
    let now = c.now_ms;
    let task = work::get_mut(c.state, id)?;
    task.card.hold = None;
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
    task.card.hold = None;
    work::enter(task, TaskState::Review, now);
    c.touch(id);
    Ok(())
}

pub(super) fn opened(c: &mut Change<'_>, id: u32, pull_request: PullRequest, note: Option<String>) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    let known = task.card.pull_request.as_ref().is_some_and(|p| p.id == pull_request.id);
    let (number, url) = (pull_request.id, pull_request.url.clone());
    task.card.pull_request = Some(pull_request);
    let newest = task.candidate().is_some_and(|k| k.state == CandidateState::Passed);
    if !known {
        let at = url.map(|u| format!(": {u}")).unwrap_or_default();
        let mut text = format!("Pull request {number} is open{at}");
        if let Some(note) = note {
            text.push_str(&format!("\n{note}"));
        }
        talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    }
    if newest { to_review(c, id) } else { Ok(()) }
}

pub(super) fn pushed(c: &mut Change<'_>, id: u32, candidate: &str, commit: String) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    let Some(pr) = task.card.pull_request.as_mut() else { return Ok(()) };
    if pr.pushed == commit {
        return Ok(());
    }
    pr.pushed = commit;
    pr.candidate = candidate.into();
    let number = pr.id;
    let newest = task.candidate().is_some_and(|k| k.letter == candidate && k.state == CandidateState::Passed);
    talk::say(
        c,
        Some(id),
        MessageKind::Notice,
        "Factory",
        &format!("What was built is added to pull request {number}."),
    );
    if newest { to_review(c, id) } else { Ok(()) }
}

/// What the host read of the pull request: its numbers, new comments, a merge or an abandon.
pub fn seen(c: &mut Change<'_>, id: u32, update: ReviewUpdate) -> IdeResult<()> {
    let now = c.now_ms;
    let task = work::get_mut(c.state, id)?;
    let state = task.card.state;
    let Some(pr) = task.card.pull_request.as_mut() else { return Ok(()) };
    let before = pr.clone();
    pr.approvals = update.approvals;
    pr.rejections = update.rejections;
    pr.checks = update.checks;
    pr.threads = update.threads;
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
            };
            work::landed(c, id, &candidate, landing)?;
            if let Some(note) = &update.note {
                talk::say(c, Some(id), MessageKind::Notice, "Factory", note);
            }
            let text = format!("Pull request {number} was merged");
            outside::mark(
                work::get_mut(c.state, id)?,
                outside::PULL_REQUESTS,
                CardUpdateKind::Merged,
                None,
                text,
                now,
            );
            c.effect(Some(id), EffectKind::CleanUp { task: Some(id) });
        }
        PullRequestState::Abandoned if before.state == PullRequestState::Open => {
            pr.state = PullRequestState::Abandoned;
            if state == TaskState::Review {
                decide::abandoned(c, id, number);
                work::wait_for_person(c, id);
            }
        }
        PullRequestState::Open if state == TaskState::Review => {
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

    #[test]
    fn a_ticket_key_is_found_in_a_title() {
        assert!(is_key("CRT-719") && is_key("AB2-1"));
        assert!(!is_key("crt-719") && !is_key("CRT-") && !is_key("CRT-7a") && !is_key("-719") && !is_key("2AB-1"));
        let mut task = TaskRecord::new(1, "Store the round table (CRT-719, CRT-719)", 0.0);
        assert_eq!(named_tickets(&task), ["CRT-719"]);
        task.card.title = "Merge CRT-1 into CRT-2".into();
        assert_eq!(named_tickets(&task), ["CRT-1", "CRT-2"]);
        assert_eq!(recommended_ticket(&task), None);
        task.card.external = Some(ExternalRef {
            provider: "Jira".into(),
            label: "CRT-12".into(),
            url: None,
            state: None,
            pending: None,
        });
        assert_eq!(named_tickets(&task), ["CRT-12"]);
    }
}
