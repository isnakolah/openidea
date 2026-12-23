//! The rules every agent reads: the Lead proposes one or new words for one, the person answers, and
//! every answer and every wording can be taken back. What is in effect is listed by
//! [`crate::health::in_force`]; the words are changed here, wherever a copy of them is kept.

use super::{learn, talk};
use crate::change::Change;
use crate::health::{self, Fix, InEffect, NAME, Settled, Words};
use crate::model::*;
use crate::retro;
use crate::state::State;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use std::collections::BTreeMap;

/// Characters of a rule of the person: they are read in full by every agent.
pub(super) const LONGEST: usize = 1200;
/// Earlier wordings that are kept.
const WORDINGS: usize = 10;
/// Proposals that wait; the oldest go first.
const WAITING: usize = 30;
/// Answers that can be taken back.
const ANSWERED: usize = 20;

// ---------------------------------------------------------------------------------------------
// What agents and Git are told

/// Every rule in effect, oldest first, as an agent of `role` reads it when it starts.
pub fn for_role(state: &State, role: Role) -> Vec<String> {
    // What a look back added to its responsibility stands there already.
    let known = |text: &str| {
        let mut own = state.team.iter().filter(|s| s.role == role);
        own.any(|s| s.responsibility.lines().any(|line| line.trim() == text))
    };
    let told = |e: &InEffect<'_>| match e.paths() {
        [] => e.text.clone(),
        paths => format!("{} (In {}.)", e.text, paths.join(", ")),
    };
    health::in_force(state).iter().rev().filter(|e| !known(&e.text)).map(told).collect()
}

/// Lines the person wants in `.gitignore` that no finished task has brought there yet.
pub fn to_ignore(state: &State) -> Vec<String> {
    state.book.health.ignore.iter().filter(|p| !health::ignored(state, p, true)).cloned().collect()
}

// ---------------------------------------------------------------------------------------------
// Proposals

/// The Lead writes down what the person wants from now on. With `rule` it is a new wording of that
/// one, or of a proposal that still waits.
pub(super) fn propose(
    c: &mut Change<'_>,
    rule: Option<String>,
    name: &str,
    group: RuleGroup,
    text: &str,
    message: Option<String>,
) -> IdeResult<()> {
    let text = one_line(text)?;
    let name = named(name)?;
    let waiting = &c.state.book.health.proposals;
    let revised = rule.as_ref().and_then(|id| waiting.iter().find(|p| p.id == *id)).cloned();
    let rule = match &revised {
        Some(p) => p.rule.clone(),
        None => rule,
    };
    let message = message.or_else(|| revised.as_ref()?.message.clone());
    let (said, said_ms) = match &message {
        None => (None, None),
        Some(id) => {
            let m = c.state.message(id).ok_or_else(|| IdeError::not_found("There is no such message"))?;
            if m.author != "You" {
                return Err(IdeError::invalid("Name the message of the person this comes from, or none"));
            }
            (Some(m.text.clone()), Some(m.at_ms))
        }
    };
    let (kind, name, group, before) = match &rule {
        None => {
            if health::in_force(c.state).iter().any(|e| e.text == text) {
                return Err(IdeError::invalid("This rule is in effect already"));
            }
            (RuleProposalKind::NewRule, name, group, None)
        }
        Some(id) => {
            let e = find(c.state, id)?;
            if e.text == text {
                return Err(IdeError::invalid("The rule says this already"));
            }
            // A rule keeps its name and its place; one of an earlier version gets both now.
            let (name, group) = match e.name() {
                Some(known) => (known, e.group()),
                None => (name, group),
            };
            (RuleProposalKind::NewWording, name, group, Some(e.text))
        }
    };
    let proposal = RuleProposal {
        id: talk::new_id(),
        kind,
        rule,
        name,
        group,
        text,
        before,
        message,
        said,
        at_ms: said_ms.unwrap_or(c.now_ms),
    };
    c.next = Some("It waits in Health for the person. Nothing changes before they answer.".into());
    let waiting = &mut c.state.book.health.proposals;
    if let Some(same) =
        waiting.iter().find(|p| RuleProposal { id: p.id.clone(), at_ms: p.at_ms, ..proposal.clone() } == **p)
    {
        c.made = Some(same.id.clone());
        return Ok(());
    }
    let replaced = |p: &RuleProposal| {
        revised.as_ref().is_some_and(|r| r.id == p.id) || p.rule.is_some() && p.rule == proposal.rule
    };
    waiting.retain(|p| !replaced(p));
    c.made = Some(proposal.id.clone());
    waiting.push(proposal);
    let over = waiting.len().saturating_sub(WAITING);
    waiting.drain(..over);
    Ok(())
}

