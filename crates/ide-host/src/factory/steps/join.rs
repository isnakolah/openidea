//! Calls that are one step to whoever watches: edits of one file soon after each other, and
//! reads in a row.

use super::model::{MaskedText, StepEnd, StepLines, StepTexts, StepVerb, WorkStep, WorkStepKind};
use super::words::Draft;

/// Edits of one file this far apart are still one step.
const SOON_MS: f64 = 45_000.0;
/// So many calls are joined at most: all of them are kept in memory meanwhile.
const MOST: usize = 100;

/// Whether `next` goes on with the step made of `parts`, by the same member and with no other step
/// in between.
pub(super) fn goes_on(parts: &[Draft], next: &WorkStep) -> bool {
    let Some(last) = parts.last().map(|d| &d.step).filter(|_| parts.len() < MOST) else { return false };
    if last.texts != next.texts && [last.texts, next.texts].contains(&StepTexts::NotKept) {
        // It would pass for the text of both.
        return false;
    }
    match (last.kind, next.kind) {
        (WorkStepKind::Read, WorkStepKind::Read) => true,
        (WorkStepKind::Edit, WorkStepKind::Edit) => {
            let before = last.ended_ms.unwrap_or(last.started_ms);
            last.path.is_some() && last.path == next.path && next.started_ms - before <= SOON_MS
        }
        _ => false,
    }
}

/// The one step that `parts` are.
pub(super) fn together(parts: &[Draft]) -> Draft {
    let Some((first, rest)) = parts.split_first() else {
        return Draft::new(WorkStepKind::Other, StepVerb::Use);
    };
    let mut all = first.clone();
    if rest.is_empty() {
        return all;
    }
    let last = &parts[parts.len() - 1].step;
    all.step.joined = parts.len() as u32;
    all.withheld = parts.iter().any(|p| p.withheld);
    let has = |texts| parts.iter().any(|p| p.step.texts == texts);
    all.step.texts = match () {
        () if has(StepTexts::Waiting) => StepTexts::Waiting,
        () if has(StepTexts::NotKept) => StepTexts::NotKept,
        () => StepTexts::Shown,
    };
    all.step.hidden = parts.iter().any(|p| p.step.hidden);
    let runs = parts.iter().any(|p| p.step.end.is_none());
    all.step.ended_ms = if runs { None } else { parts.iter().filter_map(|p| p.step.ended_ms).reduce(f64::max) };
    match all.step.kind {
        WorkStepKind::Edit => {
            all.step.end = if runs { None } else { last.end };
            all.step.verb = match last.verb {
                StepVerb::Delete => StepVerb::Delete,
                _ if first.step.verb == StepVerb::Write => StepVerb::Write,
                verb => verb,
            };
            edits(&mut all, parts);
        }
        _ => {
            let failed = parts.iter().all(|p| p.step.end == Some(StepEnd::Failed));
            let stopped = parts.iter().any(|p| p.step.end == Some(StepEnd::Stopped));
            all.step.end = match () {
                () if runs => None,
                () if failed => Some(StepEnd::Failed),
                () if stopped => Some(StepEnd::Stopped),
                () => Some(StepEnd::Done),
            };
            reads(&mut all, parts);
        }
    }
    all
}

fn edits(all: &mut Draft, parts: &[Draft]) {
    let sum = |of: fn(&WorkStep) -> Option<u32>| parts.iter().filter_map(|p| of(&p.step)).reduce(|a, b| a + b);
    all.step.added = sum(|s| s.added);
    all.step.removed = sum(|s| s.removed);
    all.step.lines = parts.iter().filter_map(|p| p.step.lines).reduce(spanning);
    if let Some(file) = all.body.files.first_mut() {
        (file.added, file.removed, file.lines) = (all.step.added, all.step.removed, all.step.lines);
    }
    let diffs = parts.iter().filter_map(|p| p.body.diff.as_ref());
    all.body.diff = diffs.cloned().reduce(|a, b| {
        // They are of one file, whose name stands at the top.
        let hunks = b.as_str().find("@@").map_or("", |at| &b.as_str()[at..]).to_owned();
        a.part(|before| format!("{}\n{hunks}", before.trim_end_matches('\n')))
    });
}

fn reads(all: &mut Draft, parts: &[Draft]) {
    all.body.files.clear();
    for file in parts.iter().flat_map(|p| &p.body.files) {
        match all.body.files.iter_mut().find(|f| f.path == file.path) {
            Some(known) => known.lines = known.lines.zip(file.lines).map(|(a, b)| spanning(a, b)),
            None => all.body.files.push(file.clone()),
        }
    }
    let named = parts.iter().rfind(|p| !p.body.files.is_empty());
    let shown = named.unwrap_or(&parts[parts.len() - 1]);
    all.step.verb = shown.step.verb;
    all.step.object = shown.step.object.clone();
    all.step.path = shown.step.path.clone();
    all.step.lines = shown.step.lines;
    let several = all.body.files.len() > 1;
    all.step.count = several.then_some(all.body.files.len() as u32);
    // The text of one of several files would pass for all of them.
    let output: Option<MaskedText> = shown.body.output.clone().filter(|_| !several);
    all.body.earlier_lines = if output.is_some() { shown.body.earlier_lines } else { 0 };
    all.body.hidden_lines = if output.is_some() { shown.body.hidden_lines.clone() } else { Vec::new() };
    all.body.output = output;
}

fn spanning(a: StepLines, b: StepLines) -> StepLines {
    StepLines { from: a.from.min(b.from), to: a.to.max(b.to) }
}
