//! Carries out what the person answers in Health and has the Lead speak up when something keeps
//! going wrong. What there is to suggest is worked out in [`crate::health`].

use super::{Undo, learn, talk};
use crate::change::Change;
use crate::health::{self, Answer, Fix, Found, Rule};
use crate::limits;
use crate::model::*;
use crate::retro::{self, StandingCheck};
use crate::skills;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};

/// Answers and patterns that are remembered.
const KEPT: usize = 100;

pub(super) fn answer(c: &mut Change<'_>, id: &str, answer: SuggestionAnswer) -> IdeResult<()> {
    let now = c.now_ms;
    if answer == SuggestionAnswer::BringBack {
        let answers = &mut c.state.book.health.answers;
        let had = answers.len();
        answers.retain(|a| a.suggestion.id != id);
        if answers.len() == had {
            return Err(IdeError::not_found("Nothing like this was put off"));
        }
        look(c);
        return Ok(());
    }
    let Some(found) = health::open(c.state, now).into_iter().find(|f| f.suggestion.id == id) else {
        let refused = answer == SuggestionAnswer::Refuse;
        let said = |a: &Answer| a.suggestion.id == id && a.refused == refused;
        if answer != SuggestionAnswer::Accept && c.state.book.health.answers.iter().any(said) {
            return Ok(());
        }
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            "The record has moved on, and this is not suggested any more. Look at what is suggested now.",
        ));
    };
    c.state.book.health.answers.retain(|a| !a.pattern.is(&found.pattern));
    if answer == SuggestionAnswer::Accept {
        accept(c, found)?;
    } else {
        let answers = &mut c.state.book.health.answers;
        answers.push(Answer {
            pattern: found.pattern,
            refused: answer == SuggestionAnswer::Refuse,
            at_ms: now,
            suggestion: found.suggestion,
        });
        if answers.len() > KEPT {
            answers.remove(0);
        }
    }
    look(c);
    Ok(())
}

/// Makes the change, records it with its Undo and begins to count what comes of it.
pub(super) fn accept(c: &mut Change<'_>, found: Found) -> IdeResult<()> {
    let now = c.now_ms;
    let id = talk::new_id();
    let Found { pattern, fix, suggestion } = found;
    let stood = health::before(c.state, &pattern, now);
    let title = suggestion.proposal.replace('`', "").trim_end_matches('.').to_owned();
    let mut lesson = None;
    let (mut was, mut is) = (None, Some(suggestion.change.clone()));
    match &fix {
        Fix::Check { text, paths } => {
            let check = StandingCheck { id: id.clone(), text: text.clone(), paths: paths.clone() };
            let (undo, _) = retro::add_check(c.state, check);
            c.state.ledger.undo.insert(id.clone(), undo);
        }
        Fix::Member { role, count } => {
            let undo = retro::set_count(c.state, *role, *count)?;
            (was, is) = limits::before_after(&undo);
            c.state.ledger.undo.insert(id.clone(), undo);
            limits::refresh(c.state, now);
        }
        Fix::Rule { text, paths } => {
            let made = learn::keep(c, text, &suggestion.cause, paths.clone(), None, "You");
            c.state.book.undo.insert(id.clone(), Undo::Lesson { lesson: made.clone() });
            lesson = Some(made);
        }
        Fix::Access { .. } => {
            c.state.book.undo.insert(id.clone(), Undo::Standing);
        }
        Fix::Skill { skill, .. } => {
            turn(c, skill, false)?;
            c.state.book.undo.insert(id.clone(), Undo::SkillOff { skill: skill.clone() });
        }
    }
    c.state.changes.push(LeadChange {
        id: id.clone(),
        task: None,
        what: title.clone(),
        why: format!("{} You agreed in Health.", suggestion.cause),
        would_ask: None,
        before: was,
        after: is,
        at_ms: now,
        undoable: true,
        undone: false,
    });
    // What was changed elsewhere since is no rule any more.
    let held: Vec<Rule> =
        c.state.book.health.rules.iter().filter(|r| health::in_effect(c.state, r)).cloned().collect();
    c.state.book.health.rules = held;
    c.state.book.health.rules.push(Rule {
        id: id.clone(),
        pattern,
        fix,
        lesson,
        title: title.clone(),
        at_ms: now,
        tasks: suggestion.tasks,
        before: stood,
    });
    let message = talk::say(c, None, MessageKind::Change, "You", &title);
    if let Some(m) = c.state.message_mut(&message) {
        m.change = Some(id.clone());
    }
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    c.message = Some(message);
    c.made = Some(id);
    Ok(())
}

fn turn(c: &mut Change<'_>, skill: &str, on: bool) -> IdeResult<()> {
    let s = c.state.skills.iter().find(|s| s.id == skill);
    let s = s.ok_or_else(|| IdeError::not_found("This skill is not in the project any more"))?;
    if s.enabled == on {
        return Ok(());
    }
    let action = FactoryAction::SetSkill {
        skill: skill.into(),
        enabled: on,
        by_name_only: s.by_name_only,
        roles: s.roles.clone(),
    };
    skills::apply(c, action)
}

/// Takes back that a skill was turned off.
pub(super) fn skill_on(c: &mut Change<'_>, skill: &str) -> IdeResult<()> {
    turn(c, skill, true)
}

/// Looks for patterns whenever the record has something new to make one of.
pub(super) fn watch(c: &mut Change<'_>) {
    let seen = health::mark(c.state);
    if c.state.book.health.seen != seen {
        c.state.book.health.seen = seen;
        look(c);
    }
}

/// Works out what waits. The Lead tells about each pattern once, in its window, and asks nothing.
pub(super) fn look(c: &mut Change<'_>) {
    let open = health::open(c.state, c.now_ms);
    let kept = &mut c.state.book.health;
    kept.waiting = open.iter().map(|f| f.suggestion.id.clone()).collect();
    let new: Vec<_> = open.into_iter().map(|f| f.pattern).filter(|p| !health::known(&kept.told, p)).collect();
    if new.is_empty() {
        return;
    }
    kept.told.extend(new);
    let old = kept.told.len().saturating_sub(KEPT);
    kept.told.drain(..old);
    let text = match kept.waiting.len() {
        1 => "One suggestion waits in Health.".to_owned(),
        n => format!("{n} suggestions wait in Health."),
    };
    let lead = talk::lead_name(c.state).unwrap_or_else(|| "Factory".into());
    let message = talk::say(c, None, MessageKind::Told, &lead, &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.change = Some(health::MESSAGE.into());
    }
}
