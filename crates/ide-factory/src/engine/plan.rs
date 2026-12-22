//! The person's edits of the plan.

use super::work::stale;
use super::{talk, view::listed};
use crate::change::Change;
use crate::files;
use crate::model::*;
use ide_core::{IdeError, IdeResult};

pub(super) fn edit(c: &mut Change<'_>, revision: u32, change: PlanChange) -> IdeResult<()> {
    let before = c.state.plan.clone();
    if before.revision != revision {
        return Err(stale(format!(
            "The plan has changed since you read it (revision {}, you have {revision}). Read it again.",
            before.revision
        )));
    }
    let mut plan = before.clone();
    let line = |slot: &mut String, new: Option<String>| {
        if let Some(new) = new {
            *slot = new.trim().into();
        }
    };
    line(&mut plan.outcome, change.outcome);
    line(&mut plan.summary, change.summary);
    line(&mut plan.first_working, change.first_working);
    line(&mut plan.riskiest, change.riskiest);
    let lines = |slot: &mut Vec<String>, new: Option<Vec<String>>| {
        if let Some(new) = new {
            *slot = new.into_iter().map(|l| l.trim().to_owned()).filter(|l| !l.is_empty()).collect();
        }
    };
    lines(&mut plan.in_scope, change.in_scope);
    lines(&mut plan.later, change.later);
    lines(&mut plan.out_of_scope, change.out_of_scope);
    if plan.outcome.is_empty() && !before.outcome.is_empty() {
        return Err(IdeError::invalid("The plan needs an outcome"));
    }
    match change.text {
        Some(text) => plan.text = text.trim_end().into(),
        None => plan.text = files::plan_text(&before, &plan),
    }
    if plan == before {
        return Ok(());
    }
    let mut what = Vec::new();
    for (name, differs) in [
        ("the outcome", plan.outcome != before.outcome),
        ("the summary", plan.summary != before.summary),
        ("the first thing that works", plan.first_working != before.first_working),
        ("the riskiest part", plan.riskiest != before.riskiest),
        ("what is in scope", plan.in_scope != before.in_scope),
        ("what comes later", plan.later != before.later),
        ("what is not in scope", plan.out_of_scope != before.out_of_scope),
    ] {
        if differs {
            what.push(name);
        }
    }
    if what.is_empty() {
        what.push("the text");
    }
    plan.revision += 1;
    plan.approved_ms = Some(c.now_ms);
    plan.met = None;
    c.state.plan = plan;
    // What is being tried is the plan before.
    let trial = c.state.tasks.values().find(|t| t.trial && t.card.state != TaskState::Done && !t.is_aside());
    if let Some(id) = trial.map(|t| t.card.id) {
        let about = c.task;
        super::work::set_aside(c, id, "The plan changed.")?;
        c.task = about;
    }
    super::goal::goes_further(c);
    super::goal::told(c);
    // The cards still follow the old plan until the Lead has gone through them.
    let text = format!("Changed the plan: {}.", listed(&what));
    let message = talk::say(c, None, MessageKind::Change, "You", &text);
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::Queued, None);
    }
    c.message = Some(message);
    c.next = Some("The Lead brings the cards in line with it.".into());
    Ok(())
}