/// The person accepts a proposal, or leaves everything as it is.
pub(super) fn answer(c: &mut Change<'_>, proposal: &str, accept: bool) -> IdeResult<()> {
    let kept = &mut c.state.book.health;
    let Some(place) = kept.proposals.iter().position(|p| p.id == proposal) else {
        if kept.settled.iter().any(|s| s.proposal.id == proposal && s.accepted == accept) {
            return Ok(());
        }
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            "This proposal does not wait any more. Look at what is suggested now.",
        ));
    };
    let p = kept.proposals.remove(place);
    let mut before = None;
    let said = match (&p.rule, accept) {
        (Some(rule), true) => {
            before = Some(change(c, rule, &p.text)?);
            let words = health::words_mut(c.state, rule);
            words.name = Some(p.name.clone());
            words.group = Some(p.group);
            c.made = Some(rule.clone());
            format!("The new wording is in effect: {}", p.name)
        }
        (None, true) => {
            add(c, &p);
            c.made = Some(p.id.clone());
            format!("The new rule is in effect: {}", p.name)
        }
        (Some(_), false) => format!("The old wording stays: {}", p.name),
        (None, false) => format!("The rule was not added: {}", p.name),
    };
    let settled = &mut c.state.book.health.settled;
    settled.push(Settled { proposal: p, accepted: accept, place, before });
    let over = settled.len().saturating_sub(ANSWERED);
    settled.drain(..over);
    tell_lead(c, &said);
    Ok(())
}

/// Takes the answer back: the rule is as it was and the proposal waits again.
pub(super) fn reopen(c: &mut Change<'_>, proposal: &str) -> IdeResult<()> {
    let kept = &mut c.state.book.health;
    if kept.proposals.iter().any(|p| p.id == proposal) {
        return Ok(());
    }
    let at = kept.settled.iter().position(|s| s.proposal.id == proposal);
    let at = at.ok_or_else(|| IdeError::not_found("This answer can't be taken back any more"))?;
    let Settled { proposal: p, accepted, place, before } = kept.settled.remove(at);
    if accepted && find(c.state, p.rule.as_ref().unwrap_or(&p.id))?.text != p.text {
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            "The rule has other words by now, so this can't be taken back by itself. Change its wording instead.",
        ));
    }
    match (&p.rule, before) {
        (Some(rule), Some(before)) => restore(c.state, rule, before),
        _ if accepted => {
            c.state.book.lessons.retain(|l| l.id != p.id);
            c.state.book.health.words.retain(|w| w.rule != p.id);
        }
        _ => {}
    }
    let said = format!("The answer was taken back, and the proposal waits again: {}", p.name);
    let waiting = &mut c.state.book.health.proposals;
    // The Lead may have found better words meanwhile.
    if p.rule.is_none() || waiting.iter().all(|w| w.rule != p.rule) {
        waiting.insert(place.min(waiting.len()), p);
    }
    tell_lead(c, &said);
    Ok(())
}

/// A rule the person dictated or agreed to. It keeps the id it had as a proposal.
fn add(c: &mut Change<'_>, p: &RuleProposal) {
    let why = match &p.said {
        Some(said) => format!("You said: {said}"),
        None => "The Lead suggested it and you agreed.".into(),
    };
    c.state.book.lessons.push(Lesson {
        id: p.id.clone(),
        text: p.text.clone(),
        why,
        paths: Vec::new(),
        task: None,
        by: "You".into(),
        at_ms: c.now_ms,
        given: Vec::new(),
        came_back: Vec::new(),
        retired: false,
    });
    let words = health::words_mut(c.state, &p.id);
    words.name = Some(p.name.clone());
    words.group = Some(p.group);
    words.suggested = p.message.is_none();
    learn::trim(c.state);
}

