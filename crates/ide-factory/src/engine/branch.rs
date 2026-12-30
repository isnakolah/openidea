//! The branch of the factory's own repository, changed by the person after the start.
//!
//! [`Delegation::branch`] decides where work there starts and lands. What was begun before a change keeps the
//! branch it began on ([`TaskCard::from_branch`]), unless the host finds that there is nothing of its own in it
//! yet: then its branch and folder are made anew ([`TaskCard::starts_over`]).

use super::{kind, repositories, review, talk, team, work};
use crate::change::Change;
use crate::model::*;
use crate::state::{Effect, EffectKind, State, TaskRecord};
use ide_core::error::KindRefusal;
use ide_core::{IdeError, IdeResult};

fn starts_over(k: &EffectKind) -> bool {
    matches!(k, EffectKind::StartOver { .. })
}

/// Whether something of it is on the branch the factory works from now, or is being made there.
fn is_begun(c: &Change<'_>, t: &TaskRecord) -> bool {
    if t.left.iter().any(|l| l.repository == HOME) {
        return true;
    }
    // An attempt that was cut off may have made its branch before the record has it.
    let starting = |e: &Effect| {
        e.task == Some(t.card.id)
            && matches!(e.kind, EffectKind::StartWork { .. })
            && (e.started_ms.is_some() || e.attempts > 0)
    };
    let dropped = t.quick.as_ref().and_then(|q| q.dropped.as_ref()).is_some_and(|d| d.branch.is_some());
    let made = t.workspace.path.is_some() || t.workspace.branch.is_some() || dropped;
    t.repository().is_none() && (made || c.open.iter().any(starting))
}

/// Whether the record knows of nothing that would be lost. What Git has is for the host to say.
pub fn may_start_over(t: &TaskRecord) -> bool {
    t.repository().is_none()
        && t.card.state != TaskState::Done
        && !t.is_mirror()
        && t.candidates.is_empty()
        && t.card.pull_request.is_none()
        && t.landing.is_none()
        && t.left.is_empty()
        && t.start_commit.is_none()
        && t.left_patch.is_none()
        && t.workspace.on.is_none()
}

/// What a change of the branch is about: the team's open work of home that has begun on the present one.
pub fn under_way(state: &State) -> impl Iterator<Item = &TaskRecord> {
    let made = |t: &TaskRecord| t.workspace.path.is_some() || t.workspace.branch.is_some();
    state.tasks.values().filter(move |t| {
        t.repository().is_none()
            && !t.is_mirror()
            && !t.is_aside()
            && t.card.state != TaskState::Done
            && t.card.from_branch.is_none()
            && made(t)
    })
}

/// [`FactoryAction::SetBranch`]. The host has looked that there is such a branch.
pub(super) fn set(c: &mut Change<'_>, branch: &str) -> IdeResult<()> {
    let to = repositories::branch_name(branch)?;
    if c.state.delegation.branch == to {
        return Ok(());
    }
    let own = |t: &&TaskRecord| t.repository().is_none() && t.workspace.branch.as_ref() == Some(&to);
    if let Some(t) = c.state.tasks.values().find(own) {
        return Err(IdeError::invalid(format!("`{to}` is the branch of {}.", super::outside::called(t))));
    }
    // One that waits to be tried again lands by its own branch then.
    let merges = |k: &EffectKind| matches!(k, EffectKind::Integrate { .. });
    if let Some(task) = c.open.iter().filter(|e| e.started_ms.is_some() && merges(&e.kind)).find_map(|e| e.task) {
        return Err(kind::refused(KindRefusal::Merging, task));
    }
    if c.pending(None, |k| matches!(k, EffectKind::RestoreVersion { .. })) {
        return Err(IdeError::unavailable(
            "The product is going back to a version right now. Try again when it is done.",
        ));
    }
    let from = std::mem::replace(&mut c.state.delegation.branch, to.clone());
    // Where a pull request starts from is named by the project's workflow.
    let by_pull_request = review::by_pull_request(c.state, None);

    let ids: Vec<u32> = c.state.tasks.values().filter(|t| !t.is_mirror()).map(|t| t.card.id).collect();
    for id in ids {
        let t = &c.state.tasks[&id];
        match t.card.from_branch.as_deref() {
            Some(began) if began == to => {
                c.drop_pending(Some(id), starts_over);
                let t = work::get_mut(c.state, id)?;
                (t.card.from_branch, t.card.starts_over) = (None, false);
                c.touch(id);
            }
            Some(_) => {}
            None if is_begun(c, t) => {
                let looks = !by_pull_request && may_start_over(t);
                let t = work::get_mut(c.state, id)?;
                (t.card.from_branch, t.card.starts_over) = (Some(from.clone()), looks);
                c.touch(id);
                if looks {
                    look(c, id);
                }
            }
            None => {}
        }
    }

    let mut news = format!("The factory works from `{to}` now, not from `{from}`.");
    if !by_pull_request {
        news.push_str(" New work starts there and lands there. A task with work of its own finishes on its branch.");
    }
    let message = talk::say(c, None, MessageKind::Notice, "Factory", &news);
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    Ok(())
}

