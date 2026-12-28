//! A tracker the person leaves out of the factory: nothing is asked of it any more, and its cards
//! leave the board. What somebody has begun stays, and everything comes back with the tracker.

use super::{Change, parts, work, worked};
use crate::model::*;
use crate::setup::{bring_back, is_left_out, leave_out, source, waiting};
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};

/// Leaves the tracker `id` out, or with `out` false has it read again.
pub fn set_left_out(c: &mut Change<'_>, id: &str, out: bool) -> IdeResult<()> {
    let Some((_, provider)) = source::TRACKERS.iter().find(|(tracker, _)| *tracker == id) else {
        return Err(IdeError::invalid("Only a tracker can be left out"));
    };
    let at = c.state.sources.iter().position(|s| s.id == id).unwrap_or_else(|| {
        c.state.sources.push(waiting(id));
        c.state.sources.len() - 1
    });
    let source = &mut c.state.sources[at];
    if is_left_out(source) == out {
        return Ok(());
    }
    if out {
        leave_out(source);
    } else {
        bring_back(source);
    }

    let reason = format!("You left {provider} out");
    let is_its = |t: &TaskRecord| t.card.external.as_ref().is_some_and(|e| e.provider == *provider);
    let set_aside_then = |t: &TaskRecord| t.is_aside() && t.card.hold.as_ref().is_some_and(|h| h.text == reason);
    let cards: Vec<u32> = c
        .state
        .tasks
        .values()
        .filter(|t| if out { is_its(t) && !is_begun(c.state, t) && !t.is_aside() } else { set_aside_then(t) })
        .map(|t| t.card.id)
        .filter(|id| !out || parts::open_parts(c.state, *id).is_empty())
        .collect();
    for id in cards {
        if out {
            work::set_aside(c, id, &reason)?;
        } else {
            work::take_back(c, id)?;
        }
    }
    Ok(())
}

/// Somebody works on it or did: the team, or the person in a branch, a conversation or a pull request.
fn is_begun(state: &State, t: &TaskRecord) -> bool {
    let card = &t.card;
    if t.is_review() || card.own.is_some() || card.state == TaskState::Done {
        return true;
    }
    match &card.mirror {
        // Its column is Jira's, so it says nothing about work here.
        Some(mirror) => !mirror.pull_requests.is_empty() || worked::on(state, &mirror.key).is_some(),
        None => card.state != TaskState::Planned || t.started_ms.is_some() || !t.candidates.is_empty(),
    }
}
