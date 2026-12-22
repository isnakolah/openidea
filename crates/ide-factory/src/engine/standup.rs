//! What the person and the Lead do with the standup ([`crate::standup`]).

use super::talk;
use crate::change::Change;
use crate::model::*;
use crate::standup::{self, Asked, SECTIONS, Summary, Words};
use ide_core::{IdeError, IdeResult};

const SUMMARY: usize = 600;
const TITLE: usize = 140;
const TEXT: usize = 500;
/// Wishes that are kept; the oldest goes first.
const WISHES: usize = 8;
const WISH: usize = 200;

/// Passes a question or a wish on to the Lead, with what it is about.
pub(super) fn ask(
    c: &mut Change<'_>,
    range: StandupRange,
    task: Option<u32>,
    section: Option<StandupSectionId>,
    text: &str,
) -> IdeResult<()> {
    let text = text.trim();
    if text.is_empty() {
        return Err(IdeError::invalid("The question is empty"));
    }
    let lead = talk::lead_name(c.state).ok_or_else(|| IdeError::unavailable("There is no Lead to ask."))?;
    let now = c.now_ms;
    let sections = standup::facts(c.state, standup::since(c.state, range, now));
    let task = match task {
        Some(id) if !standup::of(&sections).iter().any(|(t, _)| *t == id) => {
            return Err(IdeError::not_found(format!("#{id} is not in this standup")));
        }
        None if section.is_none() => standup::only_task(text, &sections),
        task => task,
    };
    let section = section.filter(|_| task.is_none());
    let about = match (task, section) {
        (Some(id), _) => format!("Standup, #{id}: {text}"),
        (None, Some(section)) => format!("Standup, {}: {text}", standup::section_name(section)),
        (None, None) => format!("Standup: {text}"),
    };
    let message = talk::say(c, None, MessageKind::Text, "You", &about);
    talk::send(c, &message, "Lead", Some(&lead), DeliveryState::Queued, None);
    let asked = Asked { message: message.clone(), task, section, question: Some(text.into()) };
    standup::today(c.state, now, Some(range)).asked.push(asked);
    c.message = Some(message);
    c.next = Some("The Lead answers in the standup.".into());
    Ok(())
}

/// Has the Lead write the sentences again. It is asked once, however often this is pressed.
pub(super) fn refresh(c: &mut Change<'_>, range: StandupRange) -> IdeResult<()> {
    if talk::lead_name(c.state).is_none() {
        return Err(IdeError::unavailable("There is no Lead to write it. What the board knows is up to date."));
    }
    let now = c.now_ms;
    let writing = standup::is_writing(c.state);
    standup::today(c.state, now, Some(range));
    if writing {
        return Ok(());
    }
    let message = talk::tell_lead(c, None, "The person wants the standup written again.");
    standup::today(c.state, now, None).asked.push(Asked { message, task: None, section: None, question: None });
    Ok(())
}

fn switch(list: &mut Vec<StandupSectionId>, section: Option<StandupSectionId>, on: Option<bool>) {
    let Some(on) = on else { return };
    let which = |id: &StandupSectionId| section.is_none_or(|s| s == *id);
    list.retain(|id| !which(id));
    if on {
        list.extend(SECTIONS.iter().copied().filter(which));
        list.sort_unstable();
    }
}

pub(super) fn form(
    c: &mut Change<'_>,
    section: Option<StandupSectionId>,
    short: Option<bool>,
    people: Option<bool>,
) -> IdeResult<()> {
    let form = &mut c.state.book.standups.form;
    switch(&mut form.short, section, short);
    switch(&mut form.people, section, people);
    Ok(())
}

pub(super) fn forget(c: &mut Change<'_>, wish: &str) -> IdeResult<()> {
    c.state.book.standups.form.wishes.retain(|w| w != wish);
    Ok(())
}

pub(super) fn remove_note(c: &mut Change<'_>, note: &str) -> IdeResult<()> {
    let days = &mut c.state.book.standups.days;
    let day = days.iter_mut().find(|d| d.notes.iter().any(|n| n.id == note));
    let day = day.ok_or_else(|| IdeError::not_found("This note is no longer in the standup"))?;
    day.notes.retain(|n| n.id != note);
    Ok(())
}

/// The Lead answered a message with `reply`: when it was a question about the standup, the answer
/// becomes a part of it.
pub(super) fn answered(c: &mut Change<'_>, message: &str, reply: &str) {
    let Some(reply) = c.state.message(reply).cloned() else { return };
    let by = c.state.label(&reply.author);
    for day in &mut c.state.book.standups.days {
        let Some(asked) = day.asked.iter().find(|a| a.message == message) else { continue };
        let Some(question) = asked.question.clone() else { return };
        day.notes.push(StandupNote {
            id: reply.id,
            task: asked.task,
            section: asked.section,
            question,
            text: reply.text,
            by,
            at_ms: reply.at_ms,
        });
        return;
    }
}

