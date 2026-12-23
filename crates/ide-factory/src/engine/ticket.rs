//! What the Lead writes down about Jira tickets for the person, by the ticket's key: a comment to
//! post and where the ticket is in the code. Nothing here reaches Jira; the person posts there.

use super::talk;
use crate::change::Change;
use crate::model::*;
use ide_core::{IdeError, IdeResult};

/// Tickets with notes that are kept; the ones written about longest ago go first.
const KEPT: usize = 200;
/// Asking again before this only repeats what the Lead was told.
const ASKED_MS: f64 = 5.0 * 60_000.0;

fn key(text: &str) -> IdeResult<String> {
    let key = text.trim().to_ascii_uppercase();
    let fits = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
    if key.contains('-') && key.len() <= 60 && key.chars().all(fits) {
        Ok(key)
    } else {
        Err(IdeError::invalid("Name the ticket by its key, such as CRT-733"))
    }
}

/// The notes of `key`, last in the list: they are the newest now.
fn notes<'a>(c: &'a mut Change<'_>, key: String) -> &'a mut TicketNotes {
    let all = &mut c.state.book.tickets;
    let found = match all.iter().position(|t| t.key == key) {
        Some(at) => all.remove(at),
        None => TicketNotes { key, draft: None, drafting_ms: None, touches: None, looking_ms: None, work: Vec::new() },
    };
    all.push(found);
    // The work that was found on a ticket lasts as long as the ticket is on the board.
    if all.len() > KEPT
        && let Some(at) = all.iter().position(|t| t.work.is_empty())
    {
        all.remove(at);
    }
    all.last_mut().expect("it was just added")
}

/// The work that was found on `key` ([`super::worked`]).
pub(super) fn set_work(c: &mut Change<'_>, key: &str, work: Vec<TicketWork>) {
    if let Some(of) = c.state.book.tickets.iter_mut().find(|t| t.key == key) {
        of.work = work;
    } else {
        notes(c, key.to_owned()).work = work;
    }
}

/// The person wants the Lead's words or its look at the code for a ticket.
pub(super) fn ask(c: &mut Change<'_>, ticket: &str, ask: TicketAsk, note: &str) -> IdeResult<()> {
    let key = key(ticket)?;
    let (now, note) = (c.now_ms, note.trim().to_owned());
    let of = notes(c, key.clone());
    let asked = match ask {
        TicketAsk::Draft => &mut of.drafting_ms,
        TicketAsk::Touches => &mut of.looking_ms,
    };
    if note.is_empty() && asked.is_some_and(|at| now - at < ASKED_MS) {
        return Ok(());
    }
    *asked = Some(now);
    let what = if note.is_empty() { String::new() } else { format!(" They wrote: \"{note}\".") };
    let text = match ask {
        TicketAsk::Draft => format!(
            "The person wants to comment on Jira ticket {key}.{what} Read it and its comments with jira_read_issue, then \
             write the comment and record it with board_lead draftComment {{ticket: \"{key}\", text}}. They read it, change \
             it and post it themselves."
        ),
        TicketAsk::Touches => format!(
            "The person wants to know what Jira ticket {key} touches in the code.{what} Read it with jira_read_issue, find \
             the endpoints and files, and record them with board_lead noteTouches {{ticket: \"{key}\", endpoints, files}}. \
             Name only what you found in the code."
        ),
    };
    talk::tell_lead(c, None, &text);
    Ok(())
}

pub(super) fn draft(c: &mut Change<'_>, ticket: &str, text: &str) -> IdeResult<()> {
    let key = key(ticket)?;
    let text = text.trim().to_owned();
    if text.is_empty() {
        return Err(IdeError::invalid("Write the comment"));
    }
    let now = c.now_ms;
    let of = notes(c, key);
    of.draft = Some(TicketDraft { text, at_ms: now });
    of.drafting_ms = None;
    c.next = Some("The person sees it in the ticket's comment box and posts it.".into());
    Ok(())
}

/// The person posted the draft, or wants none.
pub(super) fn drop_draft(c: &mut Change<'_>, ticket: &str) -> IdeResult<()> {
    let key = key(ticket)?;
    if let Some(of) = c.state.book.tickets.iter_mut().find(|t| t.key == key) {
        of.draft = None;
        of.drafting_ms = None;
    }
    Ok(())
}

pub(super) fn touches(
    c: &mut Change<'_>,
    ticket: &str,
    endpoints: Vec<TouchedEndpoint>,
    files: Vec<String>,
) -> IdeResult<()> {
    let key = key(ticket)?;
    let endpoints: Vec<TouchedEndpoint> = endpoints
        .into_iter()
        .map(|e| TouchedEndpoint { method: e.method.trim().to_ascii_uppercase(), path: e.path.trim().into(), ..e })
        .filter(|e| !e.method.is_empty() && !e.path.is_empty())
        .collect();
    let mut found: Vec<String> = Vec::new();
    for file in files {
        let file = file.trim().trim_start_matches("./");
        if file.starts_with('/') || file.split('/').any(|part| part == "..") {
            return Err(IdeError::invalid(format!("{file} is not a path in the project")));
        }
        if !file.is_empty() && !found.iter().any(|f| f == file) {
            found.push(file.to_owned());
        }
    }
    let now = c.now_ms;
    let of = notes(c, key);
    of.touches = Some(TicketTouches { endpoints, files: found, at_ms: now });
    of.looking_ms = None;
    Ok(())
}
