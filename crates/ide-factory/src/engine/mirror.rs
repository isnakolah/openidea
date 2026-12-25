//! Jira tickets on the board as Jira has them. The host reads the person's tickets every few
//! minutes and [`sync`] keeps one card per ticket in the column its status maps to; nobody on
//! the team works on such a card until the person hands it over ([`hand_to_team`]).

use super::work::{self, enter};
use super::{Change, outside, parts, worked};
use crate::model::*;
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};

/// Moves of a ticket that are kept; the oldest goes first.
const MOVES: usize = 50;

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

/// The status of ticket `key` as `task` knows it.
fn known<'a>(task: &'a TaskRecord, key: &str) -> Option<&'a str> {
    let shown = task.card.mirror.as_ref().filter(|m| m.key == key).map(|m| m.status.as_str());
    shown.or_else(|| task.ticket_read.as_ref().filter(|r| r.key == key).map(|r| r.status.as_str()))
}

/// Writes a move down, unless it is there already: the host may have found it in Jira's history
/// before it read the status.
fn note(task: &mut TaskRecord, of: TicketMove) {
    let moves = &mut task.ticket_moves;
    if of.from.as_ref() == Some(&of.to) || moves.last().is_some_and(|m| m.to == of.to) {
        return;
    }
    moves.push(of);
    let extra = moves.len().saturating_sub(MOVES);
    moves.drain(..extra);
}

/// A move in Jira that was not made from here, as Jira's history has it.
#[derive(Clone, Debug, PartialEq)]
pub struct SeenMove {
    pub key: String,
    pub from: Option<String>,
    pub to: String,
    /// `Lead` for a step of the factory's own workflow.
    pub by: TicketMover,
    pub who: Option<String>,
    pub at_ms: f64,
}

/// Which of `tickets` (key and status) are in another status than the board knows, and whether the
/// factory may have moved them: it does when a pull request opens and when it is merged.
pub fn moved_since(state: &State, tickets: &[(String, String)]) -> Vec<(String, bool)> {
    let of = |(key, status): &(String, String)| {
        let differs = |t: &&TaskRecord| known(t, key).is_some_and(|k| k != status);
        let mut found = state.tasks.values().filter(differs).peekable();
        found.peek()?;
        Some((key.clone(), found.any(|t| t.card.pull_request.is_some())))
    };
    tickets.iter().filter_map(of).collect()
}

/// Writes down who moved tickets, before [`sync`] takes in where they are.
pub fn moves_seen(c: &mut Change<'_>, seen: &[SeenMove]) -> IdeResult<()> {
    for of in seen {
        let differs = |t: &&TaskRecord| known(t, &of.key).is_some_and(|k| k != of.to);
        let tasks: Vec<u32> = c.state.tasks.values().filter(differs).map(|t| t.card.id).collect();
        for id in tasks {
            let task = work::get_mut(c.state, id)?;
            let from = of.from.clone().or_else(|| known(task, &of.key).map(str::to_owned));
            let (to, who) = (of.to.clone(), of.who.clone());
            note(task, TicketMove { from, to, by: of.by, who, at_ms: of.at_ms });
            c.touch(id);
        }
    }
    Ok(())
}

/// The ticket is in another status than it was: somebody moved it, and nobody knows who.
fn changed(task: &mut TaskRecord, ticket: &MirroredTicket, now: f64) {
    let Some(from) = known(task, &ticket.mirror.key).map(str::to_owned) else { return };
    // The factory itself moves the ticket when its pull request opens and when it is merged.
    let own = !task.is_mirror() && matches!(task.card.state, TaskState::Review | TaskState::Done);
    let by = if own { TicketMover::Lead } else { TicketMover::Outside };
    note(task, TicketMove { from: Some(from), to: ticket.mirror.status.clone(), by, who: None, at_ms: now });
}

