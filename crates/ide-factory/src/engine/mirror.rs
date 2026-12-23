//! Jira tickets on the board as Jira has them. The host reads the person's tickets every few
//! minutes and [`sync`] keeps one card per ticket in the column its status maps to; nobody on
//! the team works on such a card until the person hands it over ([`hand_to_team`]).

use super::work::{self, enter};
use super::{Change, outside, worked};
use crate::model::*;
use crate::state::TaskRecord;
use ide_core::{IdeError, IdeResult};

/// One ticket as the host read it, with the column its status maps to.
#[derive(Clone, Debug, PartialEq)]
pub struct MirroredTicket {
    pub title: String,
    pub url: String,
    pub state: TaskState,
    pub mirror: Mirror,
    /// Who wrote its newest comment, and what.
    pub last_comment: Option<(String, String)>,
}

/// A ticket the team already works on keeps its own card.
fn owned(task: &TaskRecord, key: &str) -> bool {
    let external = task.card.external.as_ref();
    !task.is_mirror()
        && (task.card.ticket.as_deref() == Some(key)
            || external.is_some_and(|e| e.provider.eq_ignore_ascii_case("jira") && e.label == key))
}

/// The tickets read now: their cards are added or brought up to date; a card whose ticket is no
/// longer in the search stays, marked gone, until the person clears it.
pub fn sync(c: &mut Change<'_>, tickets: Vec<MirroredTicket>) -> IdeResult<()> {
    let now = c.now_ms;
    for ticket in &tickets {
        let key = ticket.mirror.key.as_str();
        let ours: Vec<u32> = c.state.tasks.values().filter(|t| owned(t, key)).map(|t| t.card.id).collect();
        if !ours.is_empty() {
            for id in &ours {
                if outside::ticket(work::get_mut(c.state, *id)?, ticket, now) {
                    c.touch(*id);
                }
            }
        }
        let found = c.state.tasks.values().find(|t| t.card.mirror.as_ref().is_some_and(|m| m.key == key));
        let id = match found {
            Some(t) => t.card.id,
            // The team's own card stands for it.
            None if !ours.is_empty() => continue,
            None => {
                let id = c.state.next_task.max(c.state.tasks.keys().max().map_or(1, |m| m + 1));
                c.state.next_task = id + 1;
                let mut task = TaskRecord::new(id, &ticket.title, now);
                task.card.order = c.state.tasks.values().map(|t| t.card.order).max().unwrap_or(0) + 1;
                c.state.tasks.insert(id, task);
                id
            }
        };
        let task = work::get_mut(c.state, id)?;
        let external = ExternalRef {
            provider: "Jira".into(),
            label: key.to_owned(),
            url: Some(ticket.url.clone()),
            state: Some(ticket.mirror.status.clone()),
            pending: None,
        };
        let before = (task.card.title.clone(), task.card.state, task.card.mirror.clone(), task.card.external.clone());
        task.card.title = ticket.title.clone();
        enter(task, ticket.state, now);
        task.card.mirror = Some(ticket.mirror.clone());
        task.card.external = Some(external);
        if (task.card.title.clone(), task.card.state, task.card.mirror.clone(), task.card.external.clone()) != before {
            // A ticket that is new on the board has nothing to compare with.
            if let Some(mirror) = &before.2 {
                outside::mirrored(task, &before.0, mirror, ticket.last_comment.as_ref(), now);
            }
            task.card.revision += 1;
            c.touch(id);
        }
    }
    let gone: Vec<u32> = c
        .state
        .tasks
        .values()
        .filter(|t| t.card.mirror.as_ref().is_some_and(|m| !m.gone && !tickets.iter().any(|k| k.mirror.key == m.key)))
        .map(|t| t.card.id)
        .collect();
    for id in gone {
        let task = work::get_mut(c.state, id)?;
        if let Some(m) = task.card.mirror.as_mut() {
            m.gone = true;
        }
        task.card.revision += 1;
        c.touch(id);
    }
    Ok(())
}

/// Where a ticket stands once the person moved it from here.
#[derive(Clone, Debug, PartialEq)]
pub struct MovedTicket {
    pub key: String,
    pub status: String,
    pub category: Option<String>,
    /// The column `status` maps to.
    pub state: TaskState,
}

