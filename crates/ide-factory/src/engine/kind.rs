//! The kind of a started factory, corrected by the person.
//!
//! Prompts, landing and proving read the kind from the record, so they follow it from the next turn on.
//! What was asked for in the old kind's way and is not settled yet is asked for again here.

use super::{talk, team, work};
use crate::change::Change;
use crate::design;
use crate::kinds;
use crate::model::*;
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::error::{ErrorData, ErrorKind, KindRefusal};
use ide_core::{IdeError, IdeResult};

/// Begins what a member at work is told when the kind changed.
const TOLD: &str = "The person corrected what kind of software this is: ";

/// Whether its checks are proven by play tests.
pub(super) fn plays(kind: &FactoryKind) -> bool {
    kind.prover == "play"
}

/// The refusal while `task` is in the middle of something that goes by the kind.
pub fn refused(why: KindRefusal, task: u32) -> IdeError {
    let runs = match why {
        KindRefusal::Merging => format!("#{task} is being merged right now."),
        KindRefusal::PlayTest => format!("A play test of #{task} is running."),
        KindRefusal::Check => format!("A check of #{task} is running."),
    };
    IdeError {
        data: Some(ErrorData::KindRefused { why, task }),
        ..IdeError::new(ErrorKind::Unavailable, format!("{runs} Try again when it is done."))
    }
}

/// Whether `message` tells a member at work that the kind changed.
pub fn is_told(message: &Message) -> bool {
    message.author == "Factory" && message.text.starts_with(TOLD)
}

/// Whether the team still has something to prove in it by tests.
fn is_unfinished(task: &TaskRecord) -> bool {
    task.card.state != TaskState::Done && !task.is_mirror() && !task.is_review() && !task.finds && !task.trial
}

/// The checks with a play test that did not prove what is to land. One that passed on a candidate that
/// went back has to pass again.
fn open_checks(task: &TaskRecord) -> impl Iterator<Item = &TaskCheck> {
    let stands = task.candidate().is_some_and(|k| {
        matches!(k.state, CandidateState::Testing | CandidateState::Passed | CandidateState::Integrated)
    });
    task.checks.iter().filter(move |k| k.test.is_some() && !(stands && k.state == CheckState::Passed))
}

/// How many play tests a kind without them would have proven anew.
pub(super) fn open_play_tests(state: &State) -> u32 {
    state.tasks.values().filter(|t| is_unfinished(t)).map(|t| open_checks(t).count() as u32).sum()
}

pub(super) fn set(c: &mut Change<'_>, id: &str) -> IdeResult<()> {
    if c.state.kind == id {
        return Ok(());
    }
    let to = c.kinds.iter().find(|k| k.id == id).cloned();
    let to = to.ok_or_else(|| IdeError::invalid(format!("There is no kind of software called {id}")))?;
    // One that waits to be tried again goes by the new kind then.
    let merges = |k: &EffectKind| matches!(k, EffectKind::Integrate { .. });
    let merging = c.open.iter().filter(|e| e.started_ms.is_some() && merges(&e.kind)).find_map(|e| e.task);
    if let Some(task) = merging {
        return Err(refused(KindRefusal::Merging, task));
    }
    let from = kinds::find(c.kinds, &c.state.kind);
    c.state.kind = to.id.clone();
    c.state.kind_from = Some(KindFrom::Person);
    c.state.stage = c.state.stage.min(to.stages.len().saturating_sub(1) as u32);
    // How Built is filled follows the kind until somebody chose it.
    if let Some(way) = &mut c.state.design_local.way
        && *way == design::way(&from, way.capture.as_deref())
    {
        *way = design::way(&to, way.capture.as_deref());
    }

    let anew = plays(&from) && !plays(&to);
    let tasks: Vec<u32> = c.state.tasks.values().filter(|t| is_unfinished(t)).map(|t| t.card.id).collect();
    let mut told = format!("{TOLD}it is “{}” now, not “{}”.", to.title, from.title);
    if anew {
        told.push_str(
            " What you were told about play tests and about running the game is over. The project's own tests prove a \
             check now: name one for each at the hand-over.",
        );
    }
    for id in tasks {
        let again = if anew { ask_again(c, id)? } else { Vec::new() };
        tell(c, id, &told, &again);
    }
    // What the single tasks said is not the answer to this.
    (c.task, c.message) = (None, None);
    let news = format!("This project is “{}” now. It was “{}”.", to.title, from.title);
    let message = talk::say(c, None, MessageKind::Notice, "Factory", &news);
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    c.next = Some("Members get the rules of the new kind at their next turn.".into());
    Ok(())
}

/// Takes the open play tests of a task back. A candidate that is being tested is given to its Tester
/// again; else the next hand-over names other tests. Answers with those its Builder has to replace.
fn ask_again(c: &mut Change<'_>, id: u32) -> IdeResult<Vec<String>> {
    let Some(task) = c.state.tasks.get_mut(&id) else { return Ok(Vec::new()) };
    let open: Vec<String> = open_checks(task).map(|k| k.id.clone()).collect();
    if open.is_empty() {
        return Ok(open);
    }
    let in_test = task.candidate().is_some_and(|k| k.state == CandidateState::Testing);
    let mut texts = Vec::new();
    for check in task.checks.iter_mut().filter(|k| open.contains(&k.id)) {
        check.test = None;
        texts.push(check.text.clone());
        if in_test {
            check.state = CheckState::NotRun;
            check.note = None;
            check.expected = None;
            check.cause = None;
            check.by = None;
            check.at_ms = None;
            check.proof.clear();
        }
    }
    let now = in_test && task.card.state == TaskState::Testing && !task.is_aside();
    c.touch(id);
    if now {
        work::run_checks(c, id, &open)?;
        return Ok(Vec::new());
    }
    Ok(texts)
}

/// Tells whoever is at work on a task: its session began with the rules of the old kind and keeps them
/// until the task is done.
fn tell(c: &mut Change<'_>, id: u32, told: &str, again: &[String]) {
    let Some(holder) = c.state.tasks.get(&id).and_then(|t| t.holder()).map(str::to_owned) else { return };
    let mut text = told.to_owned();
    if !again.is_empty() {
        text.push_str("\nThese need another test:");
        again.iter().for_each(|check| text.push_str(&format!("\n- {check}")));
    }
    let message = talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    // Only a request is brought up again after a pause.
    let rests = c.state.paused || team::held(c.state, &holder);
    let state = if rests { DeliveryState::Queued } else { DeliveryState::ForInformation };
    talk::send(c, &message, &holder, Some(&holder), state, None);
    c.touch(id);
}
