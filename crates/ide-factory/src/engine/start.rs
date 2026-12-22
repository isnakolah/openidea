//! The first record of a factory, from the accepted review, and what was written into the
//! agreement's files by hand.

use super::{members_of, talk};
use crate::change::Change;
use crate::files::Card;
use crate::limits;
use crate::model::*;
use crate::state::{EffectKind, State, TaskRecord};

/// The record an accepted review begins with.
pub(crate) fn begin(title: &str, setup: &Setup, now: f64) -> State {
    let mut state = State::new(&setup.id, title, &setup.kind.id);
    state.external = setup.external;
    state.plan = Plan { revision: 1, approved_ms: Some(now), changes: Vec::new(), met: None, ..setup.plan.clone() };
    state.delegation = setup.delegation.clone();
    state.team = setup.team.clone();
    state.limits = setup.limits.clone();
    state.ledger.owner = Some(setup.limits.clone());
    state.usage = limits::no_usage(&setup.limits);
    state.sources = setup.sources.clone();
    state.skills = setup.skills.clone();
    state.members = members_of(&state.team, &state.limits);
    state.seen_ms = now;
    state.alive_ms = now;
    for (i, found) in setup.found.iter().filter(|f| f.accepted).enumerate() {
        let id = i as u32 + 1;
        state.tasks.insert(id, taken_over(id, found, now));
        state.next_task = id + 1;
    }
    // A project with finished work is past its first journey.
    let building = state.tasks.values().any(|t| t.card.state == TaskState::Done);
    let stages = setup.kind.stages.len().max(1) as u32;
    state.stage = if building { 4 } else { 2 }.min(stages - 1);
    limits::refresh(&mut state, now);
    state
}

/// A card of the project's history. What nobody recorded is not claimed.
fn taken_over(id: u32, found: &FoundTask, now: f64) -> TaskRecord {
    let mut task = TaskRecord::new(id, &found.title, now);
    task.card.size = found.size;
    task.card.priority = found.priority;
    task.card.external = found.sources.first().cloned();
    let done = found.state >= FoundState::Delivered;
    if done {
        task.card.state = TaskState::Done;
        if !found.who.trim().is_empty() {
            task.card.people = vec![found.who.clone()];
        }
    }
    task.card.line = match found.state {
        FoundState::ToDo => String::new(),
        FoundState::Started => "Begun before the factory started.".into(),
        FoundState::Delivered => "Delivered before the factory started. Nothing recorded shows it was checked.".into(),
        FoundState::Verified => "Done and checked before the factory started.".into(),
    };
    for (n, text) in found.checks.iter().filter(|t| !t.trim().is_empty()).enumerate() {
        task.checks.push(TaskCheck {
            id: format!("c{}", n + 1),
            text: text.trim().into(),
            state: CheckState::NotRun,
            note: done.then(|| "Before the factory started.".into()),
            expected: None,
            candidate: None,
            proof: Vec::new(),
            from_comment: false,
            test: None,
            untested: None,
            cause: None,
            by: None,
            at_ms: None,
        });
    }
    // Accepting the review approves them.
    task.checks_locked = !task.checks.is_empty();
    task
}

