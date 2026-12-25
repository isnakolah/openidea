//! Makes the Jira sub-task of each part of a ticket, as the person and only after they approved its
//! brief, and deletes it when they take the approval back before anybody used it. Jira gets the title and the
//! description they read, and nothing of us. What was asked of it is noted before
//! ([`ide_factory::engine::SubTaskTry`]): one whose answer was lost is found by that and not made twice.

use super::runner::Running;
use super::{now_ms, review};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::{SubTaskTry, comments};
use ide_factory::state::{EffectOutcome, TaskRecord};
use ide_factory::{BriefState, Factory, HOME, State, Ticket, secrets};
use ide_jira::{JiraClient, JiraIssue, api, wiki};
use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::Duration;

/// Jira takes 255 characters.
const MAX_SUMMARY: usize = 240;
const MAX_GOAL: usize = 8_000;
/// How often the parent is looked at after an answer that was lost: Jira may still be at it.
const LOOKS: u32 = 3;
const BETWEEN_LOOKS: Duration = Duration::from_millis(if cfg!(test) { 20 } else { 2_000 });

/// The sub-task a part is to have.
#[derive(Debug, PartialEq)]
struct Part {
    /// `CRT-820`.
    parent: String,
    summary: String,
    /// Wiki markup.
    description: String,
    /// The tickets of the other tasks, and what was made for them.
    taken: BTreeSet<String>,
    /// It was asked for before, and nobody knows what came of it.
    tried: Option<SubTaskTry>,
    /// The person's approval stands. Without it nothing is made, only found.
    approved: bool,
}

#[derive(Debug, PartialEq)]
enum Asked {
    /// Nobody wants it any more, or it has a ticket by now.
    Nothing,
    /// The ticket of the whole has no key.
    NoParent,
    For(Box<Part>),
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn cut(text: &str, most: usize) -> String {
    if text.chars().count() <= most {
        return text.to_owned();
    }
    let kept: String = text.chars().take(most - 1).collect();
    format!("{}…", kept.trim_end())
}

/// The goal as Jira shows it. Whoever it names is not told: only the person writes to people.
fn as_wiki(goal: &str) -> String {
    let wiki = wiki::markdown_to_wiki(&cut(secrets::mask(goal).trim(), MAX_GOAL)).text;
    wiki.replace("[~", "[")
}

fn asked(state: &State, id: u32) -> Asked {
    let Some(task) = state.tasks.get(&id) else { return Asked::Nothing };
    if task.ticket.is_some() {
        return Asked::Nothing;
    }
    let Some(whole) = task.card.part_of.and_then(|of| state.tasks.get(&of)) else { return Asked::Nothing };
    let Some(parent) = comments::ticket_of(whole).or_else(|| whole.card.ticket.clone()) else { return Asked::NoParent };
    let repository = task.card.repository.as_deref().unwrap_or(HOME);
    // What the person approved, whatever became of the card since.
    let row = whole.brief.as_ref().and_then(|b| b.rows.iter().find(|r| r.repository == repository));
    let said = |text: Option<&String>| text.filter(|t| !t.trim().is_empty()).cloned();
    let title = said(row.and_then(|r| r.title.as_ref())).unwrap_or_else(|| task.card.title.clone());
    let goal = said(row.and_then(|r| r.goal.as_ref())).unwrap_or_else(|| task.goal.clone());
    let tried = state.book.sub_task_tries.get(&id).filter(|t| t.parent == parent).cloned();
    // A card that only shows Jira's ticket may be the one that is looked for.
    let others = state.tasks.values().filter(|t| t.card.id != id && !t.is_aside() && !t.is_mirror());
    let made = state.book.sub_tasks.iter().filter(|(of, _)| **of != id).map(|(_, key)| key.clone());
    // Another try sends what the first one did.
    let (summary, description) = match &tried {
        Some(t) => (t.summary.clone(), t.description.clone()),
        None => (cut(&one_line(&secrets::mask(&title)), MAX_SUMMARY), as_wiki(&goal)),
    };
    Asked::For(Box::new(Part {
        summary,
        description,
        taken: others.filter_map(comments::ticket_of).chain(made).collect(),
        tried,
        approved: is_approved(whole) && !whole.is_aside() && !task.is_aside(),
        parent,
    }))
}

fn is_approved(whole: &TaskRecord) -> bool {
    whole.brief.as_ref().is_some_and(|b| b.state == BriefState::Approved && b.approved_ms.is_some())
}

impl Part {
    /// Whether `issue` can be the one that `tried` asked for: it was not there before, says what was sent
    /// and belongs to nobody else.
    fn may_be(&self, tried: &SubTaskTry, issue: &JiraIssue) -> bool {
        !tried.known.contains(&issue.key)
            && !self.taken.contains(&issue.key)
            && one_line(&issue.summary) == tried.summary
    }

