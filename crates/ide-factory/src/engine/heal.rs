//! Carries out what the person answers in Health, takes it back and puts it back, and has the Lead
//! speak up when something keeps going wrong. What there is to suggest is worked out in
//! [`crate::health`].

use super::{Undo, access, learn, rules, talk};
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
/// Removed rules that can be put back.
const REMOVED: usize = 20;

pub(super) fn answer(c: &mut Change<'_>, id: &str, answer: SuggestionAnswer) -> IdeResult<()> {
    let now = c.now_ms;
    if answer == SuggestionAnswer::BringBack {
        let answers = &mut c.state.book.health.answers;
        let had = answers.len();
        answers.retain(|a| a.suggestion.id != id);
        if answers.len() == had {
            return Err(IdeError::not_found("Nothing like this was put off"));
        }
        tell(c);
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
            proposal: found.proposal,
            suggestion: found.suggestion,
        });
        if answers.len() > KEPT {
            answers.remove(0);
        }
    }
    tell(c);
    Ok(())
}

/// Makes the change, records it with its Undo and begins to count what comes of it.
pub(super) fn accept(c: &mut Change<'_>, found: Found) -> IdeResult<()> {
    let now = c.now_ms;
    let id = talk::new_id();
    let Found { pattern, fix, suggestion, cause, proposal, change } = found;
    let stood = health::before(c.state, &pattern, now);
    let title = proposal.replace('`', "").trim_end_matches('.').to_owned();
    let made = carry_out(c, &id, &fix, &cause)?;
    let (before, after) = made.numbers.unwrap_or((None, Some(change)));
    c.state.changes.push(LeadChange {
        id: id.clone(),
        task: None,
        what: title.clone(),
        why: format!("{cause} You agreed in Health."),
        would_ask: None,
        before,
        after,
        at_ms: now,
        undoable: true,
        undone: false,
        asked: None,
        ticket: None,
    });
    // What was changed elsewhere since is no rule any more.
    let held: Vec<Rule> = c.state.book.health.rules.iter().filter(|r| health::in_effect(c.state, r)).cloned().collect();
    c.state.book.health.rules = held;
    c.state.book.health.rules.push(Rule {
        id: id.clone(),
        pattern,
        fix,
        about: Some(suggestion.about),
        lesson: made.lesson,
        title: title.clone(),
        at_ms: now,
        tasks: suggestion.tasks,
        before: stood,
    });
    access::agreed(c);
    tell_lead(c, MessageKind::Change, &id, &title);
    c.made = Some(id);
    Ok(())
}

struct Made {
    lesson: Option<String>,
    /// The setting before and after, where it is a number.
    numbers: Option<(Option<String>, Option<String>)>,
}

/// Makes the change `id` and keeps its Undo.
fn carry_out(c: &mut Change<'_>, id: &str, fix: &Fix, cause: &str) -> IdeResult<Made> {
    let mut made = Made { lesson: None, numbers: None };
    let undo = match fix {
        Fix::Check { text, paths } => {
            let check = StandingCheck { id: id.into(), text: text.clone(), paths: paths.clone() };
            let (undo, _) = retro::add_check(c.state, check);
            c.state.ledger.undo.insert(id.into(), undo);
            return Ok(made);
        }
        Fix::Member { role, count } => {
            let undo = retro::set_count(c.state, *role, *count)?;
            made.numbers = Some(limits::before_after(&undo));
            c.state.ledger.undo.insert(id.into(), undo);
            limits::refresh(c.state, c.now_ms);
            return Ok(made);
        }
        Fix::Rule { text, paths } => {
            let lesson = learn::keep(c, text, cause, paths.clone(), None, "You");
            made.lesson = Some(lesson.clone());
            Undo::Lesson { lesson }
        }
        Fix::Access { .. } => Undo::Standing,
        Fix::Ignore { pattern } => {
            let ignore = &mut c.state.book.health.ignore;
            if !ignore.contains(pattern) {
                ignore.push(pattern.clone());
            }
            Undo::Standing
        }
        Fix::Skill { skill, .. } => {
            turn(c, skill, false)?;
            Undo::SkillOff { skill: skill.clone() }
        }
    };
    c.state.book.undo.insert(id.into(), undo);
    Ok(made)
}

fn tell_lead(c: &mut Change<'_>, kind: MessageKind, change: &str, text: &str) {
    let message = talk::say(c, None, kind, "You", text);
    if let Some(m) = c.state.message_mut(&message) {
        m.change = Some(change.to_owned());
    }
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    c.message = Some(message);
}