/// What the first change says and causes.
pub(crate) fn activated(c: &mut Change<'_>, setup: &Setup) {
    for (id, found) in (1..).zip(setup.found.iter().filter(|f| f.accepted)) {
        let mut text = format!("Taken over from the project's history: {}.", found.origin.trim().trim_end_matches('.'));
        if !found.commits.is_empty() {
            let commits: Vec<String> = found.commits.iter().map(|h| h.chars().take(9).collect()).collect();
            text.push_str(&format!(" Commits: {}.", commits.join(", ")));
        }
        if found.partial {
            text.push_str(" A part of its history is missing.");
        }
        talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    }
    c.effect(None, EffectKind::ResolveSkills);
    if c.state.external == ExternalMode::Inspect {
        return;
    }
    // What the person could not tell comes before the plan: it may change which cards there are.
    let unsure: Vec<String> =
        setup.corrections.iter().filter(|k| k.unsure).map(|k| unsure_line(c.state, setup, k)).collect();
    if !unsure.is_empty() {
        talk::tell_lead(
            c,
            None,
            &format!(
                "Look into this first. The project's history left it open and the person could not tell:\n{}\n\
                 Find out from the repository, correct the cards and record what you decided.",
                unsure.join("\n")
            ),
        );
    }
    let open = c.state.tasks.values().filter(|t| t.card.state != TaskState::Done).count();
    let bare = c.state.tasks.values().filter(|t| t.card.state != TaskState::Done && t.checks.is_empty()).count();
    let mut text = String::from("The plan is approved and the factory is running.");
    text.push_str(if open == 0 {
        " There is no task yet: break the plan into the first ones, each with checks a Tester can run."
    } else {
        " Put Planned in order and add what the plan still lacks."
    });
    if bare > 0 {
        text.push_str(&format!(
            " {} without checks and can't start before you write them.",
            super::view::count(bare, "task is", "tasks are")
        ));
    }
    talk::tell_lead(c, None, &text);
    super::goal::told(c);
}

fn unsure_line(state: &State, setup: &Setup, k: &Correction) -> String {
    let accepted: Vec<&FoundTask> = setup.found.iter().filter(|f| f.accepted).collect();
    let cards: Vec<String> = k
        .tasks
        .iter()
        .filter_map(|id| accepted.iter().position(|f| f.id == *id))
        .map(|i| i as u32 + 1)
        .filter(|id| state.tasks.contains_key(id))
        .map(|id| format!("#{id}"))
        .collect();
    let mut line = format!("- {}", k.question.trim());
    if !cards.is_empty() {
        line.push_str(&format!(" ({})", cards.join(", ")));
    }
    if !k.evidence.is_empty() {
        line.push_str(&format!(" What was found: {}.", k.evidence.join("; ").trim_end_matches('.')));
    }
    line
}

/// Takes over what somebody wrote into a card file, as far as the card is still open: it has not
/// started and its checks are not approved. Where it may work and what it waits for is decided
/// in the app only. Returns whether the file now says what the record says.
pub(crate) fn adopt(c: &mut Change<'_>, card: &Card) -> bool {
    let Some(task) = c.state.tasks.get_mut(&card.id) else { return false };
    if task.card.state != TaskState::Planned || task.started_ms.is_some() || task.is_aside() || task.is_mirror() {
        return false;
    }
    let now = Card::of(task);
    let same_places = now.may_touch == card.may_touch
        && now.must_not_touch == card.must_not_touch
        && now.after == card.after
        && now.person_judges == card.person_judges;
    if !same_places || card.title.trim().is_empty() || task.checks_locked && now.checks != card.checks {
        return false;
    }
    task.card.title = card.title.trim().into();
    task.card.size = card.size;
    task.card.priority = card.priority;
    task.goal.clone_from(&card.goal);
    task.includes.clone_from(&card.includes);
    task.excludes.clone_from(&card.excludes);
    if now.checks != card.checks {
        task.checks = super::work::new_checks(&task.checks, &card.checks);
    }
    let id = card.id;
    talk::say(c, Some(id), MessageKind::ManualEdit, "You", "Changed the card in its file.");
    true
}

/// A file of the agreement holds something the factory did not write and can't take over. It is
/// said once for each content; the file stays as it is.
pub(crate) fn edited_by_hand(c: &mut Change<'_>, path: &str, digest: &str) {
    let text = format!(
        "`{}/{path}` was changed by hand. The factory goes by its own record and leaves the file as it is. \
         Say here what should change, or delete the file to have it written again.",
        crate::policy::AGREEMENT
    );
    if c.state.book.said.get(path).is_none_or(|d| d != digest) {
        c.state.book.said.insert(path.into(), digest.into());
        talk::say(c, None, MessageKind::Notice, "Factory", &text);
    }
}

/// Something about the project's files the person should know, said once.
pub(crate) fn say_once(c: &mut Change<'_>, about: &str, text: &str) {
    if c.state.book.said.insert(about.into(), String::new()).is_none() {
        talk::say(c, None, MessageKind::Notice, "Factory", text);
    }
}