// ---------------------------------------------------------------------------------------------
// Wordings

/// The person words a rule anew. It holds at once.
pub(super) fn reword(c: &mut Change<'_>, rule: &str, text: &str) -> IdeResult<()> {
    let text = one_line(text)?;
    let (same, called) = {
        let e = find(c.state, rule)?;
        (e.text == text, called(&e))
    };
    c.made = Some(rule.to_owned());
    if same {
        return Ok(());
    }
    change(c, rule, &text)?;
    tell_lead(c, &format!("The wording was changed: {called}\n{text}"));
    Ok(())
}

/// The words before the last change are back.
pub(super) fn undo_wording(c: &mut Change<'_>, rule: &str) -> IdeResult<()> {
    let (mut words, called) = {
        let e = find(c.state, rule)?;
        (e.words.cloned().unwrap_or_default(), called(&e))
    };
    let last = words.earlier.pop().ok_or_else(|| IdeError::invalid("This rule has no earlier wording"))?;
    // The first wording is as old as the rule itself.
    words.reworded_ms = (!words.earlier.is_empty()).then_some(last.at_ms);
    words.text = Some(last.text.clone());
    restore(c.state, rule, words);
    c.made = Some(rule.to_owned());
    tell_lead(c, &format!("The earlier wording is back: {called}\n{}", last.text));
    Ok(())
}

/// Gives a rule new words and keeps the old ones. Answers with everything as it was before.
fn change(c: &mut Change<'_>, rule: &str, text: &str) -> IdeResult<Words> {
    let (was, old) = {
        let e = find(c.state, rule)?;
        let mut was = e.words.cloned().unwrap_or_default();
        was.rule = rule.to_owned();
        was.text = Some(e.text.clone());
        let by = if was.reworded_ms.is_some() { "You" } else { e.by };
        let old = RuleWording { at_ms: e.since(), by: by.into(), text: e.text };
        (was, old)
    };
    let mut words = was.clone();
    words.earlier.push(old);
    let over = words.earlier.len().saturating_sub(WORDINGS);
    words.earlier.drain(..over);
    words.text = Some(text.to_owned());
    words.reworded_ms = Some(c.now_ms);
    restore(c.state, rule, words);
    Ok(was)
}

/// Writes `words` wherever a copy of the rule's text is kept. A task that has begun keeps the check
/// it agreed to.
fn restore(state: &mut State, rule: &str, words: Words) {
    if let Some(text) = &words.text {
        let lesson = match state.book.health.rules.iter_mut().find(|r| r.id == rule) {
            Some(agreed) => {
                if let Fix::Check { text: told, .. } | Fix::Rule { text: told, .. } = &mut agreed.fix {
                    told.clone_from(text);
                }
                agreed.lesson.clone()
            }
            None => Some(rule.to_owned()),
        };
        if let Some(l) = state.book.lessons.iter_mut().find(|l| lesson.as_ref() == Some(&l.id)) {
            l.text.clone_from(text);
        }
        retro::reword(state, rule, text);
    }
    *health::words_mut(state, rule) = Words { rule: rule.to_owned(), ..words };
}

/// Proposals whose rule is gone or says the same by now lose their point, and names go with what
/// they named.
pub(super) fn keep_true(state: &mut State) {
    let kept = &state.book.health;
    if kept.proposals.is_empty() && kept.words.is_empty() {
        return;
    }
    let now: BTreeMap<String, String> =
        health::in_force(state).into_iter().map(|e| (e.id.to_owned(), e.text)).collect();
    let agreed = kept.rules.iter().chain(&kept.removed).map(|r| &r.id);
    let looked_back = state.retros.iter().flat_map(|r| &r.proposals).map(|p| &p.id);
    let known: Vec<String> =
        agreed.chain(looked_back).chain(state.book.lessons.iter().map(|l| &l.id)).cloned().collect();
    let kept = &mut state.book.health;
    kept.proposals.retain(|p| p.rule.as_ref().is_none_or(|rule| now.get(rule).is_some_and(|text| *text != p.text)));
    kept.words.retain(|w| known.contains(&w.rule));
}

// ---------------------------------------------------------------------------------------------