/// The person moved a ticket in Jira from here: its card shows it before Jira is read again. It is
/// their own doing, so neither this nor that read marks the card as changed.
pub fn moved(c: &mut Change<'_>, moved: &MovedTicket) -> IdeResult<()> {
    let now = c.now_ms;
    let of = |t: &TaskRecord| t.card.mirror.as_ref().is_some_and(|m| m.key == moved.key) || owned(t, &moved.key);
    let found: Vec<u32> = c.state.tasks.values().filter(|t| of(t)).map(|t| t.card.id).collect();
    for id in found {
        let task = work::get_mut(c.state, id)?;
        if let Some(read) = task.ticket_read.as_mut().filter(|r| r.key == moved.key) {
            read.status.clone_from(&moved.status);
            read.updated = None;
        }
        if let Some(mirror) = task.card.mirror.as_mut() {
            mirror.status.clone_from(&moved.status);
            mirror.category.clone_from(&moved.category);
            mirror.updated = None;
            enter(task, moved.state, now);
            task.card.revision += 1;
        }
        if let Some(external) = task.card.external.as_mut().filter(|e| e.label == moved.key) {
            external.state = Some(moved.status.clone());
        }
        c.touch(id);
    }
    Ok(())
}

/// Whether [`sync`] would change nothing, so the host need not write a journal entry.
pub fn unchanged(state: &crate::state::State, tickets: &[MirroredTicket]) -> bool {
    let shown = |k: &MirroredTicket| {
        let mut ours = state.tasks.values().filter(|t| owned(t, &k.mirror.key)).peekable();
        let own = ours.peek().is_some();
        if own && !ours.all(|t| outside::is_read(t, k)) {
            return false;
        }
        let mut cards = state.tasks.values().filter(|t| t.card.mirror.as_ref().is_some_and(|m| m.key == k.mirror.key));
        if own && cards.clone().next().is_none() {
            return true;
        }
        cards.any(|t| t.card.mirror.as_ref() == Some(&k.mirror) && t.card.title == k.title && t.card.state == k.state)
    };
    let still = |m: &Mirror| m.gone || tickets.iter().any(|k| k.mirror.key == m.key);
    tickets.iter().all(shown) && state.tasks.values().filter_map(|t| t.card.mirror.as_ref()).all(still)
}

/// The ticket `key` as its card on the board has it.
pub(super) fn ticket(state: &crate::state::State, key: &str) -> Option<Ticket> {
    let of = |t: &TaskRecord| {
        let mirror = t.card.mirror.as_ref().filter(|m| m.key == key)?;
        let url = t.card.external.as_ref().and_then(|e| e.url.clone());
        Some(Ticket { key: key.to_owned(), title: t.card.title.clone(), kind: mirror.issue_type.clone(), url })
    };
    state.tasks.values().find_map(of)
}

/// The person gives the ticket to the team: it becomes planned work for that ticket. Its checks
/// are written before it starts, as for any task.
pub(super) fn hand_to_team(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let key = work::get(c.state, id)?.card.mirror.as_ref().map(|m| m.key.clone()).unwrap_or_default();
    if let Some(at) = worked::team_task(c.state, &key) {
        return Err(IdeError::invalid(format!("The team works on {key} already, as #{at}.")));
    }
    let so_far = worked::on(c.state, &key);
    let order = c.state.tasks.values().map(|t| t.card.order).max().unwrap_or(0) + 1;
    // The team has it now, whether the person followed it or not.
    if work::get(c.state, id)?.is_aside() {
        work::bring_back(c, id);
    }
    let task = work::get_mut(c.state, id)?;
    let mirror = task.card.mirror.take().ok_or_else(|| IdeError::invalid(format!("#{id} is the team's already.")))?;
    let url = task.card.external.as_ref().and_then(|e| e.url.clone());
    task.ticket =
        Some(Ticket { key: mirror.key.clone(), title: task.card.title.clone(), kind: mirror.issue_type.clone(), url });
    task.card.ticket = Some(mirror.key.clone());
    task.ticket_lookup = None;
    if task.goal.is_empty() {
        task.goal = format!(
            "Jira ticket {}: {}. Read it with jira_read_issue; it is the source of what to build.",
            mirror.key, task.card.title
        );
        if let Some(so_far) = so_far {
            task.goal = format!("{} There is work on it already: {so_far}. Look at that first.", task.goal);
        }
    }
    task.card.order = order;
    task.card.line.clear();
    enter(task, TaskState::Planned, now);
    task.card.revision += 1;
    c.touch(id);
    c.task = Some(id);
    c.next = Some(format!("Write the checks of #{id} from {}: it can't start without them.", mirror.key));
    Ok(())
}
