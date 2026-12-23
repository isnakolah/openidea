//! What the team learned: drawn from work that came back and then passed, or written down by the
//! Lead, and told to whoever starts similar work. A lesson that does not help is retired.

use super::{rules, talk, work};
use crate::change::Change;
use crate::model::*;
use crate::policy;
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use std::cmp::Ordering;

/// Lessons a Builder is told at once: more would be read by nobody.
pub const TOLD: usize = 3;
/// Lessons that are kept besides the rules of the person; the oldest the factory drew itself go first.
const KEPT: usize = 60;
/// Tasks that show whether a lesson helps.
const ENOUGH: usize = 5;
const LONGEST: usize = 400;

fn short(text: &str) -> String {
    cut(text, LONGEST)
}

fn cut(text: &str, longest: usize) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match line.char_indices().nth(longest) {
        Some((at, _)) => format!("{}…", line[..at].trim_end()),
        None => line,
    }
}

/// Whether a lesson says something about work on these paths.
fn applies(lesson: &Lesson, task: &TaskRecord) -> bool {
    lesson.paths.is_empty()
        || task.may_touch.is_empty()
        || lesson.paths.iter().any(|a| task.may_touch.iter().any(|b| policy::overlap(a, b)))
}

/// Which of two lessons that both apply to `task` is told first.
fn first(task: &TaskRecord, a: &Lesson, b: &Lesson) -> Ordering {
    // TODO(human): rank by whether a lesson has helped (`given`, `came_back`), not only by its kind and age.
    // Named places before general ones, then what somebody wrote down, then the newest.
    let placed = |l: &Lesson| !l.paths.is_empty() && !task.may_touch.is_empty();
    let written = |l: &Lesson| l.by != "Factory";
    placed(b).cmp(&placed(a)).then(written(b).cmp(&written(a))).then(b.at_ms.total_cmp(&a.at_ms))
}

/// The lessons for work on `task`, the most useful first.
fn relevant<'a>(state: &'a State, task: &TaskRecord) -> Vec<&'a Lesson> {
    // Every agent reads the rules with a name when it starts: they take no place here.
    let named = |l: &Lesson| state.book.health.words.iter().any(|w| w.rule == l.id && w.name.is_some());
    let mut out: Vec<&Lesson> = state
        .book
        .lessons
        .iter()
        .filter(|l| !l.retired && l.task != Some(task.card.id) && applies(l, task) && !named(l))
        .collect();
    out.sort_by(|a, b| first(task, a, b));
    // What the person agreed to is told whatever else there is.
    let rules = &state.book.health.rules;
    let agreed = |l: &&Lesson| rules.iter().any(|r| r.lesson.as_ref() == Some(&l.id));
    out.sort_by_key(|l| !agreed(l));
    out.truncate(TOLD.max(out.iter().filter(|l| agreed(l)).count()));
    out
}

/// What the Builder of a task was told.
pub fn told(state: &State, task: u32) -> impl Iterator<Item = &Lesson> {
    state.book.lessons.iter().filter(move |l| l.given.contains(&task))
}

/// Work begins: its lessons are settled now, so that what came of them can be counted.
pub(super) fn give(c: &mut Change<'_>, id: u32) {
    let Some(task) = c.state.tasks.get(&id) else { return };
    let ids: Vec<String> = relevant(c.state, task).into_iter().map(|l| l.id.clone()).collect();
    for l in c.state.book.lessons.iter_mut().filter(|l| ids.contains(&l.id) && !l.given.contains(&id)) {
        l.given.push(id);
    }
}

/// The work came back although its Builder was told. A lesson most of whose tasks still come back
/// only takes up room.
pub(super) fn came_back(c: &mut Change<'_>, id: u32) {
    for l in c.state.book.lessons.iter_mut().filter(|l| l.given.contains(&id) && !l.came_back.contains(&id)) {
        l.came_back.push(id);
        l.retired |= l.by == "Factory" && l.given.len() >= ENOUGH && l.came_back.len() * 2 > l.given.len();
    }
}