fn find<'a>(state: &'a State, rule: &str) -> IdeResult<InEffect<'a>> {
    let found = health::in_force(state).into_iter().find(|e| e.id == rule);
    found.ok_or_else(|| IdeError::not_found("This rule is not in effect any more"))
}

fn called(e: &InEffect<'_>) -> String {
    e.name().unwrap_or_else(|| talk::first_line(&e.text))
}

fn one_line(text: &str) -> IdeResult<String> {
    let text = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Err(IdeError::invalid("Say what the rule is"));
    }
    if text.chars().count() > LONGEST {
        return Err(IdeError::invalid("A rule has at most 1,200 characters"));
    }
    Ok(text)
}

fn named(name: &str) -> IdeResult<String> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err(IdeError::invalid("Give the rule a name of a few words"));
    }
    if name.chars().count() > NAME {
        return Err(IdeError::invalid("The name of a rule has at most 60 characters"));
    }
    Ok(name)
}

/// It reads this with the next thing that needs it.
fn tell_lead(c: &mut Change<'_>, text: &str) {
    let message = talk::say(c, None, MessageKind::Notice, "You", text);
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    c.message = Some(message);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::{lead, new_task, project};
    use crate::engine::{apply, settle};
    use crate::health::{HealthKind, Pattern, Rule};
    use crate::limits::fixture::{T0, message};
    use crate::policy;
    use crate::retro::StandingCheck;
    use crate::state::Actor;

    const SHORT: &str = "Answer me in two sentences. Put the details in the task.";
    const MINUTE: f64 = 60_000.0;

    /// The project after `action`, which the record allows and which leaves nothing to settle.
    fn act(s: &mut State, now: f64, actor: &Actor, action: FactoryAction) -> IdeResult<Option<String>> {
        policy::check(s, actor, &action)?;
        let mut after = s.clone();
        let mut c = Change::new(&mut after, actor, now);
        apply(&mut c, action)?;
        settle(&mut c);
        let made = c.made.clone();
        let mut again = after.clone();
        settle(&mut Change::new(&mut again, &Actor::Host, now));
        assert_eq!(again.book.health, after.book.health, "settling again changed something");
        *s = after;
        Ok(made)
    }

    fn you(s: &mut State, now: f64, action: FactoryAction) -> Option<String> {
        act(s, now, &Actor::Person, action).unwrap()
    }

    fn suggest(rule: Option<&str>, text: &str, message: Option<&str>) -> FactoryAction {
        FactoryAction::ProposeRule {
            rule: rule.map(Into::into),
            name: "Short answers".into(),
            group: RuleGroup::Report,
            text: text.into(),
            message: message.map(Into::into),
        }
    }

    fn propose(s: &mut State, now: f64, rule: Option<&str>, text: &str) -> String {
        act(s, now, &lead(), suggest(rule, text, None)).unwrap().unwrap()
    }

    fn answer(proposal: &str, accept: bool) -> FactoryAction {
        FactoryAction::AnswerRule { proposal: proposal.into(), accept }
    }

    fn reword(rule: &str, text: &str) -> FactoryAction {
        FactoryAction::RewordRule { rule: rule.into(), text: text.into() }
    }

    fn reopen(proposal: &str) -> FactoryAction {
        FactoryAction::ReopenRule { proposal: proposal.into() }
    }

    fn only(s: &State, now: f64) -> HealthRule {
        let mut all = health::rules(s, now);
        assert_eq!(all.len(), 1, "{all:?}");
        all.remove(0)
    }

    #[test]
    fn what_the_person_said_becomes_a_rule_once_they_accept_it() {
        let mut s = project(1, 1);
        s.messages.push(message("m", None, "You", "Please keep it short from now on", T0));
        s.messages.push(message("l", None, "Lead", "I will", T0));
        assert!(act(&mut s, T0, &lead(), suggest(None, SHORT, Some("l"))).is_err(), "the Lead's own words");
        assert!(act(&mut s, T0, &lead(), suggest(None, SHORT, Some("x"))).is_err());
        assert!(act(&mut s, T0, &lead(), suggest(None, " \n ", None)).is_err());
        assert!(act(&mut s, T0, &lead(), suggest(None, &"a".repeat(LONGEST + 1), None)).is_err());

        let two_lines = "Answer me in two sentences.\n  Put the details in the task.";
        let id = act(&mut s, T0 + MINUTE, &lead(), suggest(None, two_lines, Some("m"))).unwrap().unwrap();
        let waits = health::proposals(&s).remove(0);
        assert_eq!((waits.text.as_str(), waits.at_ms), (SHORT, T0));
        assert_eq!(waits.said.as_deref(), Some("Please keep it short from now on"));
        assert!(health::rules(&s, T0 + MINUTE).is_empty() && for_role(&s, Role::Lead).is_empty());

        you(&mut s, T0 + 2.0 * MINUTE, answer(&id, true));
        assert!(health::proposals(&s).is_empty());
        let rule = only(&s, T0 + 3.0 * MINUTE);
        assert_eq!((rule.name.as_deref(), rule.group), (Some("Short answers"), Some(RuleGroup::Report)));
        assert_eq!((rule.text.as_deref(), rule.by.as_str()), (Some(SHORT), "You"));
        assert_eq!((rule.suggested_by, rule.ran_under), (None, Some(0)));
        for role in [Role::Lead, Role::Builder, Role::Committer, Role::Tester] {
            assert_eq!(for_role(&s, role), [SHORT], "{role:?}");
        }
        let file = health::learned(&s).unwrap();
        assert!(file.contains("**Short answers**: Answer me in two sentences."), "{file}");
        // Said again it is nothing new.
        assert!(act(&mut s, T0 + 3.0 * MINUTE, &lead(), suggest(None, SHORT, None)).is_err());
    }

    #[test]
    fn a_rule_is_worded_anew_and_back() {
        let mut s = project(1, 1);
        let id = propose(&mut s, T0, None, SHORT);
        you(&mut s, T0, answer(&id, true));
        assert_eq!(only(&s, T0).suggested_by.as_deref(), Some("Lead"));
        act(&mut s, T0 + MINUTE, &lead(), FactoryAction::AddTask { task: new_task("Late orders") }).unwrap();
        let task = *s.tasks.keys().next().unwrap();
        s.tasks.get_mut(&task).unwrap().started_ms = Some(T0 + MINUTE);
        assert_eq!(only(&s, T0 + 2.0 * MINUTE).ran_under, Some(1));

        you(&mut s, T0 + 3.0 * MINUTE, reword(&id, "Answer me in one sentence."));
        let rule = only(&s, T0 + 4.0 * MINUTE);
        assert_eq!((rule.text.as_deref(), rule.ran_under), (Some("Answer me in one sentence."), Some(0)));
        assert_eq!(rule.earlier, [RuleWording { text: SHORT.into(), at_ms: T0, by: "You".into() }]);
        assert_eq!(for_role(&s, Role::Lead), ["Answer me in one sentence."]);
        let messages = s.messages.len();
        you(&mut s, T0 + 4.0 * MINUTE, reword(&id, "Answer me in one sentence."));
        assert_eq!((only(&s, T0 + 4.0 * MINUTE).earlier.len(), s.messages.len()), (1, messages), "the same words");

        you(&mut s, T0 + 5.0 * MINUTE, FactoryAction::UndoWording { rule: id.clone() });
        let rule = only(&s, T0 + 6.0 * MINUTE);
        assert_eq!((rule.text.as_deref(), rule.ran_under, rule.reworded_ms), (Some(SHORT), Some(1), None));
        assert!(rule.earlier.is_empty());
        let undo = FactoryAction::UndoWording { rule: id.clone() };
        assert!(act(&mut s, T0 + 7.0 * MINUTE, &Actor::Person, undo).is_err());

        for n in 0..WORDINGS + 3 {
            you(&mut s, T0 + (8 + n) as f64 * MINUTE, reword(&id, &format!("Answer me in {n} words.")));
        }
        let earlier = only(&s, T0 + 60.0 * MINUTE).earlier;
        assert_eq!((earlier.len(), earlier[WORDINGS - 1].text.as_str()), (WORDINGS, "Answer me in 11 words."));
    }

    #[test]
    fn a_task_that_has_begun_keeps_the_check_it_agreed_to() {
        let mut s = project(1, 1);
        let old = "Each edge is tested";
        for title in ["Late orders", "Table plan"] {
            act(&mut s, T0, &lead(), FactoryAction::AddTask { task: new_task(title) }).unwrap();
        }
        let ids: Vec<u32> = s.tasks.keys().copied().collect();
        for (id, state, locked) in [(ids[0], TaskState::Building, true), (ids[1], TaskState::Planned, false)] {
            let t = s.tasks.get_mut(&id).unwrap();
            let mut check = t.checks[0].clone();
            (check.id, check.text) = ("r".into(), old.into());
            t.checks.push(check);
            (t.card.state, t.checks_locked) = (state, locked);
        }
        s.ledger.checks.push(StandingCheck { id: "r".into(), text: old.into(), paths: vec![] });
        s.book.health.rules.push(Rule {
            id: "r".into(),
            pattern: Pattern { kind: HealthKind::SameFailure, subject: old.into() },
            fix: Fix::Check { text: old.into(), paths: vec![] },
            about: None,
            lesson: None,
            title: old.into(),
            at_ms: T0,
            tasks: vec![],
            before: HealthMeasure { hits: 3, of: 3, ms: None },
        });
        let new = "Each edge of a range is tested, with a table";
        let person = Actor::Person;
        let mut c = Change::new(&mut s, &person, T0 + MINUTE);
        super::reword(&mut c, "r", new).unwrap();
        let text = |s: &State, id: u32| s.tasks[&id].checks.iter().find(|k| k.id == "r").unwrap().text.clone();
        assert_eq!((text(&s, ids[0]).as_str(), text(&s, ids[1]).as_str()), (old, new));
        assert_eq!(s.ledger.checks[0].text, new);
        assert_eq!(s.book.health.rules[0].fix, Fix::Check { text: new.into(), paths: vec![] });
        assert_eq!(for_role(&s, Role::Tester), [new]);
    }

    #[test]
    fn a_newer_proposal_for_a_rule_replaces_the_older_one() {
        let mut s = project(1, 1);
        let rule = propose(&mut s, T0, None, SHORT);
        // One that waits is revised, not doubled.
        let rule = propose(&mut s, T0 + 1.0, Some(&rule), "Answer me in two sentences.");
        assert_eq!(s.book.health.proposals.len(), 1);
        you(&mut s, T0 + 2.0, answer(&rule, true));

        propose(&mut s, T0 + 3.0, Some(&rule), "Answer me in three sentences.");
        let second = propose(&mut s, T0 + 4.0, Some(&rule), "Answer me in one sentence.");
        assert_eq!(propose(&mut s, T0 + 4.5, Some(&rule), "Answer me in one sentence."), second, "sent twice");
        let waits = health::proposals(&s);
        assert_eq!((waits.len(), waits[0].kind), (1, RuleProposalKind::NewWording));
        assert_eq!(waits[0].before.as_deref(), Some("Answer me in two sentences."));

        // The person wrote the same words themselves: nothing is left to ask.
        you(&mut s, T0 + 5.0, reword(&rule, "Answer me in one sentence."));
        assert!(s.book.health.proposals.is_empty());
        assert!(act(&mut s, T0 + 6.0, &Actor::Person, answer(&second, true)).is_err());
    }

    #[test]
    fn every_answer_can_be_taken_back() {
        let mut s = project(1, 1);
        let id = propose(&mut s, T0, None, SHORT);
        let waited = s.book.health.proposals.clone();
        for accept in [true, false] {
            you(&mut s, T0 + 1.0, answer(&id, accept));
            you(&mut s, T0 + 1.0, answer(&id, accept));
            assert!(act(&mut s, T0 + 1.0, &Actor::Person, answer(&id, !accept)).is_err());
            assert_eq!(health::rules(&s, T0 + 2.0).len(), usize::from(accept));
            you(&mut s, T0 + 2.0, reopen(&id));
            you(&mut s, T0 + 2.0, reopen(&id));
            assert_eq!(s.book.health.proposals, waited);
            assert!(health::rules(&s, T0 + 2.0).is_empty() && s.book.health.words.is_empty());
        }

        you(&mut s, T0 + 3.0, answer(&id, true));
        let before = only(&s, T0 + 9.0);
        let wording = propose(&mut s, T0 + 4.0, Some(&id), "Answer me in one sentence.");
        for accept in [true, false] {
            you(&mut s, T0 + 5.0, answer(&wording, accept));
            assert_eq!(only(&s, T0 + 9.0) == before, !accept);
            you(&mut s, T0 + 6.0, reopen(&wording));
            assert_eq!(only(&s, T0 + 9.0), before);
            assert_eq!(s.book.health.proposals[0].id, wording);
        }

        // Words the person wrote since are not thrown away.
        you(&mut s, T0 + 7.0, answer(&wording, true));
        you(&mut s, T0 + 8.0, reword(&id, "Answer me briefly."));
        assert!(act(&mut s, T0 + 9.0, &Actor::Person, reopen(&wording)).is_err());
        assert_eq!(only(&s, T0 + 9.0).text.as_deref(), Some("Answer me briefly."));
    }

    #[test]
    fn the_lead_reads_the_answer_later_and_is_not_woken() {
        let mut s = project(1, 1);
        let id = propose(&mut s, T0, None, SHORT);
        let person = Actor::Person;
        for accept in [true, false] {
            let mut state = s.clone();
            let mut c = Change::new(&mut state, &person, T0 + 1.0);
            super::answer(&mut c, &id, accept).unwrap();
            assert!(c.effects.is_empty(), "{:?}", c.effects);
            let last = state.messages.last().unwrap();
            assert!(last.text.contains("Short answers"), "{}", last.text);
            assert_eq!(last.deliveries[0].state, DeliveryState::ForInformation);
            assert!(!state.book.untold.is_empty());
        }
    }

    #[test]
    fn the_rules_of_the_person_outlive_the_lessons() {
        let mut s = project(1, 1);
        let id = propose(&mut s, T0, None, SHORT);
        you(&mut s, T0, answer(&id, true));
        let host = Actor::Host;
        let mut c = Change::new(&mut s, &host, T0 + MINUTE);
        for n in 0..61 {
            learn::keep(&mut c, &format!("Lesson {n}"), "It came back.", vec![], None, "Lead");
        }
        assert_eq!(s.book.lessons.len(), 61, "sixty lessons and the rule");
        assert_eq!(s.book.lessons[0].id, id);
        assert!(for_role(&s, Role::Builder).contains(&SHORT.to_owned()));
    }

    #[test]
    fn what_is_always_left_out_is_ignored_until_that_is_taken_back() {
        let mut s = project(1, 1);
        for title in ["Late orders", "Table plan", "Menu photos"] {
            act(&mut s, T0, &lead(), FactoryAction::AddTask { task: new_task(title) }).unwrap();
        }
        let ids: Vec<u32> = s.tasks.keys().copied().collect();
        for id in &ids {
            crate::engine::scenarios::with_sheet(&mut s, *id);
            let sheet = s.tasks.get_mut(id).unwrap().sheet.as_mut().unwrap();
            (sheet.candidate, sheet.at_ms) = (Some("A".into()), T0);
        }
        health::note_left(&mut s, T0);
        let found = health::open(&s, T0 + 1.0).remove(0).suggestion;
        assert_eq!(found.fix, HealthFixKind::Ignore);
        let accept = FactoryAction::AnswerSuggestion { suggestion: found.id, answer: SuggestionAnswer::Accept };
        you(&mut s, T0 + 2.0, accept);
        assert_eq!(to_ignore(&s), ["tmp/"]);
        let rule = only(&s, T0 + 3.0);
        assert_eq!((rule.name.as_deref(), rule.group), (Some("Ignore tmp/"), Some(RuleGroup::Work)));
        assert!(health::open(&s, T0 + 3.0).is_empty(), "it is not offered twice");

        let undo = FactoryAction::UndoChange { change: rule.id };
        let mut made = s.clone();
        let sheet = made.tasks.get_mut(&ids[0]).unwrap().sheet.as_mut().unwrap();
        sheet.commits[0].subject = "Ignore tmp/".into();
        assert!(act(&mut made, T0 + 4.0, &Actor::Person, undo.clone()).is_err(), "the commit is made");
        you(&mut s, T0 + 4.0, undo);
        assert!(to_ignore(&s).is_empty() && health::rules(&s, T0 + 5.0).is_empty());
    }
}
