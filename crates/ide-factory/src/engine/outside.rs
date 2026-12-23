//! What changed in Jira or on the pull request of a card since the person last opened it. The
//! board marks such a card until they do ([`seen`]).

use super::mirror::MirroredTicket;
use super::{Change, work};
use crate::model::*;
use crate::state::{State, TaskRecord, TicketRead};
use ide_core::IdeResult;

pub(super) const JIRA: &str = "Jira";
pub(super) const PULL_REQUESTS: &str = "Azure DevOps";

/// Marks the card; the newest change stands for all of them.
pub(super) fn mark(
    task: &mut TaskRecord,
    source: &str,
    kind: CardUpdateKind,
    who: Option<&str>,
    text: String,
    at_ms: f64,
) {
    task.card.update = Some(CardUpdate { source: source.into(), kind, who: who.map(Into::into), text, at_ms });
}

/// What is different in a ticket the board only shows, once it was read again.
pub(super) fn mirrored(
    task: &mut TaskRecord,
    title: &str,
    before: &Mirror,
    last_comment: Option<&(String, String)>,
    now: f64,
) {
    let Some(after) = task.card.mirror.clone() else { return };
    let was = |id: u32| before.pull_requests.iter().find(|p| p.id == id).map(|p| p.status.as_str());
    let merged = after
        .pull_requests
        .iter()
        .find(|p| p.status == "completed" && was(p.id).is_some_and(|status| status != "completed"));
    if let Some(pr) = merged {
        let text = format!("Pull request {} was merged", pr.id);
        return mark(task, PULL_REQUESTS, CardUpdateKind::Merged, None, text, now);
    }
    if before.status != after.status {
        let text = format!("Moved from {} to {}", before.status, after.status);
        return mark(task, JIRA, CardUpdateKind::Moved, None, text, now);
    }
    if let (Some((who, said)), Some(was)) = (last_comment, before.comments)
        && after.comments.is_some_and(|n| n > was)
    {
        return mark(task, JIRA, CardUpdateKind::Comment, Some(who), super::talk::first_line(said), now);
    }
    let text = if task.card.title != title {
        "The title was changed".to_owned()
    } else if before.assignee != after.assignee {
        match &after.assignee {
            Some(name) => format!("Assigned to {name}"),
            None => "Assigned to nobody".into(),
        }
    } else if before.updated.is_some() && before.updated != after.updated {
        "The ticket was changed".into()
    } else {
        return;
    };
    mark(task, JIRA, CardUpdateKind::Edited, None, text, now);
}

/// The first thing the factory did that others can see: after it the start can't be undone.
pub(super) fn went_out(state: &mut State, what: impl FnOnce() -> String) {
    state.outward.get_or_insert_with(what);
}

/// What a task is called to somebody outside: its ticket, else its number.
pub(super) fn called(task: &TaskRecord) -> String {
    let ticket = task.ticket.as_ref().map(|t| &t.key).or(task.card.ticket.as_ref());
    ticket.cloned().unwrap_or_else(|| format!("#{}", task.card.id))
}

fn reading(ticket: &MirroredTicket) -> TicketRead {
    TicketRead {
        key: ticket.mirror.key.clone(),
        title: ticket.title.clone(),
        status: ticket.mirror.status.clone(),
        updated: ticket.mirror.updated.clone(),
    }
}

/// Whether the ticket of a team task still is as it was when it was last read.
pub(super) fn is_read(task: &TaskRecord, ticket: &MirroredTicket) -> bool {
    !is_for(task, ticket) || task.ticket_read.as_ref() == Some(&reading(ticket))
}

/// A task can stand for one ticket on another board and be linked to a second one: that one counts.
fn is_for(task: &TaskRecord, ticket: &MirroredTicket) -> bool {
    task.card.ticket.as_ref().is_none_or(|key| *key == ticket.mirror.key)
}

/// The ticket of a task the team works on, read again. Returns whether anything is different.
pub(super) fn ticket(task: &mut TaskRecord, ticket: &MirroredTicket, now: f64) -> bool {
    if is_read(task, ticket) {
        return false;
    }
    // Read for the first time, there is nothing to compare it with.
    let before = task.ticket_read.replace(reading(ticket));
    let Some(before) = before.filter(|b| b.key == ticket.mirror.key) else { return true };
    if before.title != ticket.title {
        mark(task, JIRA, CardUpdateKind::Edited, None, "The title was changed".into(), now);
    } else if before.status != ticket.mirror.status {
        // The factory itself moves the ticket when its pull request opens and when it is merged.
        if !matches!(task.card.state, TaskState::Review | TaskState::Done) {
            let text = format!("Moved from {} to {}", before.status, ticket.mirror.status);
            mark(task, JIRA, CardUpdateKind::Moved, None, text, now);
        }
    } else if before.updated.is_some() {
        mark(task, JIRA, CardUpdateKind::Edited, None, "The ticket was changed".into(), now);
    }
    true
}

/// New comments on the pull request; the last one is named.
pub(super) fn comments(task: &mut TaskRecord, new: &[crate::state::ReviewComment], now: f64) {
    if let Some(last) = new.last() {
        let text = super::talk::first_line(&last.text);
        mark(task, PULL_REQUESTS, CardUpdateKind::Comment, Some(&last.author), text, now);
    }
}

/// The person has seen what changed on these cards; on all of them when none is named.
pub(super) fn seen(c: &mut Change<'_>, tasks: &[u32]) -> IdeResult<()> {
    let marked: Vec<u32> = if tasks.is_empty() {
        c.state.tasks.values().filter(|t| t.card.update.is_some()).map(|t| t.card.id).collect()
    } else {
        tasks.to_vec()
    };
    for id in marked {
        if work::get_mut(c.state, id)?.card.update.take().is_some() {
            c.touch(id);
        }
    }
    Ok(())
}