/// The change `id` was taken back: its rule is over, and with it what was given because of it.
pub(super) fn removed(c: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let Some(at) = c.state.book.health.rules.iter().position(|r| r.id == id) else { return Ok(()) };
    let rule = c.state.book.health.rules.remove(at);
    if let Fix::Ignore { pattern } = &rule.fix {
        if health::ignored(c.state, pattern, false) {
            return Err(IdeError::unavailable(format!(
                "The commit that adds {pattern} to .gitignore is made already. Take the line out of that file instead."
            )));
        }
        c.state.book.health.ignore.retain(|p| p != pattern);
    }
    let given: Vec<String> = c
        .state
        .grants
        .iter()
        .filter(|g| g.state == GrantState::Active && g.note.as_deref() == Some(health::AGREED))
        .filter(|g| c.state.member(&g.by).is_some_and(|m| rule.fix.gives(m.role, &g.action, &g.target)))
        .map(|g| g.id.clone())
        .collect();
    let task = c.task;
    for grant in given {
        access::revoke(c, &grant)?;
    }
    c.task = task;
    let removed = &mut c.state.book.health.removed;
    removed.push(rule);
    if removed.len() > REMOVED {
        removed.remove(0);
    }
    Ok(())
}

/// Puts back what was removed: a rule with what was counted before it, a proposal or a lesson.
pub(super) fn put_back(c: &mut Change<'_>, id: &str) -> IdeResult<()> {
    if c.state.book.health.rules.iter().any(|r| r.id == id) {
        return Ok(());
    }
    let removed = c.state.book.health.removed.iter().position(|r| r.id == id);
    let title = if let Some(at) = removed {
        let mut rule = c.state.book.health.removed[at].clone();
        if matches!(rule.fix, Fix::Member { .. }) && health::in_effect(c.state, &rule) {
            return Err(IdeError::invalid("The team has as many of them already"));
        }
        let made = carry_out(c, id, &rule.fix, &rule.title)?;
        rule.lesson = made.lesson;
        let title = rule.title.clone();
        let kept = &mut c.state.book.health;
        kept.removed.remove(at);
        kept.rules.push(rule);
        access::agreed(c);
        title
    } else if let Some(lesson) = c.state.book.lessons.iter_mut().find(|l| l.id == id) {
        lesson.retired = false;
        return Ok(());
    } else {
        let proposals = || c.state.retros.iter().flat_map(|r| &r.proposals);
        let title = proposals().find(|p| p.id == id).map(|p| p.title.clone());
        let title = title.ok_or_else(|| IdeError::not_found("There is nothing like this to put back"))?;
        retro::apply(c, FactoryAction::AnswerProposal { proposal: id.into(), approve: true })?;
        title
    };
    if let Some(change) = c.state.changes.iter_mut().find(|ch| ch.id == id) {
        change.undone = false;
        change.undoable = true;
    }
    tell_lead(c, MessageKind::Notice, id, &format!("Back in effect: {title}"));
    c.made = Some(id.into());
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
    rules::keep_true(c.state);
    health::note_left(c.state, c.now_ms);
    let seen = health::mark(c.state);
    if c.state.book.health.seen != seen {
        c.state.book.health.seen = seen;
        tell(c);
    }
}

/// The Lead tells about each pattern once, in its window, and asks nothing.
pub(super) fn tell(c: &mut Change<'_>) {
    let open = health::open(c.state, c.now_ms);
    // What the Lead proposes after a message waits beside them; it has said so in its answer.
    let waiting = open.len() + health::proposals(c.state).len() + retro::open(c.state).count();
    let kept = &mut c.state.book.health;
    let new: Vec<_> = open.into_iter().map(|f| f.pattern).filter(|p| !health::known(&kept.told, p)).collect();
    if new.is_empty() {
        return;
    }
    kept.told.extend(new);
    let old = kept.told.len().saturating_sub(KEPT);
    kept.told.drain(..old);
    let text = match waiting {
        1 => "One suggestion waits in Health.".to_owned(),
        n => format!("{n} suggestions wait in Health."),
    };
    let lead = talk::lead_name(c.state).unwrap_or_else(|| "Factory".into());
    let message = talk::say(c, None, MessageKind::Told, &lead, &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.change = Some(health::MESSAGE.into());
    }
}
