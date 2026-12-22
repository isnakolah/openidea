//! From a plan to its outcome: the Lead is asked for more work before the board runs dry, and the
//! goal is met only when the record shows it.

use super::view::{count, listed, number_word};
use super::{decide, talk};
use crate::change::Change;
use crate::model::*;
use crate::policy::denied;
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};

const MINUTE: f64 = 60_000.0;
/// A board where nothing moves is brought up again after this.
const STILL_MS: f64 = 30.0 * MINUTE;
/// Times it is brought up before the person hears of it.
const ASKED_AGAIN: u32 = 2;
/// Finished work between two looks back.
const LOOK_BACK: usize = 10;

/// When the Lead was last asked for more work, and about which board.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Fed {
    /// Revision of the plan and finished tasks then: the same board is not brought up twice.
    pub plan: u32,
    pub done: usize,
    pub at_ms: f64,
    /// Times this same board was brought up again.
    pub again: u32,
    pub message: Option<String>,
}

fn done(state: &State) -> usize {
    state.tasks.values().filter(|t| t.card.state == TaskState::Done).count()
}

fn ahead(state: &State) -> usize {
    state.tasks.values().filter(|t| t.card.state == TaskState::Planned && !t.is_aside() && !t.is_mirror()).count()
}

fn at_work(state: &State) -> bool {
    let open = |t: &TaskRecord| {
        !matches!(t.card.state, TaskState::Planned | TaskState::Done) && !t.is_aside() && !t.is_mirror()
    };
    state.tasks.values().any(open)
}

/// The plan is approved and not delivered yet, and somebody is there to go on with it.
fn unfinished(state: &State) -> bool {
    !state.paused
        && state.plan.approved_ms.is_some()
        && state.plan.met.is_none()
        && !state.plan.outcome.trim().is_empty()
        && state.members.iter().any(|m| m.role == Role::Lead && !unavailable(m.state))
}

/// Whether the team still has a goal to go for, also while its board is empty.
pub fn goes_on(state: &State) -> bool {
    !state.paused
        && state.plan.approved_ms.is_some()
        && state.plan.met.is_none()
        && !state.plan.outcome.trim().is_empty()
        && !state.book.fed.as_ref().is_some_and(|fed| fed.again > ASKED_AGAIN)
}

fn unavailable(state: MemberState) -> bool {
    matches!(state, MemberState::Gone | MemberState::NotAnswering)
}

/// The Lead has just been told about the board as it is.
pub(super) fn told(c: &mut Change<'_>) {
    c.state.book.fed =
        Some(Fed { plan: c.state.plan.revision, done: done(c.state), at_ms: c.now_ms, again: 0, message: None });
}

/// The request before is still on its way, so another one would only pile up.
fn on_its_way(state: &State, fed: &Fed, now: f64) -> bool {
    let open = |d: &Delivery| match d.state {
        DeliveryState::Queued => true,
        DeliveryState::PickedUp => now - d.at_ms < STILL_MS,
        _ => false,
    };
    fed.message.as_deref().and_then(|id| state.message(id)).is_some_and(|m| m.deliveries.iter().any(open))
}

/// Asks the Lead for the next tasks when fewer wait than there are places to build in. Once for
/// each finished task or change of the plan, so an answer of "nothing more now" holds until then.
pub(super) fn feed(c: &mut Change<'_>) {
    if !unfinished(c.state) || ahead(c.state) >= (c.state.limits.builders as usize).max(1) {
        return;
    }
    let (plan, finished) = (c.state.plan.revision, done(c.state));
    let known = c.state.book.fed.clone().unwrap_or_default();
    if c.state.book.fed.is_some() && (known.plan, known.done) == (plan, finished)
        || on_its_way(c.state, &known, c.now_ms)
    {
        return;
    }
    let waits = match ahead(c.state) {
        0 => "Planned is empty".to_owned(),
        n => format!("Planned is down to {}", number_word(n, false)),
    };
    ask(c, &waits, 0);
}

fn ask(c: &mut Change<'_>, why: &str, again: u32) {
    let (plan, finished) = (c.state.plan.revision, done(c.state));
    let mut text = format!("{why} and {}.", count(finished, "task is done", "tasks are done").to_lowercase());
    if !c.state.plan.in_scope.is_empty() {
        text.push_str(" The plan puts in scope:\n");
        for item in &c.state.plan.in_scope {
            text.push_str(&format!("- {item}\n"));
        }
    }
    text.push_str(
        "\nAdd what is still missing with board_propose. If everything is built, add a task with findings: true that \
         tries the whole product as it is now; when it has passed, close the goal with board_lead finishGoal. If more \
         work has to wait for something, end your turn: you are asked again when a task is done.",
    );
    let message = talk::tell_lead(c, None, &text);
    c.state.book.fed = Some(Fed { plan, done: finished, at_ms: c.now_ms, again, message: Some(message) });
}

/// Nothing is planned, nothing is built and nobody was asked anything: without this the factory
/// would stand still in silence.
pub(super) fn still(c: &mut Change<'_>) {
    if !unfinished(c.state) || ahead(c.state) > 0 || at_work(c.state) || c.state.waiting().next().is_some() {
        return;
    }
    let Some(fed) = c.state.book.fed.clone() else { return };
    if c.now_ms - fed.at_ms < STILL_MS || on_its_way(c.state, &fed, c.now_ms) || fed.again > ASKED_AGAIN {
        return;
    }
    if fed.again < ASKED_AGAIN {
        ask(c, "Nothing is planned or being built, the goal is not met", fed.again + 1);
        return;
    }
    c.state.book.fed = Some(Fed { again: fed.again + 1, at_ms: c.now_ms, ..fed });
    decide::tell_person(
        c,
        "The factory has nothing to do",
        "The board is empty, the goal is not met and the Lead added nothing when it was asked. Write to the Lead what \
         should happen next.",
    );
}