/// A task that had come back is done: what failed and what repaired it is worth knowing.
pub(super) fn from_returns(c: &mut Change<'_>, id: u32) {
    // An answer that was incomplete says nothing about the next change.
    let Some(task) = c.state.tasks.get(&id).filter(|t| !t.finds) else { return };
    let mut found: Vec<(String, String)> = Vec::new();
    for (i, k) in task.candidates.iter().enumerate() {
        let Some(failed) = k.note.as_deref().filter(|n| k.state == CandidateState::Returned && !work::faultless(n))
        else {
            continue;
        };
        let repaired = task.candidates.get(i + 1).and_then(|next| next.note.clone());
        // The last failure of the same thing is the one its repair belongs to.
        found.retain(|(f, _)| f != failed);
        found.push((failed.to_owned(), repaired.filter(|r| r != failed).unwrap_or_default()));
    }
    let title = task.card.title.clone();
    let paths = task.may_touch.clone();
    for (failed, repaired) in found.into_iter().rev().take(2) {
        let mut text = format!("Before you hand over, make sure of this: {failed}.");
        if !repaired.is_empty() {
            text.push_str(&format!(" What repaired it: {}", repaired.trim_end_matches('.')));
            text.push('.');
        }
        keep(c, &text, &format!("It sent #{id} {title} back."), paths.clone(), Some(id), "Factory");
    }
}

pub(super) fn keep(
    c: &mut Change<'_>,
    text: &str,
    why: &str,
    paths: Vec<String>,
    task: Option<u32>,
    by: &str,
) -> String {
    // What the person decided is kept as they said it.
    let text = if by == "You" { cut(text, rules::LONGEST) } else { short(text) };
    if let Some(same) = c.state.book.lessons.iter_mut().find(|l| l.text == text) {
        // Learned again: it counts from now.
        same.at_ms = c.now_ms;
        same.retired = false;
        for path in paths {
            if !same.paths.is_empty() && !same.paths.contains(&path) {
                same.paths.push(path);
            }
        }
        return same.id.clone();
    }
    let id = talk::new_id();
    c.state.book.lessons.push(Lesson {
        id: id.clone(),
        text,
        why: short(why),
        paths,
        task,
        by: by.into(),
        at_ms: c.now_ms,
        given: Vec::new(),
        came_back: Vec::new(),
        retired: false,
    });
    trim(c.state);
    id
}

/// Lets the oldest lessons go. What the person decided stays for as long as it is in effect.
pub(super) fn trim(state: &mut State) {
    let lessons = &mut state.book.lessons;
    let decided = |l: &Lesson| l.by == "You" && !l.retired;
    while lessons.iter().filter(|l| !decided(l)).count() > KEPT {
        let oldest = lessons
            .iter()
            .position(|l| l.retired)
            .or_else(|| lessons.iter().position(|l| l.by == "Factory"))
            .or_else(|| lessons.iter().position(|l| !decided(l)));
        let Some(oldest) = oldest else { return };
        lessons.remove(oldest);
    }
}

pub(super) fn remember(
    c: &mut Change<'_>,
    text: &str,
    why: &str,
    paths: Vec<String>,
    task: Option<u32>,
) -> IdeResult<()> {
    if text.trim().is_empty() || why.trim().is_empty() {
        return Err(IdeError::invalid("Say what to remember and why"));
    }
    if let Some(task) = task {
        work::get(c.state, task)?;
    }
    let paths = paths.into_iter().map(|p| p.trim().to_owned()).filter(|p| !p.is_empty()).collect();
    let by = c.author();
    c.made = Some(keep(c, text, why, paths, task, &by));
    c.next = Some("Whoever starts work there is told.".into());
    Ok(())
}

pub(super) fn forget(c: &mut Change<'_>, lesson: &str) -> IdeResult<()> {
    let found = c.state.book.lessons.iter_mut().find(|l| l.id == lesson);
    found.ok_or_else(|| IdeError::not_found("There is no such lesson"))?.retired = true;
    Ok(())
}