/// Whether this may be the sub-task that Jira just made for a part: who has it is known in a moment, and
/// until then it gets no card of its own.
fn is_awaited(state: &State, ticket: &MirroredTicket) -> bool {
    let Some(above) = ticket.mirror.parent.as_deref() else { return false };
    let waits = |t: &&TaskRecord| !t.is_aside() && parts::wants_sub_task(state, t);
    let whole = state.tasks.values().filter(|t| parts::is_parent(t) && outside::called(t) == above);
    whole.flat_map(|t| &t.parts).filter_map(|id| state.tasks.get(id)).any(|t| waits(&t))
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
                let task = work::get_mut(c.state, *id)?;
                changed(task, ticket, now);
                if outside::ticket(task, ticket, now) {
                    c.touch(*id);
                }
            }
        }
        let found = c.state.tasks.values().find(|t| t.card.mirror.as_ref().is_some_and(|m| m.key == key));
        let id = match found {
            Some(t) => t.card.id,
            // The team's own card stands for it.
            None if !ours.is_empty() => continue,
            None if is_awaited(c.state, ticket) => continue,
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
        changed(task, ticket, now);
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
    moved_by(c, moved, TicketMover::You)
}

/// [`moved`], by the person or by the Lead on their word.
pub(super) fn moved_by(c: &mut Change<'_>, moved: &MovedTicket, by: TicketMover) -> IdeResult<()> {
    let now = c.now_ms;
    let of = |t: &TaskRecord| t.card.mirror.as_ref().is_some_and(|m| m.key == moved.key) || owned(t, &moved.key);
    let found: Vec<u32> = c.state.tasks.values().filter(|t| of(t)).map(|t| t.card.id).collect();
    if by == TicketMover::Lead || !found.is_empty() {
        outside::went_out(c.state, || format!("{} was moved to {} in Jira", moved.key, moved.status));
    }
    for id in found {
        let task = work::get_mut(c.state, id)?;
        let external = task.card.external.as_ref().filter(|e| e.label == moved.key).and_then(|e| e.state.clone());
        let from = known(task, &moved.key).map(str::to_owned).or(external);
        note(task, TicketMove { from, to: moved.status.clone(), by, who: None, at_ms: now });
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
pub fn unchanged(state: &State, tickets: &[MirroredTicket]) -> bool {
    let shown = |k: &MirroredTicket| {
        let mut ours = state.tasks.values().filter(|t| owned(t, &k.mirror.key)).peekable();
        let own = ours.peek().is_some();
        if own && !ours.all(|t| outside::is_read(t, k)) {
            return false;
        }
        let mut cards = state.tasks.values().filter(|t| t.card.mirror.as_ref().is_some_and(|m| m.key == k.mirror.key));
        if cards.clone().next().is_none() && (own || is_awaited(state, k)) {
            return true;
        }
        cards.any(|t| t.card.mirror.as_ref() == Some(&k.mirror) && t.card.title == k.title && t.card.state == k.state)
    };
    let still = |m: &Mirror| m.gone || tickets.iter().any(|k| k.mirror.key == m.key);
    tickets.iter().all(shown) && state.tasks.values().filter_map(|t| t.card.mirror.as_ref()).all(still)
}

/// The ticket `key` as its card on the board has it.
pub(super) fn ticket(state: &State, key: &str) -> Option<Ticket> {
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
    if worked::team_task(c.state, &key).is_some() {
        return Err(IdeError::invalid(format!("The team works on {key} already.")));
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
    c.next = Some(format!("Write the checks of #{id} from its ticket: it can't start without them."));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::project;
    use crate::engine::{on_word, settle};
    use crate::state::Actor;

    struct Board {
        state: State,
        now: f64,
    }

    impl Board {
        /// A ticket of the person's in To Do.
        fn new() -> Self {
            let mut b = Self { state: project(1, 1), now: 1e12 };
            b.read("To Do", TaskState::Planned);
            b
        }

        fn change(&mut self, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) {
            self.now += 1000.0;
            let mut c = Change::new(&mut self.state, &Actor::Host, self.now);
            f(&mut c).unwrap();
            settle(&mut c);
        }

        fn read(&mut self, status: &str, state: TaskState) {
            let ticket = MirroredTicket {
                title: "Late orders are accepted".into(),
                url: "https://jira.example.org/browse/CRT-733".into(),
                state,
                mirror: Mirror {
                    kind: MirrorKind::Assigned,
                    key: "CRT-733".into(),
                    status: status.into(),
                    category: None,
                    issue_type: None,
                    assignee: None,
                    updated: None,
                    pull_requests: vec![],
                    comments: None,
                    gone: false,
                    parent: None,
                },
                last_comment: None,
            };
            self.change(|c| sync(c, vec![ticket]));
        }

        fn step(&mut self, status: &str, by: TicketMover) {
            let to = MovedTicket {
                key: "CRT-733".into(),
                status: status.into(),
                category: None,
                state: TaskState::Building,
            };
            self.change(|c| moved_by(c, &to, by));
        }

        fn moves(&self) -> Vec<(Option<&str>, &str, TicketMover, Option<&str>)> {
            let all = self.state.tasks.values().flat_map(|t| &t.ticket_moves);
            all.map(|m| (m.from.as_deref(), m.to.as_str(), m.by, m.who.as_deref())).collect()
        }
    }

    #[test]
    fn every_move_is_kept_once_with_who_made_it() {
        let mut b = Board::new();
        assert!(b.moves().is_empty(), "a ticket that is new on the board was not moved");
        b.step("In Progress", TicketMover::You);
        b.read("In Progress", TaskState::Building);
        assert_eq!(b.moves(), [(Some("To Do"), "In Progress", TicketMover::You, None)]);
        assert_eq!(b.state.outward.as_deref(), Some("CRT-733 was moved to In Progress in Jira"));

        b.step("Review", TicketMover::Lead);
        // Somebody else moves it on, and Jira's history says who.
        assert_eq!(moved_since(&b.state, &[("CRT-733".into(), "Testing".into())]), [("CRT-733".to_owned(), false)]);
        let seen = SeenMove {
            key: "CRT-733".into(),
            from: Some("Review".into()),
            to: "Testing".into(),
            by: TicketMover::Outside,
            who: Some("Noor Bakr".into()),
            at_ms: 5.0,
        };
        b.change(|c| moves_seen(c, std::slice::from_ref(&seen)));
        b.change(|c| moves_seen(c, &[seen]));
        b.read("Testing", TaskState::Testing);
        // The history of the next one could not be read.
        b.read("Done", TaskState::Done);
        assert_eq!(
            b.moves()[1..],
            [
                (Some("In Progress"), "Review", TicketMover::Lead, None),
                (Some("Review"), "Testing", TicketMover::Outside, Some("Noor Bakr")),
                (Some("Testing"), "Done", TicketMover::Outside, None),
            ]
        );
        assert!(moved_since(&b.state, &[("CRT-733".into(), "Done".into())]).is_empty());
        assert_eq!(b.state.outward.as_deref(), Some("CRT-733 was moved to In Progress in Jira"), "the first one stays");
    }

    #[test]
    fn what_the_lead_moves_on_the_persons_word_is_the_leads() {
        let mut b = Board::new();
        let asked = AskedFor { message: "m1".into(), words: "Move CRT-733 to Review.".into() };
        let to =
            MovedTicket { key: "CRT-733".into(), status: "Review".into(), category: None, state: TaskState::Review };
        b.change(|c| on_word::ticket_moved(c, "Lead", &asked, "To Do", &to));
        assert_eq!(b.moves(), [(Some("To Do"), "Review", TicketMover::Lead, None)]);
    }

    #[test]
    fn only_the_newest_moves_are_kept() {
        let mut b = Board::new();
        for at in 0..MOVES + 5 {
            b.step(&format!("Step {at}"), TicketMover::You);
        }
        assert_eq!(b.moves().len(), MOVES);
        assert_eq!(b.moves()[0].1, "Step 5");
    }
}