    /// The one that `tried` asked for. Several, or one nobody can tell whose it is, are the person's to
    /// settle: that is a refusal.
    async fn find(
        &self,
        client: &JiraClient,
        tried: &SubTaskTry,
        cancel: &CancellationToken,
    ) -> IdeResult<Option<JiraIssue>> {
        let mut found = api::sub_tasks(client, &self.parent, cancel).await?;
        found.retain(|issue| self.may_be(tried, issue));
        if found.is_empty() {
            return Ok(None);
        }
        // Somebody else may have written one with the same words.
        let me = api::myself(client, cancel).await?.name;
        let by = |issue: &JiraIssue| issue.reporter.as_ref().and_then(|r| r.name.clone());
        found.retain(|issue| me.is_none() || by(issue).is_none() || by(issue) == me);
        let is_sure = found.iter().all(|issue| me.is_some() && by(issue) == me);
        if found.len() > 1 || !is_sure {
            let keys: Vec<&str> = found.iter().map(|issue| issue.key.as_str()).collect();
            return Err(IdeError::invalid(format!(
                "It may be there already, as {}. Delete what is too much there, then try again",
                keys.join(" or ")
            )));
        }
        Ok(found.pop())
    }

    /// Looks for one whose answer was lost, for as long as Jira may still be making it.
    async fn find_soon(
        &self,
        client: &JiraClient,
        tried: &SubTaskTry,
        cancel: &CancellationToken,
    ) -> IdeResult<Option<JiraIssue>> {
        for look in 1..=LOOKS {
            tokio::select! {
                () = cancel.cancelled() => return Err(IdeError::cancelled()),
                () = tokio::time::sleep(BETWEEN_LOOKS) => {}
            }
            match self.find(client, tried, cancel).await {
                Ok(None) => {}
                Err(e) if look < LOOKS && !is_refusal(&e) && !cancel.is_cancelled() => {}
                Err(e) if is_refusal(&e) || cancel.is_cancelled() => return Err(e),
                Err(e) => {
                    let message = format!("Jira does not say whether it is there already: {}", e.message);
                    return Err(IdeError { message, ..e });
                }
                found => return found,
            }
        }
        Ok(None)
    }
}

/// Jira said no, and says so again however often it is asked. After any other error nobody knows
/// whether it was done.
fn is_refusal(e: &IdeError) -> bool {
    use ErrorKind::{InvalidInput, NotFound, PermissionDenied, Unavailable};
    matches!(e.kind, InvalidInput | NotFound | PermissionDenied | Unavailable)
}

fn refused(reason: impl Into<String>) -> EffectOutcome {
    EffectOutcome::SubTaskRefused { reason: reason.into() }
}

/// Performs [`ide_factory::state::EffectKind::MakeSubTask`] for the part `task`.
pub async fn make(running: &Arc<Running>, task: Option<u32>) -> IdeResult<EffectOutcome> {
    let task = task.ok_or_else(|| IdeError::internal("a sub-task without a task"))?;
    let part = match running.factory.read(|s| asked(s, task)).await? {
        Asked::Nothing => return Ok(EffectOutcome::Done),
        Asked::NoParent => return Ok(refused("The ticket it is a part of is not in Jira")),
        Asked::For(part) => part,
    };
    let host = running.host()?;
    match review::jira(&host, &running.places.root).await {
        Ok((client, _)) => make_in(&client, &running.factory, task, &part, &running.stop).await,
        Err(e) if is_refusal(&e) => Ok(refused(e.message)),
        Err(e) => Err(e),
    }
}

async fn make_in(
    client: &JiraClient,
    factory: &Factory,
    task: u32,
    part: &Part,
    cancel: &CancellationToken,
) -> IdeResult<EffectOutcome> {
    match create(client, factory, task, part, cancel).await {
        Ok(Some(issue)) => {
            // An extra: some projects let nobody choose who does it.
            if part.approved
                && issue.assignee.is_none()
                && let Err(e) = api::take(client, &issue.key, cancel).await
            {
                tracing::info!("factory: assigning {}: {}", issue.key, e.message);
            }
            let ticket = Ticket { key: issue.key, title: issue.summary, kind: issue.issue_type, url: Some(issue.url) };
            Ok(EffectOutcome::SubTaskMade { ticket })
        }
        Ok(None) => Ok(EffectOutcome::Done),
        Err(e) if is_refusal(&e) => Ok(refused(e.message)),
        Err(e) => Err(e),
    }
}

/// `None`: it is not wanted any more, and there is none.
async fn create(
    client: &JiraClient,
    factory: &Factory,
    task: u32,
    part: &Part,
    cancel: &CancellationToken,
) -> IdeResult<Option<JiraIssue>> {
    // An earlier try may have made it without anybody hearing of it.
    if let Some(tried) = &part.tried
        && let Some(found) = part.find_soon(client, tried, cancel).await?
    {
        return Ok(Some(found));
    }
    if !part.approved {
        return Ok(None);
    }
    let project = project_of(&part.parent);
    let Some(kind) = api::sub_task_type(client, project, cancel).await? else {
        return Err(IdeError::invalid(format!("{project} has no sub-tasks in Jira")));
    };
    let known = api::sub_tasks(client, &part.parent, cancel).await?;
    let tried = SubTaskTry {
        parent: part.parent.clone(),
        summary: part.summary.clone(),
        description: part.description.clone(),
        at_ms: now_ms(),
        known: known.into_iter().map(|issue| issue.key).collect(),
    };
    let noted = tried.clone();
    // On record before it is sent. The person may have taken it back while Jira was asked.
    let goes = factory.record(move |c| {
        let goes = matches!(asked(c.state, task), Asked::For(now) if now.approved);
        if goes {
            c.state.book.sub_task_tries.insert(task, noted);
        }
        Ok(goes)
    });
    if !goes.await? {
        return Ok(None);
    }
    let made = api::create_sub_task(client, &part.parent, project, &kind, &tried.summary, &tried.description, cancel);
    match made.await {
        Ok(issue) => Ok(Some(issue)),
        Err(e) if cancel.is_cancelled() => Err(e),
        Err(e) if is_refusal(&e) => {
            // Nothing was made, so nothing is looked for later.
            let forget = factory.record(move |c| {
                c.state.book.sub_task_tries.remove(&task);
                Ok(())
            });
            forget.await?;
            Err(e)
        }
        Err(e) => match part.find_soon(client, &tried, cancel).await? {
            Some(found) => Ok(Some(found)),
            None => Err(e),
        },
    }
}

/// `CRT` of `CRT-820`.
pub(super) fn project_of(key: &str) -> &str {
    key.rsplit_once('-').map_or(key, |(project, _)| project)
}

/// Performs [`ide_factory::state::EffectKind::DropSubTask`]: deletes the sub-task `key` that was made
/// for the part `task`, unless the record knows nothing of that or somebody used it.
pub async fn remove(running: &Arc<Running>, task: Option<u32>, key: &str) -> IdeResult<EffectOutcome> {
    let host = running.host()?;
    match review::jira(&host, &running.places.root).await {
        Ok((client, _)) => remove_in(&client, &running.factory, task, key, &running.stop).await,
        Err(e) if is_refusal(&e) => Ok(refused(not_deleted(key))),
        Err(e) => Err(e),
    }
}

async fn is_ours(factory: &Factory, task: Option<u32>, key: &str) -> IdeResult<bool> {
    factory.read(|s| task.and_then(|t| s.book.sub_tasks.get(&t)).is_some_and(|made| made == key)).await
}

fn not_ours(key: &str) -> EffectOutcome {
    refused(format!("{key} was not made here, so it was not deleted."))
}

fn not_deleted(key: &str) -> String {
    format!("Jira did not let {key} be deleted. Close it there.")
}

async fn remove_in(
    client: &JiraClient,
    factory: &Factory,
    task: Option<u32>,
    key: &str,
    cancel: &CancellationToken,
) -> IdeResult<EffectOutcome> {
    if !is_ours(factory, task, key).await? {
        return Ok(not_ours(key));
    }
    let now = match api::sub_task_use(client, key, cancel).await {
        Ok(now) => now,
        Err(e) if e.kind == ErrorKind::NotFound => return Ok(EffectOutcome::Done),
        Err(e) if is_refusal(&e) => return Ok(refused(not_deleted(key))),
        Err(e) => return Err(e),
    };
    if now.parent.is_none() || !now.untouched {
        return Ok(refused(format!("{key} is in use in Jira, so it was not deleted. Close it there.")));
    }
    // The record may have changed while Jira was asked.
    if !is_ours(factory, task, key).await? {
        return Ok(not_ours(key));
    }
    match api::delete_sub_task(client, key, cancel).await {
        Ok(()) => Ok(EffectOutcome::Done),
        Err(e) if e.kind == ErrorKind::NotFound => Ok(EffectOutcome::Done),
        Err(e) if is_refusal(&e) => {
            tracing::info!("factory: deleting {key}: {}", e.message);
            Ok(refused(not_deleted(key)))
        }
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests;