/// Stores the Lead's sentences. All of them are checked before one is kept.
pub(super) fn write(c: &mut Change<'_>, text: StandupText) -> IdeResult<()> {
    let StandupText { summary, items, reply_to, remember, short, people } = text;
    if summary.is_none() && items.is_empty() && remember.is_none() && short.is_none() && people.is_none() {
        return Err(IdeError::invalid("There is nothing to write. Give a summary or the sentences of a task."));
    }
    let asked = reply_to.as_deref().map(|id| c.state.book.standups.asked(id).cloned());
    if asked.as_ref().is_some_and(Option::is_none) {
        return Err(IdeError::invalid("This message is not about the standup. Answer it with board_note."));
    }
    let now = c.now_ms;
    let range = standup::today(c.state, now, None).range;
    let sections = standup::facts(c.state, standup::since(c.state, range, now));
    let mut words: Vec<(u32, Words)> = Vec::new();
    for line in items {
        let id = line.task;
        let found = sections.iter().find_map(|s| s.items.iter().find(|i| i.task == id).map(|i| (s.id, i)));
        let Some((section, item)) = found else {
            return Err(IdeError::invalid(format!("#{id} is not in this standup. Write only about the tasks in it.")));
        };
        if section != line.section {
            return Err(IdeError::invalid(format!(
                "#{id} is not in {}: the board has it in {}.",
                standup::section_name(line.section),
                standup::section_name(section)
            )));
        }
        if words.iter().any(|(t, _)| *t == id) {
            return Err(IdeError::invalid(format!("#{id} is there twice.")));
        }
        let title = standup::checked(c.state, &format!("The title of #{id}"), &line.title, TITLE)?;
        let detail = line.text.filter(|t| !t.trim().is_empty());
        let detail = detail.map(|t| standup::checked(c.state, &format!("The text of #{id}"), &t, TEXT)).transpose()?;
        let ask = line.ask.map(|a| question(c, id, a)).transpose()?;
        let stand = standup::stand(c.state, section, item);
        words.push((id, Words { title, detail, ask, stand, at_ms: now }));
    }
    let summary = summary.map(|s| standup::checked(c.state, "The summary", &s, SUMMARY)).transpose()?;
    let remember = remember.map(|r| standup::checked(c.state, "What to remember", &r, WISH)).transpose()?;

    // Sentences about tasks no standup can show any more are let go.
    let shown = standup::of(&standup::facts(c.state, standup::since(c.state, StandupRange::TwoWeeks, now)));
    let book = &mut c.state.book.standups;
    book.words.extend(words);
    book.words.retain(|id, _| shown.iter().any(|(t, _)| t == id));
    if let Some(text) = summary {
        book.summary = Some(Summary { text, of: standup::of(&sections), at_ms: now });
    }
    if let Some(wish) = remember {
        book.form.wishes.retain(|w| *w != wish);
        book.form.wishes.push(wish);
        let extra = book.form.wishes.len().saturating_sub(WISHES);
        book.form.wishes.drain(..extra);
    }
    let section = asked.flatten().and_then(|a| a.section);
    form(c, section, short, people)?;

    let author = c.author();
    let asked = c.state.book.standups.days.iter().flat_map(|d| &d.asked);
    let requests: Vec<String> = asked.filter(|a| a.question.is_none()).map(|a| a.message.clone()).collect();
    for request in requests {
        talk::answer(c, &request, &author, &request);
    }
    if let Some(question) = reply_to {
        let done = match section {
            Some(section) => format!("I rewrote the part “{}” of the standup.", standup::section_name(section)),
            None => "I rewrote the standup.".into(),
        };
        let reply = talk::say(c, None, MessageKind::Told, &author, &done);
        if let Some(m) = c.state.message_mut(&reply) {
            m.reply_to = Some(question.clone());
        }
        talk::answer(c, &question, &author, &reply);
        c.message = Some(reply);
    }
    c.next = Some("The person can read it in the standup.".into());
    Ok(())
}

/// Something for somebody outside: the team is asked on the board, not at standup.
fn question(c: &Change<'_>, task: u32, ask: StandupQuestion) -> IdeResult<StandupQuestion> {
    let who = ask.who.trim().trim_start_matches('@').to_owned();
    if who.is_empty() || who.chars().count() > 60 {
        return Err(IdeError::invalid(format!("Say in a few words who is asked about #{task}.")));
    }
    let in_team = c.state.members.iter().any(|m| m.label.eq_ignore_ascii_case(&who));
    if in_team || who.eq_ignore_ascii_case("you") || talk::resolve(c.state, &who).is_some() {
        return Err(IdeError::invalid(format!(
            "`ask` is for people outside the team, and {who} is not. Ask them on the board."
        )));
    }
    let text = standup::checked(c.state, &format!("The question about #{task}"), &ask.text, TEXT)?;
    Ok(StandupQuestion { who, text })
}