/// Has the host see whether there is anything of its own in the task.
fn look(c: &mut Change<'_>, id: u32) {
    if !c.pending(Some(id), starts_over) {
        let member = c.state.tasks[&id].holder().map(str::to_owned);
        c.effect(Some(id), EffectKind::StartOver { member });
    }
}

/// Those that still wait are looked at again when the factory opens: no turn outlives the host.
pub(super) fn resume(c: &mut Change<'_>) {
    let waiting: Vec<u32> = c.state.tasks.values().filter(|t| t.card.starts_over).map(|t| t.card.id).collect();
    for id in waiting {
        look(c, id);
    }
}

/// The host made the task's branch and folder anew from `onto`, or there were none yet.
pub fn started_over(c: &mut Change<'_>, id: u32, onto: &str) -> IdeResult<()> {
    let is_current = c.state.delegation.branch == onto;
    let t = work::get_mut(c.state, id)?;
    let holder = t.holder().map(str::to_owned);
    let waited = t.card.starts_over;
    let began = (!is_current).then(|| onto.to_owned());
    (t.card.from_branch, t.card.starts_over) = (began, !is_current);
    c.touch(id);
    if !is_current {
        // The branch was changed once more while the host was at it.
        c.effect(Some(id), EffectKind::StartOver { member: holder });
        return Ok(());
    }
    if !waited {
        return Ok(());
    }
    let said = format!("Started over from `{onto}`: it had nothing of its own yet.");
    let message = talk::say(c, Some(id), MessageKind::Notice, "Factory", &said);
    if let Some(holder) = holder {
        // Only a request is brought up again after a pause.
        let rests = c.state.paused || team::held(c.state, &holder);
        let state = if rests { DeliveryState::Queued } else { DeliveryState::ForInformation };
        talk::send(c, &message, &holder, Some(&holder), state, None);
    }
    Ok(())
}

/// There is work of its own in it, so it stays on the branch it began on.
pub fn stays(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let t = work::get_mut(c.state, id)?;
    if std::mem::take(&mut t.card.starts_over) {
        c.touch(id);
    }
    Ok(())
}

/// It could not be made anew: nothing of it was changed, and it goes on as it was.
pub(super) fn not_started_over(c: &mut Change<'_>, id: u32, why: &str) -> IdeResult<()> {
    let from = c.state.branch_of(work::get(c.state, id)?);
    if work::get(c.state, id)?.card.starts_over {
        stays(c, id)?;
        let why = why.trim().trim_end_matches('.');
        talk::say(c, Some(id), MessageKind::Notice, "Factory", &format!("It stays on `{from}`: {why}."));
    }
    Ok(())
}

/// The branch a version of home landed on, as far as the record says.
fn landed_on(state: &State, mut number: u32) -> Option<&str> {
    // Each goes back to an earlier one.
    loop {
        let v = state.versions.iter().find(|v| v.number == number)?;
        match (v.task, v.restores) {
            (Some(task), _) => return state.tasks.get(&task)?.landing.as_ref().map(|l| l.branch.as_str()),
            (None, Some(earlier)) if earlier < number => number = earlier,
            _ => return None,
        }
    }
}

/// Going back to a version of another branch would take away everything that is only on this one.
pub(super) fn may_restore(state: &State, version: &Version) -> IdeResult<()> {
    let now = &state.delegation.branch;
    match landed_on(state, version.number).filter(|on| version.repository.is_none() && on != now) {
        None => Ok(()),
        Some(on) => Err(IdeError::invalid(format!(
            "Version {} is on `{on}`, and the factory works from `{now}` now.",
            version.number
        ))),
    }
}