/// Why a task proves nothing about the goal; `None` when it does.
fn unproven(task: &TaskRecord) -> Option<String> {
    let id = task.card.id;
    if task.card.state != TaskState::Done {
        return Some(format!("#{id} is not done"));
    }
    if task.checks.is_empty() || task.checks.iter().any(|k| k.state != CheckState::Passed) {
        return Some(format!("nothing recorded shows that #{id} was checked"));
    }
    None
}

/// The Lead closes the goal. Its word is not enough: every line of the scope needs finished,
/// checked work, and the product as it is now has to have been tried as a whole.
pub(super) fn finish(c: &mut Change<'_>, items: Vec<GoalItem>, note: &str) -> IdeResult<()> {
    if c.state.plan.met.is_some() {
        return Ok(());
    }
    if c.state.plan.approved_ms.is_none() {
        return Err(IdeError::invalid("There is no approved plan to finish."));
    }
    let open: Vec<String> = c
        .state
        .tasks
        .values()
        .filter(|t| t.card.state != TaskState::Done && !t.is_aside() && !t.is_mirror())
        .map(|t| format!("#{}", t.card.id))
        .collect();
    if !open.is_empty() {
        return Err(denied(format!(
            "{} still open. Finish them, or set aside what the goal does not need.",
            are(&open)
        )));
    }
    let same = |a: &str, b: &str| a.trim().eq_ignore_ascii_case(b.trim());
    let scope = &c.state.plan.in_scope;
    let missing: Vec<&String> = scope.iter().filter(|line| !items.iter().any(|i| same(&i.text, line))).collect();
    if !missing.is_empty() {
        return Err(denied(format!("Say which tasks deliver this part of the plan: {}.", listed(&missing))));
    }
    if items.is_empty() {
        return Err(IdeError::invalid("Name what was delivered, each with the tasks that prove it."));
    }
    let mut wrong = Vec::new();
    for item in &items {
        if item.tasks.is_empty() {
            wrong.push(format!("“{}” names no task", item.text));
        }
        for id in &item.tasks {
            match c.state.tasks.get(id) {
                None => wrong.push(format!("there is no task #{id}")),
                Some(task) => wrong.extend(unproven(task)),
            }
        }
    }
    wrong.dedup();
    if !wrong.is_empty() {
        return Err(denied(format!("The goal is not proven yet: {}.", wrong.join("; "))));
    }
    let version = c.state.versions.iter().find(|v| v.current).map(|v| (v.number, v.at_ms));
    if let Some((number, at_ms)) = version {
        let tried = c.state.tasks.values().any(|t| {
            t.finds
                && unproven(t).is_none()
                && t.started_ms.is_some_and(|s| s >= at_ms)
                && t.checks.iter().any(|k| !k.proof.is_empty())
        });
        if !tried {
            return Err(denied(format!(
                "Nobody has tried the whole product as it is at Version {number}. Add a task with findings: true whose \
                 checks run it from the start to the end, and close the goal when it has passed."
            )));
        }
    }
    let (now, by) = (c.now_ms, c.author());
    let outcome = c.state.plan.outcome.trim().to_owned();
    c.state.plan.met = Some(GoalMet {
        at_ms: now,
        by: by.clone(),
        note: note.trim().into(),
        version: version.map(|(number, _)| number),
        items,
    });
    let text = match note.trim() {
        "" => format!("The goal is met: {outcome}"),
        note => format!("The goal is met: {outcome}\n{note}"),
    };
    c.message = Some(talk::say(c, None, MessageKind::Notice, &by, &text));
    c.effect(None, EffectKind::Notify { title: "The goal is met".into(), text: outcome, decision: None });
    c.next = Some("The person has been told. Nothing more is asked of the team until the plan changes.".into());
    look_back(c, true);
    Ok(())
}

fn are(tasks: &[String]) -> String {
    format!("{} {}", listed(tasks), if tasks.len() == 1 { "is" } else { "are" })
}

/// A look back at every tenth finished task and at the end: what is proposed goes to the Lead,
/// who carries out what is its own to decide.
pub(super) fn look_back(c: &mut Change<'_>, end: bool) {
    let from = c.state.retros.iter().map(|r| r.to_ms).fold(0.0, f64::max);
    let since = c.state.tasks.values().filter(|t| t.done_ms.is_some_and(|d| d > from)).count();
    if since == 0 || since < LOOK_BACK && !end {
        return;
    }
    let Ok(mut retro) = crate::retro::make(c.state, from, c.now_ms) else { return };
    retro.asked_by = "Factory".into();
    let proposals = retro.proposals.clone();
    c.state.retros.push(retro);
    if proposals.is_empty() {
        return;
    }
    let mut text = format!("A look back at the last {since} finished tasks proposes:\n");
    for p in &proposals {
        text.push_str(&format!("- {} ({}): {}\n", p.title, p.id, p.why));
    }
    text.push_str(
        "\nAnswer each with board_lead answerProposal {proposal, approve}. What only the person may change stays for them.",
    );
    talk::tell_lead(c, None, &text);
}
