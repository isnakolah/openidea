//! The Committer in the record: its sheet for each hand-over, what it asks, and what the person does
//! with a file. No Git here. What has to happen there is a wish on the task ([`SheetMove`]) and the
//! effect [`EffectKind::Recommit`]; the host answers it with [`committed`] or [`refused`].
//!
//! Moves of one action share one id. A changed message names its commit where the others name a path.
//! What takes a move back is called `undo-` and the id of that move.

use super::view::{digits, listed};
use super::{LEASE_MS, decide, talk, work};
use crate::change::{CandidateFacts, Change};
use crate::model::*;
use crate::secrets;
use crate::state::{EffectKind, SheetMove, State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, BTreeSet};

#[cfg(test)]
mod tests;

pub(super) const NAME: &str = "Committer";
/// Every question of the Committer begins with it.
const QUESTION: &str = "commit-";
const UNDO: &str = "undo-";

const LEAVE_OUT: &str = "leaveOut";
const INCLUDE: &str = "include";
const MOVE: &str = "move";
const MOVE_KEY: &str = "moveKey";
const NOT_SECRET: &str = "notSecret";

/// What the host made of a move.
#[derive(Clone, Debug, PartialEq)]
pub struct Recommitted {
    pub sheet: CommitSheet,
    pub facts: Option<CandidateFacts>,
    /// The files of the candidate are the same: what was shown about them still holds.
    pub same_tree: bool,
}

/// Where the change of a move to a task of its own is kept, in the factory's data folder.
pub fn patch_file(move_id: &str) -> String {
    format!("moves/{move_id}.patch")
}

fn name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn names(paths: &[String]) -> String {
    match paths {
        [] | [_] | [_, _] => listed(&paths.iter().map(|p| name(p)).collect::<Vec<_>>()),
        _ => digits(paths.len(), "file", "files"),
    }
}

/// How the person knows the task: by its ticket, else by its number.
fn called(task: &TaskRecord) -> String {
    task.ticket.as_ref().map_or_else(|| format!("#{}", task.card.id), |t| t.key.clone())
}

fn sentence(text: &str) -> String {
    let text = text.trim();
    if text.is_empty() || text.ends_with(['.', '!', '?']) { text.to_owned() } else { format!("{text}.") }
}

// ---------------------------------------------------------------------------------------------
// Where a task stands with it

fn sheet(task: &TaskRecord) -> Option<&CommitSheet> {
    task.sheet.as_ref()
}

fn has(commits: &[SheetCommit], path: &str) -> bool {
    commits.iter().flat_map(|c| &c.files).any(|f| f.path == path)
}

fn in_commit(sheet: &CommitSheet, path: &str) -> bool {
    has(&sheet.commits, path)
}

fn left<'a>(sheet: &'a CommitSheet, path: &str) -> Option<&'a LeftFile> {
    sheet.left.iter().find(|f| f.file.path == path)
}

/// The file its open question is about.
fn asked(sheet: &CommitSheet) -> Option<&LeftFile> {
    let mut open = sheet.left.iter().filter(|f| f.decision.is_none());
    if sheet.state != CommitState::HeldBack {
        return open.find(|f| f.reason == LeftReason::EitherWay);
    }
    let secret: Vec<&LeftFile> = open.filter(|f| f.reason == LeftReason::Secret && !f.secrets.is_empty()).collect();
    // A file that is a secret by its name is never needed in a commit.
    secret.iter().find(|f| !secrets::by_name(&f.file.path)).or(secret.first()).copied()
}

/// A secret is in a file the task needs: nothing goes on before the person has answered.
pub(super) fn held_back(task: &TaskRecord) -> bool {
    task.card.state == TaskState::Building
        && !task.is_aside()
        && sheet(task).is_some_and(|s| s.state == CommitState::HeldBack && s.decision.is_some())
}

pub(super) fn waits_for(state: &State, task: &TaskRecord) -> Option<(HoldReason, String)> {
    let id = sheet(task)?.decision.as_ref()?;
    let d = state.decisions.iter().find(|d| d.id == *id)?;
    Some((HoldReason::Decision, format!("Waits for your answer: {}", d.question)))
}

/// The candidate was taken apart for a move and is not put together again. Nobody else has the task.
pub(super) fn rebuilding(task: &TaskRecord) -> bool {
    task.card.state == TaskState::Building
        && task.lease.is_none()
        && task.candidate().is_some_and(|k| {
            k.state == CandidateState::Replaced && task.rounds.last().is_none_or(|r| r.number == k.round)
        })
}

/// Somebody builds it, or will: a move about its commits holds from the next hand-over on.
fn builder_has(task: &TaskRecord) -> bool {
    task.card.state == TaskState::Building && !rebuilding(task)
}

/// The moves of a task the host has not carried out yet.
fn under_way(c: &Change<'_>, task: u32) -> BTreeSet<String> {
    let new = c.effects.iter().filter(|(t, _)| *t == Some(task)).map(|(_, k)| k);
    let open = c.open.iter().filter(|e| e.task == Some(task) && !c.dropped.contains(&e.id)).map(|e| &e.kind);
    new.chain(open)
        .filter_map(|k| match k {
            EffectKind::Recommit { move_id } => Some(move_id),
            _ => None,
        })
        .filter(|id| c.recommitted.as_ref() != Some(*id))
        .cloned()
        .collect()
}

/// Whether the Committer has something to do for the task.
pub(super) fn at_it(c: &Change<'_>, task: &TaskRecord) -> bool {
    !under_way(c, task.card.id).is_empty()
}

/// Whether the card shows the Committer as the one who has it.
pub(super) fn with_committer(task: &TaskRecord) -> bool {
    let step = task.step.as_ref().is_some_and(|s| s.ended_ms.is_none());
    let sorts =
        task.card.state == TaskState::Building && !step && sheet(task).is_some_and(|s| s.state == CommitState::Sorting);
    !task.is_aside() && (sorts || held_back(task) || rebuilding(task))
}

/// The change this task is about is not taken out of the other one yet.
pub(super) fn change_comes(state: &State, task: &TaskRecord) -> bool {
    let id = Some(task.card.id);
    task.left_patch.is_none() && state.tasks.values().filter_map(sheet).flat_map(|s| &s.left).any(|f| f.moved_to == id)
}

/// Whether a file still is what the person included. One from before contents were kept counts as that.
fn as_included(task: &TaskRecord, path: &str, contents: &BTreeMap<String, String>) -> bool {
    task.sheet_included.get(path).is_none_or(|seen| contents.get(path) == Some(seen))
}

/// What the person decided about each file, for [`crate::commits::sort`]. A file they included counts
/// only with the content they saw; `contents` are the digests of the files as they are now.
pub fn decided(task: &TaskRecord, contents: &BTreeMap<String, String>) -> BTreeMap<String, LeftDecision> {
    let holds = |path: &str, d: LeftDecision| d != LeftDecision::Included || as_included(task, path, contents);
    task.sheet_decided.iter().filter(|(path, d)| holds(path, **d)).map(|(path, d)| (path.clone(), *d)).collect()
}

/// Keeps what each file holds, with the sheet the person sees. A file that was included before contents
/// were kept is held to the one it has now.
fn keep_contents(c: &mut Change<'_>, task: u32) {
    if c.contents.is_empty() {
        return;
    }
    let contents = c.contents.clone();
    let Some(record) = c.state.tasks.get_mut(&task) else { return };
    for (path, _) in record.sheet_decided.iter().filter(|(_, d)| **d == LeftDecision::Included) {
        if let Some(now) = contents.get(path) {
            record.sheet_included.entry(path.clone()).or_insert_with(|| now.clone());
        }
    }
    record.sheet_contents = contents;
}

/// Notes a decision that holds for later hand-overs too, or takes it off.
fn remember(task: &mut TaskRecord, path: &str, decision: Option<LeftDecision>) {
    let seen = task.sheet_contents.get(path).filter(|_| decision == Some(LeftDecision::Included)).cloned();
    match seen {
        Some(seen) => drop(task.sheet_included.insert(path.to_owned(), seen)),
        None => drop(task.sheet_included.remove(path)),
    }
    match decision {
        Some(decision) => drop(task.sheet_decided.insert(path.to_owned(), decision)),
        None => drop(task.sheet_decided.remove(path)),
    }
}

/// Whether the person themselves took this file in. `path` is relative to the project, which may be
/// in a folder of its repository; the sheet names files from the top.
/// Only as they saw it: what somebody made of it since is judged like any other change.
pub(super) fn taken_in(task: &TaskRecord, path: &str, contents: &BTreeMap<String, String>) -> bool {
    let Some(sheet) = sheet(task) else { return false };
    let taken = |p: &str| task.sheet_decided.get(p) == Some(&LeftDecision::Included) && as_included(task, p, contents);
    if in_commit(sheet, path) {
        return taken(path);
    }
    let below = format!("/{path}");
    sheet.commits.iter().flat_map(|c| &c.files).any(|f| f.path.ends_with(&below) && taken(&f.path))
}

/// The card's line once the commits are made.
pub(super) fn checks_run(task: &TaskRecord) -> String {
    match sheet(task).map_or(0, |s| s.commits.len()) {
        0 => String::new(),
        n => format!("{}. The checks run", digits(n, "commit", "commits")),
    }
}

/// What is on the remote stays as it is. Whether that changed anything.
pub(super) fn show_pushed(task: &mut TaskRecord) -> bool {
    let Some(pr) = &task.card.pull_request else { return false };
    let Some(sheet) = &mut task.sheet else { return false };
    let all = sheet.candidate.as_ref() == Some(&pr.candidate);
    let open = sheet.commits.iter().any(|k| !k.pushed);
    if sheet.pushed && sheet.undo.is_none() && !(all && open) {
        return false;
    }
    sheet.pushed = true;
    sheet.undo = None;
    if all {
        for commit in &mut sheet.commits {
            commit.pushed = true;
        }
    }
    true
}

/// The task is done: nothing about its commits is decided any more.
pub(super) fn over(task: &mut TaskRecord) {
    task.moves_wanted.clear();
    if let Some(sheet) = &mut task.sheet {
        sheet.undo = None;
        sheet.decision = None;
        sheet.adding.clear();
        sheet.sorting.clear();
        sheet.state = CommitState::Ready;
    }
}

// ---------------------------------------------------------------------------------------------
// A hand-over is sorted

/// The Committer reads what the hand-over changed.
pub fn sorting(c: &mut Change<'_>, task: u32, files: Vec<SheetFile>) -> IdeResult<()> {
    let record = work::get(c.state, task)?;
    c.task = Some(task);
    if !builder_has(record) || record.is_aside() {
        return Err(IdeError::invalid(format!("#{task} is not being built now.")));
    }
    if held_back(record) {
        return Err(IdeError::unavailable(format!("#{task} waits for the person's decision.")));
    }
    if files.is_empty() {
        return Ok(());
    }
    withdraw(c, task);
    let carried = still_moving(c, task);
    let now = c.now_ms;
    let record = work::get_mut(c.state, task)?;
    if let Some(step) = &mut record.step {
        // Its tool call goes on, and the card says what happens in it.
        step.ended_ms.get_or_insert(now);
    }
    if let Some(lease) = &mut record.lease {
        lease.until_ms = now + LEASE_MS;
    }
    record.card.line = format!("Sorting {}", digits(files.len(), "changed file", "changed files"));
    record.sheet = Some(CommitSheet {
        state: CommitState::Sorting,
        candidate: Some(work::letter(record.candidates.len())),
        commits: Vec::new(),
        left: carried,
        sorting: files,
        adding: Vec::new(),
        decision: None,
        note: None,
        undo: None,
        pushed: record.card.pull_request.is_some(),
        at_ms: now,
    });
    prune(c, task);
    c.touch(task);
    Ok(())
}

/// Files on their way to a task of their own, which a new sheet must not forget.
fn still_moving(c: &Change<'_>, task: u32) -> Vec<LeftFile> {
    let ids = under_way(c, task);
    let Some(record) = c.state.tasks.get(&task) else { return Vec::new() };
    let moves = |path: &str| {
        let of = |m: &SheetMove| m.path == path && m.decision == LeftDecision::Moved && ids.contains(&m.id);
        record.moves_wanted.iter().any(of)
    };
    sheet(record).into_iter().flat_map(|s| &s.left).filter(|f| moves(&f.file.path)).cloned().collect()
}

/// The sorting was cut off, or came to nothing: the hand-over did not happen.
pub fn stopped(c: &mut Change<'_>, task: u32) {
    let Some(record) = c.state.tasks.get_mut(&task) else { return };
    if let Some(sheet) = record.sheet.as_mut().filter(|s| s.state == CommitState::Sorting) {
        sheet.state = CommitState::Ready;
        sheet.sorting.clear();
        if sheet.left.is_empty() {
            record.sheet = None;
        }
        record.card.line = String::new();
        c.touch(task);
    }
}

/// What it made of the hand-over. Raises the question when a file waits for the person. A sheet that
/// holds back names the file with the secret in `left`.
pub fn sorted(c: &mut Change<'_>, task: u32, mut sheet: CommitSheet) -> IdeResult<()> {
    let record = work::get(c.state, task)?;
    c.task = Some(task);
    if !builder_has(record) {
        return Err(IdeError::invalid(format!("#{task} is not being built now.")));
    }
    withdraw(c, task);
    for file in still_moving(c, task) {
        if left(&sheet, &file.file.path).is_none() {
            sheet.left.push(file);
        }
    }
    let now = c.now_ms;
    let record = work::get_mut(c.state, task)?;
    for file in sheet.left.iter_mut().filter(|f| f.decision.is_none()) {
        file.decision = record.sheet_decided.get(&file.file.path).copied().filter(|d| *d == LeftDecision::LeftOut);
    }
    sheet.sorting.clear();
    sheet.adding.clear();
    (sheet.decision, sheet.undo) = (None, None);
    sheet.pushed |= record.card.pull_request.is_some();
    sheet.at_ms = now;
    // The one that is about to be handed over. Hand-overs are told apart by it.
    sheet.candidate = Some(work::letter(record.candidates.len()));
    if sheet.state != CommitState::HeldBack {
        sheet.state = CommitState::Ready;
    } else if asked(&sheet).is_none() {
        return Err(IdeError::invalid("A hand-over is held back only for a file that holds a secret"));
    }
    if let Some(lease) = &mut record.lease {
        lease.until_ms = now + LEASE_MS;
    }
    record.card.line = String::new();
    let made = made(&sheet);
    let out = left_out(&sheet);
    record.sheet = Some(sheet);
    keep_contents(c, task);
    prune(c, task);
    if let Some(made) = made {
        talk::say(c, Some(task), MessageKind::Notice, NAME, &made);
    }
    if !ask(c, task)
        && let Some(out) = out
    {
        talk::say(c, Some(task), MessageKind::Text, NAME, &out);
    }
    c.touch(task);
    Ok(())
}

fn is_out(file: &LeftFile) -> bool {
    matches!(file.decision, None | Some(LeftDecision::LeftOut))
}

/// "2 commits, 3 files. Nothing left out".
fn made(sheet: &CommitSheet) -> Option<String> {
    if sheet.commits.is_empty() {
        return None;
    }
    let files: BTreeSet<&str> = sheet.commits.iter().flat_map(|c| &c.files).map(|f| f.path.as_str()).collect();
    let all = if sheet.left.iter().any(is_out) { "" } else { ". Nothing left out" };
    let commits = digits(sheet.commits.len(), "commit", "commits");
    Some(format!("{commits}, {}{all}", digits(files.len(), "file", "files")))
}

/// What the Committer says about what it left out. It names two files at most, those the person would
/// miss first.
fn left_out(sheet: &CommitSheet) -> Option<String> {
    let mut files: Vec<&LeftFile> = sheet.left.iter().filter(|f| is_out(f)).collect();
    let all = files.len();
    if all == 0 {
        return None;
    }
    files.sort_by_key(|f| match f.reason {
        LeftReason::Secret => 0,
        LeftReason::Yours => 1,
        _ => 2,
    });
    let telling = files.iter().filter(|f| matches!(f.reason, LeftReason::Secret | LeftReason::Yours)).count();
    let named: Vec<String> = files
        .iter()
        .take(if telling == 0 { 2 } else { telling.min(2) })
        .map(|f| {
            let name = name(&f.file.path);
            match f.reason {
                LeftReason::Secret => format!("a {} in `{name}`", kind_of(f)),
                LeftReason::Yours => format!("your edit in `{name}`"),
                _ => format!("`{name}`"),
            }
        })
        .collect();
    let among = if named.len() < all { ", among them " } else { ": " };
    let end = if all == 1 { "It is not needed here." } else { "None of them is needed here." };
    Some(format!("Left out {}{among}{}. {end}", digits(all, "file", "files"), listed(&named)))
}

/// The value the file is held for; `None` when only its name says that it holds one.
fn value_in(file: &LeftFile) -> Option<&SecretFound> {
    file.secrets.iter().find(|s| s.kind != SecretKind::FileName)
}

fn kind_of(file: &LeftFile) -> &'static str {
    match value_in(file).map(|s| s.kind) {
        Some(SecretKind::Password) => "password",
        Some(SecretKind::Token) => "token",
        _ => "key",
    }
}

// ---------------------------------------------------------------------------------------------
// Its questions

pub(super) fn is_question(d: &Decision) -> bool {
    d.id.starts_with(QUESTION)
}

/// Its open question about the task lost its point.
pub(super) fn withdraw(c: &mut Change<'_>, task: u32) {
    decide::withdraw(c, task, is_question);
    if let Some(sheet) = c.state.tasks.get_mut(&task).and_then(|t| t.sheet.as_mut()) {
        sheet.decision = None;
        if sheet.state == CommitState::Asks {
            sheet.state = CommitState::Ready;
        }
    }
}

fn is_test(path: &str) -> bool {
    let path = path.to_lowercase();
    let mut parts = path.rsplit('/');
    let name = parts.next().unwrap_or_default();
    let word =
        |w: &str| ["test", "tests", "spec", "should"].iter().any(|end| w.ends_with(end)) && !w.ends_with("latest");
    name.starts_with("test_")
        || name.split('.').any(word)
        || parts.any(|p| matches!(p, "test" | "tests" | "e2e" | "__tests__"))
}

fn question(task: u32, file: &LeftFile, held: bool) -> Decision {
    let name = name(&file.file.path);
    let mut d = decide::blank(DecisionKind::Choice, Some(task), String::new());
    d.id = format!("{QUESTION}{task}-{}", talk::new_id());
    d.by = NAME.into();
    if held {
        let what = kind_of(file);
        let line = value_in(file).map(|s| format!(" on line {}", s.line + 1)).unwrap_or_default();
        let who = if is_test(&file.file.path) { "The test" } else { "The code" };
        d.question = format!("Move this {what} out of the code?");
        d.why = Some(format!(
            "`{name}` holds a {what}{line}. It is in no commit. {who} can read it from `.env.local`, which Git ignores."
        ));
        d.options = vec![
            decide::option(MOVE_KEY, "Move It to .env.local", "", true),
            decide::option(NOT_SECRET, "Not a Secret", "", false),
        ];
        d.blocks = vec![task];
        return d;
    }
    // Whoever sorted it may have put the question already, before the reason.
    let why = file.why.trim();
    let (asks, why) = match why.split_once('?') {
        Some((asks, why)) if !asks.contains('.') => (Some(format!("{}?", asks.trim())), why.trim()),
        _ => (None, why),
    };
    d.question = asks.unwrap_or_else(|| format!("Keep the change in {name} for everyone?"));
    let why = match why {
        "" => format!("`{name}` was changed too."),
        why if why.contains(name) => sentence(why),
        why => format!("`{name}`: {}", sentence(why)),
    };
    d.why = Some(format!("{why} Everyone who works on the project gets it. No check needs it."));
    d.options = vec![
        decide::option(LEAVE_OUT, "Leave It Out", "", true),
        decide::option(INCLUDE, "Include It", "", false),
        decide::option(MOVE, "Move to Its Own Task", "", false),
    ];
    d
}

/// Asks about the first file that waits for the person, one at a time. Whether a question is open.
fn ask(c: &mut Change<'_>, task: u32) -> bool {
    let Some(sheet) = c.state.tasks.get(&task).and_then(sheet) else { return false };
    if sheet.decision.is_some() {
        return true;
    }
    let held = sheet.state == CommitState::HeldBack;
    let new = asked(sheet).map(|f| question(task, f, held));
    // The receipt names what the person did, not what is asked next.
    let made = c.made.clone();
    let id = new.map(|d| decide::put(c, d));
    c.made = made;
    let open = id.is_some();
    set_question(c, task, id);
    open
}

fn set_question(c: &mut Change<'_>, task: u32, id: Option<String>) {
    let Some(sheet) = c.state.tasks.get_mut(&task).and_then(|t| t.sheet.as_mut()) else { return };
    if sheet.state != CommitState::HeldBack || id.is_none() {
        sheet.state = if id.is_some() { CommitState::Asks } else { CommitState::Ready };
    }
    sheet.decision = id;
}

/// The person did something with the file that is asked about: that is the answer. `None`: none of
/// those that were offered.
fn settle_question(c: &mut Change<'_>, task: u32, paths: &[String], option: Option<&str>) {
    let now = c.now_ms;
    let Some(sheet) = c.state.tasks.get(&task).and_then(sheet) else { return };
    let Some(id) = sheet.decision.clone() else { return };
    if !asked(sheet).is_some_and(|f| paths.contains(&f.file.path)) {
        return;
    }
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == id && d.state == DecisionState::Waiting) {
        d.state = if option.is_some() { DecisionState::Answered } else { DecisionState::Withdrawn };
        d.answer = option.map(Into::into);
        d.answered_ms = Some(now);
        d.revision += 1;
    }
    set_question(c, task, None);
}

/// Takes the answer to one of its questions. `false`: it is somebody else's.
pub fn answered(c: &mut Change<'_>, decision: &Decision, option: &str) -> IdeResult<bool> {
    let Some(task) = decision.task.filter(|_| is_question(decision)) else { return Ok(false) };
    let record = work::get(c.state, task)?;
    let Some(sheet) = sheet(record).filter(|s| s.decision.as_ref() == Some(&decision.id)) else { return Ok(true) };
    let held = sheet.state == CommitState::HeldBack;
    let Some(file) = asked(sheet).cloned() else {
        set_question(c, task, None);
        return Ok(true);
    };
    let paths = vec![file.file.path.clone()];
    let message = c.message.clone();
    match option {
        NOT_SECRET => {
            let prints = file.secrets.iter().map(|s| s.print.clone()).collect();
            clear(c, task, &file, prints)?;
        }
        MOVE_KEY => move_key(c, task, &file)?,
        INCLUDE => put_in(c, task, paths, true, false)?,
        MOVE => take_out(c, task, paths, true)?,
        LEAVE_OUT => keep_out(c, task, paths, true)?,
        // In their own words: whoever goes on reads them.
        _ if held => {
            settle_question(c, task, &paths, None);
            if let Some(message) = &message {
                work::go_on_with(c, task, message, "The person has answered.");
            }
        }
        _ => {
            keep_out(c, task, paths, true)?;
            if let (Some(message), Some(lead)) = (&message, talk::lead_name(c.state)) {
                talk::send(c, message, "Lead", Some(&lead), DeliveryState::Queued, None);
            }
        }
    }
    c.message = message;
    c.task = Some(task);
    Ok(true)
}

fn place_of(file: &LeftFile) -> String {
    let name = name(&file.file.path);
    match value_in(file) {
        Some(s) => format!("`{name}`, line {}", s.line + 1),
        None => format!("`{name}`"),
    }
}

/// The Builder reads the value from a file Git ignores, and hands over again.
fn move_key(c: &mut Change<'_>, task: u32, file: &LeftFile) -> IdeResult<()> {
    let text = format!(
        "@Builder There is a {what} in {place}. Move it to `.env.local`, see that Git ignores that file, read it from there \
         and hand over again. Never write the value in a message or a commit.",
        what = kind_of(file),
        place = place_of(file)
    );
    settle_question(c, task, std::slice::from_ref(&file.file.path), Some(MOVE_KEY));
    go_on(c, task, file, &text, format!("Moving the {} out of the code", kind_of(file)))
}

fn go_on(c: &mut Change<'_>, task: u32, file: &LeftFile, text: &str, line: String) -> IdeResult<()> {
    let record = work::get_mut(c.state, task)?;
    record.card.line = line;
    if let Some(sheet) = &mut record.sheet {
        sheet.adding = vec![file.file.path.clone()];
        sheet.undo = None;
    }
    let message = talk::say(c, Some(task), MessageKind::Notice, "Factory", text);
    work::go_on_with(c, task, &message, "The person has answered.");
    Ok(())
}

/// These values are no secrets, now and later. The file goes in once none is left.
fn clear(c: &mut Change<'_>, task: u32, file: &LeftFile, prints: Vec<String>) -> IdeResult<()> {
    let path = file.file.path.clone();
    let held = work::get(c.state, task)?;
    let held = held_back(held) && sheet(held).and_then(asked).is_some_and(|f| f.file.path == path);
    let record = work::get_mut(c.state, task)?;
    record.not_secret.extend(prints);
    let open: Vec<SecretFound> =
        file.secrets.iter().filter(|s| !secrets::allowed(s, &record.not_secret)).cloned().collect();
    if !open.is_empty() {
        // The others in it are still secrets.
        if let Some(f) = record.sheet.iter_mut().flat_map(|s| &mut s.left).find(|f| f.file.path == path) {
            f.secrets = open;
        }
        c.touch(task);
        return Ok(());
    }
    if held {
        settle_question(c, task, std::slice::from_ref(&path), Some(NOT_SECRET));
        decide_on(work::get_mut(c.state, task)?, std::slice::from_ref(&path), LeftDecision::Included);
        let text = format!("@Builder The person says that {} holds no secret. Hand over again.", place_of(file));
        return go_on(c, task, file, &text, format!("Adding {}", name(&path)));
    }
    put_in(c, task, vec![path], true, true)
}

/// Files that wait for the person and are in no commit, by their names: for the reminder before a
/// pull request.
pub fn waiting_out(state: &State, task: u32) -> Vec<String> {
    let sheet = state.tasks.get(&task).and_then(sheet);
    let waits = |f: &&LeftFile| f.reason == LeftReason::EitherWay && f.decision.is_none();
    sheet.into_iter().flat_map(|s| &s.left).filter(waits).map(|f| name(&f.file.path).to_owned()).collect()
}

/// "1 file still waits for you: appsettings.Development.json. It is not in the pull request."
pub fn reminder(state: &State, task: u32) -> Option<String> {
    let files = waiting_out(state, task);
    let at = state.tasks.get(&task).and_then(TaskRecord::repository);
    let place = if super::review::by_pull_request(state, at) { "the pull request" } else { "what is merged" };
    let (waits, they) = match files.len() {
        0 => return None,
        1 => ("1 file still waits".to_owned(), "It is"),
        n => (format!("{n} files still wait"), "They are"),
    };
    Some(format!("{waits} for you: {}. {they} not in {place}.", listed(&files)))
}

// ---------------------------------------------------------------------------------------------
// What the person does with a file

/// The task's sheet, while something can still be decided about it.
fn open_sheet(task: &TaskRecord) -> IdeResult<&CommitSheet> {
    let id = task.card.id;
    if task.card.state == TaskState::Done {
        return Err(IdeError::invalid(format!("#{id} is done. Its commits stay as they are.")));
    }
    if task.is_aside() {
        return Err(IdeError::invalid(format!("#{id} is set aside. Take it back first.")));
    }
    let sheet = sheet(task).ok_or_else(|| IdeError::invalid(format!("Nothing is sorted for #{id} yet.")))?;
    if let (Some(on), Some(own)) = (&task.workspace.on, &task.workspace.branch) {
        return Err(IdeError::invalid(format!(
            "The folder of {} is on `{on}`, its branch is `{own}`. Switch it back to `{own}` first.",
            called(task)
        )));
    }
    if sheet.state == CommitState::Sorting {
        return Err(IdeError::unavailable(format!("The Committer still sorts #{id}. Try again when it is done.")));
    }
    Ok(sheet)
}

fn not_pushed(task: u32, sheet: &CommitSheet) -> IdeResult<()> {
    if sheet.pushed {
        return Err(IdeError::invalid(format!(
            "The commits of #{task} are pushed and stay as they are. Files can still be included."
        )));
    }
    Ok(())
}

/// The files an action names, each once, when it can be about them now.
fn files(c: &Change<'_>, task: u32, paths: Vec<String>, answer: bool) -> IdeResult<Vec<String>> {
    let record = work::get(c.state, task)?;
    let sheet = open_sheet(record)?;
    let mut out: Vec<String> = Vec::new();
    for path in paths {
        if !out.contains(&path) {
            out.push(path);
        }
    }
    if out.is_empty() {
        return Err(IdeError::invalid("Name at least one file"));
    }
    let ids = under_way(c, task);
    for path in &out {
        let name = name(path);
        if record.moves_wanted.iter().any(|m| m.path == *path && ids.contains(&m.id)) {
            return Err(IdeError::unavailable(format!("{name} is being moved right now. Try again when it is done.")));
        }
        if in_commit(sheet, path) {
            continue;
        }
        let file = left(sheet, path)
            .ok_or_else(|| IdeError::not_found(format!("{name} is not in the last hand-over of #{task}")))?;
        match (file.decision, file.moved_to) {
            (Some(LeftDecision::Moved), Some(to)) => {
                return Err(IdeError::invalid(format!("{name} is in #{to} now.")));
            }
            (Some(LeftDecision::Discarded), _) => {
                return Err(IdeError::invalid(format!("{name} is discarded already.")));
            }
            _ => {}
        }
        if !answer && held_back(record) && asked(sheet).is_some_and(|f| f.file.path == *path) {
            return Err(IdeError::unavailable(format!("{name} waits for your answer first.")));
        }
    }
    Ok(out)
}

fn holds_secret(task: &TaskRecord, file: &LeftFile) -> bool {
    let known = |s: &SecretFound| secrets::allowed(s, &task.not_secret);
    let named = file.secrets.is_empty() && file.reason == LeftReason::Secret;
    named || !file.secrets.iter().all(known)
}

/// The person's own edit, whatever else keeps it out.
fn is_own(file: &LeftFile) -> bool {
    file.reason == LeftReason::Yours || file.by.as_deref() == Some("You")
}

/// No copy of it can be kept, and not because of a secret or the person's edit.
fn is_too_large(file: &LeftFile) -> bool {
    !file.can_discard && !is_own(file) && file.reason != LeftReason::Secret && file.secrets.is_empty()
}

/// Only what is about a file's place in the commits holds for later hand-overs too.
fn decide_on(task: &mut TaskRecord, paths: &[String], decision: LeftDecision) {
    for path in paths {
        let stays = matches!(decision, LeftDecision::Included | LeftDecision::LeftOut);
        remember(task, path, stays.then_some(decision));
    }
    for file in task.sheet.iter_mut().flat_map(|s| &mut s.left).filter(|f| paths.contains(&f.file.path)) {
        file.decision = Some(decision);
    }
}

/// Notes one action, which Undo can take back until the first push.
fn note_move(c: &mut Change<'_>, task: u32, id: &str, paths: &[String], decision: LeftDecision, before: &CommitSheet) {
    let at_ms = c.now_ms;
    if let Some(record) = c.state.tasks.get_mut(&task) {
        // The whole sheet is large: once is enough for a move.
        record.moves_wanted.extend(paths.iter().enumerate().map(|(at, path)| SheetMove {
            id: id.into(),
            path: path.clone(),
            decision,
            at_ms,
            before: (at == 0).then(|| before.clone()),
        }));
        if let Some(sheet) = &mut record.sheet {
            sheet.undo = (!sheet.pushed && !id.starts_with(UNDO)).then(|| id.into());
            sheet.note = None;
        }
    }
    prune(c, task);
    c.task = Some(task);
    c.made = Some(id.into());
    c.touch(task);
}

/// Keeps the moves that are under way and the one that can be taken back.
fn prune(c: &mut Change<'_>, task: u32) {
    let ids = under_way(c, task);
    let Some(record) = c.state.tasks.get_mut(&task) else { return };
    let undo = record.sheet.as_ref().and_then(|s| s.undo.clone());
    record.moves_wanted.retain(|m| ids.contains(&m.id) || Some(&m.id) == undo.as_ref());
}

fn recommit(c: &mut Change<'_>, task: u32, id: &str) {
    c.effect(Some(task), EffectKind::Recommit { move_id: id.into() });
}

/// The candidate changes: the card goes back to Building until the Committer is done.
fn rebuild(c: &mut Change<'_>, task: u32, line: String) -> IdeResult<()> {
    if rebuilding(work::get(c.state, task)?) {
        work::get_mut(c.state, task)?.card.line = line;
        c.touch(task);
        return Ok(());
    }
    work::take_apart(c, task, line)
}

fn adding(paths: &[String]) -> String {
    match paths {
        [one] => format!("Adding {}", name(one)),
        _ => format!("Adding {}", digits(paths.len(), "file", "files")),
    }
}

fn say_done(c: &mut Change<'_>, task: u32, answer: bool, text: &str) {
    // An answer is in the conversation already.
    if !answer {
        c.message = Some(talk::say(c, Some(task), MessageKind::Change, "You", text));
    }
}

/// Takes files in that were left out. After the first push they go in as one more commit.
pub fn include(c: &mut Change<'_>, task: u32, paths: Vec<String>) -> IdeResult<()> {
    put_in(c, task, paths, false, false)
}

/// `cleared`: the person said that what it holds is no secret.
fn put_in(c: &mut Change<'_>, task: u32, paths: Vec<String>, answer: bool, cleared: bool) -> IdeResult<()> {
    let paths = files(c, task, paths, answer)?;
    let record = work::get(c.state, task)?;
    let before = open_sheet(record)?.clone();
    for path in &paths {
        let Some(file) = left(&before, path) else {
            return Err(IdeError::invalid(format!("{} is in a commit already.", name(path))));
        };
        if !cleared && holds_secret(record, file) {
            return Err(IdeError::invalid(format!(
                "{} holds a secret. It goes in only when you say that it is none.",
                name(path)
            )));
        }
    }
    let later = builder_has(record);
    settle_question(c, task, &paths, Some(INCLUDE));
    decide_on(work::get_mut(c.state, task)?, &paths, LeftDecision::Included);
    let id = talk::new_id();
    if !later {
        let record = work::get_mut(c.state, task)?;
        let mut line = String::new();
        if let Some(sheet) = &mut record.sheet {
            sheet.adding.extend(paths.iter().cloned());
            line = adding(&sheet.adding);
        }
        rebuild(c, task, line)?;
        recommit(c, task, &id);
    }
    note_move(c, task, &id, &paths, LeftDecision::Included, &before);
    say_done(c, task, answer, &format!("Included {}", names(&paths)));
    c.next = Some(if later {
        "It goes in with the next hand-over.".into()
    } else {
        "The Committer adds a commit, then a Tester starts again.".into()
    });
    ask(c, task);
    Ok(())
}

/// Leaves files out. They stay in the task's folder.
pub fn leave_out(c: &mut Change<'_>, task: u32, paths: Vec<String>) -> IdeResult<()> {
    keep_out(c, task, paths, false)
}

fn keep_out(c: &mut Change<'_>, task: u32, paths: Vec<String>, answer: bool) -> IdeResult<()> {
    let paths = files(c, task, paths, answer)?;
    let record = work::get(c.state, task)?;
    let before = open_sheet(record)?.clone();
    if !answer {
        not_pushed(task, &before)?;
    }
    let committed = paths.iter().any(|p| in_commit(&before, p));
    if committed && before.commits.iter().flat_map(|k| &k.files).all(|f| paths.contains(&f.path)) {
        return Err(IdeError::invalid(format!("Nothing of #{task} would be left. Set it aside instead.")));
    }
    let later = builder_has(record);
    settle_question(c, task, &paths, Some(LEAVE_OUT));
    decide_on(work::get_mut(c.state, task)?, &paths, LeftDecision::LeftOut);
    let id = talk::new_id();
    if committed && !later {
        rebuild(c, task, format!("Leaving out {}", names(&paths)))?;
        recommit(c, task, &id);
    }
    note_move(c, task, &id, &paths, LeftDecision::LeftOut, &before);
    say_done(c, task, answer, &format!("Left out {}", names(&paths)));
    ask(c, task);
    Ok(())
}

/// Puts files that were left out back to how the project has them. A copy is kept for Undo.
pub fn discard(c: &mut Change<'_>, task: u32, paths: Vec<String>) -> IdeResult<()> {
    let paths = files(c, task, paths, false)?;
    let record = work::get(c.state, task)?;
    let before = open_sheet(record)?.clone();
    not_pushed(task, &before)?;
    for path in &paths {
        let name = name(path);
        match left(&before, path) {
            None => return Err(IdeError::invalid(format!("{name} is in a commit. Leave it out first."))),
            Some(f) if is_own(f) => {
                return Err(IdeError::invalid(format!(
                    "You changed {name} yourself. The factory never discards that."
                )));
            }
            Some(f) if holds_secret(record, f) => {
                return Err(IdeError::invalid(format!(
                    "{name} holds a secret, so no copy of it is kept. The factory discards nothing without a copy."
                )));
            }
            Some(f) if is_too_large(f) => {
                return Err(IdeError::invalid(format!(
                    "{name} is too large to keep a copy of. The factory discards nothing without a copy."
                )));
            }
            Some(f) if !f.can_discard => {
                return Err(IdeError::invalid(format!("{name} can't be discarded here.")));
            }
            Some(_) => {}
        }
    }
    settle_question(c, task, &paths, None);
    decide_on(work::get_mut(c.state, task)?, &paths, LeftDecision::Discarded);
    let id = talk::new_id();
    recommit(c, task, &id);
    note_move(c, task, &id, &paths, LeftDecision::Discarded, &before);
    say_done(c, task, false, &format!("Discarded {}", names(&paths)));
    ask(c, task);
    Ok(())
}

/// Gives files that were left out a task of their own, which starts with their change.
pub fn move_to_task(c: &mut Change<'_>, task: u32, paths: Vec<String>) -> IdeResult<()> {
    take_out(c, task, paths, false)
}

/// The reason in words: "Reformat OrderMapper.cs".
fn title_of(files: &[&LeftFile]) -> String {
    let paths: Vec<String> = files.iter().map(|f| f.file.path.clone()).collect();
    let names = names(&paths);
    let format = |f: &&LeftFile| f.reason == LeftReason::OnlySpaces || f.why.to_lowercase().contains("reformat");
    if files.iter().all(format) {
        return format!("Reformat {names}");
    }
    match files {
        [one] => match one.file.state {
            CommitFileState::Added => format!("Add {names}"),
            CommitFileState::Deleted => format!("Delete {names}"),
            CommitFileState::Renamed => format!("Rename {names}"),
            CommitFileState::Modified => format!("Change {names}"),
        },
        _ => format!("Change {names}"),
    }
}

fn take_out(c: &mut Change<'_>, task: u32, paths: Vec<String>, answer: bool) -> IdeResult<()> {
    let paths = files(c, task, paths, answer)?;
    let record = work::get(c.state, task)?;
    let before = open_sheet(record)?.clone();
    if !answer {
        not_pushed(task, &before)?;
    }
    let mut moved = Vec::new();
    for path in &paths {
        let Some(file) = left(&before, path) else {
            return Err(IdeError::invalid(format!("{} is in a commit. Leave it out first.", name(path))));
        };
        if holds_secret(record, file) {
            return Err(IdeError::invalid(format!("{} holds a secret and is in no task.", name(path))));
        }
        if is_too_large(file) {
            return Err(IdeError::invalid(format!("{} is too large to be moved to another task.", name(path))));
        }
        moved.push(file);
    }
    let from = called(record);
    let at = record.card.repository.clone();
    let mut title = title_of(&moved);
    let taken = |title: &str| {
        c.state.tasks.values().any(|t| t.card.state != TaskState::Done && t.card.title.eq_ignore_ascii_case(title))
    };
    if taken(&title) {
        title = format!("{title}, from {from}");
    }
    work::add(
        c,
        NewTask {
            title,
            goal: format!("A change that was in the way of {from} gets its own place."),
            size: TaskSize::Small,
            priority: TaskPriority::Normal,
            checks: vec!["The change is in, and nothing else changes".into()],
            includes: Vec::new(),
            excludes: Vec::new(),
            may_touch: Vec::new(),
            after: Vec::new(),
            parent: None,
            from_message: None,
            findings: false,
            person_judges: Vec::new(),
            fixes: Vec::new(),
            repository: at,
            way: None,
        },
    )?;
    let new = c.task.ok_or_else(|| IdeError::not_found("The new task is gone"))?;
    let record = work::get_mut(c.state, new)?;
    // What stands for other changes says nothing about this one.
    record.checks.truncate(1);
    record.card.line = format!("Taken out of {from}");
    let by = c.author();
    work::connect(c, new, LinkKind::DiscoveredDuring, task, None, None, &by)?;

    settle_question(c, task, &paths, Some(MOVE));
    let record = work::get_mut(c.state, task)?;
    decide_on(record, &paths, LeftDecision::Moved);
    for file in record.sheet.iter_mut().flat_map(|s| &mut s.left).filter(|f| paths.contains(&f.file.path)) {
        file.moved_to = Some(new);
    }
    let id = talk::new_id();
    recommit(c, task, &id);
    note_move(c, task, &id, &paths, LeftDecision::Moved, &before);
    say_done(c, task, answer, &format!("Moved {} to #{new}", names(&paths)));
    c.made = Some(new.to_string());
    c.next = Some(format!("#{new} starts with this change when its turn comes."));
    ask(c, task);
    Ok(())
}

fn split(message: &str) -> (String, Option<String>) {
    let (subject, body) = message.trim().split_once('\n').unwrap_or((message.trim(), ""));
    (subject.trim().into(), Some(body.trim()).filter(|b| !b.is_empty()).map(Into::into))
}

/// Nothing goes on with the commits while they are written anew, and it can still be stopped.
fn hold_still(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    if builder_has(work::get(c.state, task)?) {
        return Err(IdeError::unavailable(format!(
            "#{task} is being built right now. Its next hand-over gets new commits."
        )));
    }
    work::stop_merge(c, task)?;
    work::not_going_out(c, task)
}

/// Other words for one commit, before it is pushed. Its files stay as they are, so the checks stand.
pub fn message(c: &mut Change<'_>, task: u32, commit: String, message: String) -> IdeResult<()> {
    let record = work::get(c.state, task)?;
    let before = open_sheet(record)?.clone();
    not_pushed(task, &before)?;
    let old = before
        .commits
        .iter()
        .find(|k| k.commit == commit)
        .ok_or_else(|| work::stale("These commits have changed since you read them. Look again."))?;
    if old.pushed {
        return Err(IdeError::invalid("This commit is pushed and stays as it is."));
    }
    let (subject, body) = split(&message);
    if subject.is_empty() {
        return Err(IdeError::invalid("A commit needs a message"));
    }
    if !secrets::scan("message", &message).is_empty() {
        return Err(IdeError::invalid("This message holds a secret. Write it without."));
    }
    c.task = Some(task);
    if (&old.subject, &old.body) == (&subject, &body) {
        return Ok(());
    }
    if !under_way(c, task).is_empty() {
        // Each of them gives the commits new names.
        return Err(IdeError::unavailable(format!("The Committer has #{task} right now. Try again when it is done.")));
    }
    hold_still(c, task)?;
    reword(c, task, &commit, subject, body);
    let id = talk::new_id();
    recommit(c, task, &id);
    note_move(c, task, &id, std::slice::from_ref(&commit), LeftDecision::Included, &before);
    say_done(c, task, false, "Changed the message of a commit");
    Ok(())
}

fn reword(c: &mut Change<'_>, task: u32, commit: &str, subject: String, body: Option<String>) {
    let sheet = c.state.tasks.get_mut(&task).and_then(|t| t.sheet.as_mut());
    if let Some(k) = sheet.into_iter().flat_map(|s| &mut s.commits).find(|k| k.commit == commit) {
        (k.subject, k.body) = (subject, body);
    }
}

/// The person says that these values are no secrets: they are not asked about again, and the file
/// goes in once none is left in it.
pub fn not_secret(c: &mut Change<'_>, task: u32, path: String, prints: Vec<String>) -> IdeResult<()> {
    let paths = files(c, task, vec![path], true)?;
    let sheet = open_sheet(work::get(c.state, task)?)?;
    let file = paths.first().and_then(|p| left(sheet, p)).cloned();
    let Some(file) = file.filter(|f| f.reason == LeftReason::Secret || !f.secrets.is_empty()) else {
        return Err(IdeError::invalid("Nothing in this file is held for a secret."));
    };
    if prints.iter().any(|p| !file.secrets.iter().any(|s| s.print == *p)) {
        return Err(work::stale("This file has changed since you read it. Look again."));
    }
    if prints.is_empty() && !file.secrets.is_empty() {
        return Err(IdeError::invalid("Name the values that are no secrets"));
    }
    clear(c, task, &file, prints)?;
    c.task = Some(task);
    say_done(c, task, false, &format!("Said that {} holds no secret", name(&file.file.path)));
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Undo

/// Takes the last move back. What the Committer has not begun is dropped; what it did is done the
/// other way round, with a new candidate when the files change.
pub fn undo(c: &mut Change<'_>, task: u32, undo: String) -> IdeResult<()> {
    let record = work::get(c.state, task)?;
    let sheet = open_sheet(record)?.clone();
    not_pushed(task, &sheet)?;
    let moves: Vec<SheetMove> = record.moves_wanted.iter().filter(|m| m.id == undo).cloned().collect();
    let first = moves.first().filter(|_| sheet.undo.as_ref() == Some(&undo));
    let Some((before, decision)) = first.and_then(|m| Some((m.before.clone()?, m.decision))) else {
        return Err(IdeError::invalid("This can't be undone any more."));
    };
    let paths: Vec<String> = moves.into_iter().map(|m| m.path).collect();
    let this = |k: &EffectKind| matches!(k, EffectKind::Recommit { move_id } if *move_id == undo);
    let waited = c.pending(Some(task), this);
    c.drop_pending(Some(task), this);
    if c.pending(Some(task), this) {
        return Err(IdeError::unavailable("The Committer is at it right now. Try again when it is done."));
    }
    c.task = Some(task);
    if decision == LeftDecision::Moved {
        put_away(c, task, &sheet, &paths, true)?;
    }

    let worded = before.commits.iter().position(|k| paths.contains(&k.commit));
    let later = builder_has(work::get(c.state, task)?);
    let in_git = match decision {
        _ if waited => false,
        LeftDecision::Discarded | LeftDecision::Moved => true,
        _ if worded.is_some() => true,
        _ => !later && paths.iter().any(|p| in_commit(&sheet, p) != in_commit(&before, p)),
    };
    let id = format!("{UNDO}{undo}");
    if let (true, Some(at)) = (in_git, worded) {
        let (Some(old), Some(now)) = (before.commits.get(at), sheet.commits.get(at)) else {
            return Err(IdeError::invalid("This can't be undone any more."));
        };
        if !under_way(c, task).is_empty() {
            return Err(IdeError::unavailable("The Committer is at it right now. Try again when it is done."));
        }
        hold_still(c, task)?;
        reword(c, task, &now.commit, old.subject.clone(), old.body.clone());
        recommit(c, task, &id);
        note_move(c, task, &id, std::slice::from_ref(&now.commit), LeftDecision::Included, &sheet);
    } else if in_git {
        let back = match decision {
            LeftDecision::LeftOut => LeftDecision::Included,
            _ => LeftDecision::LeftOut,
        };
        match decision {
            LeftDecision::Included => rebuild(c, task, format!("Leaving out {}", names(&paths)))?,
            LeftDecision::LeftOut => rebuild(c, task, adding(&paths))?,
            LeftDecision::Discarded | LeftDecision::Moved => {}
        }
        decided_before(c, task, &paths, &before);
        recommit(c, task, &id);
        note_move(c, task, &id, &paths, back, &before);
    } else {
        put_back(c, task, &paths, &before);
        if let Some(sheet) = c.state.tasks.get_mut(&task).and_then(|t| t.sheet.as_mut()) {
            sheet.undo = None;
        }
        prune(c, task);
        c.made = Some(undo);
        settle_line(c, task);
    }
    let files = names(&paths);
    let what = match decision {
        _ if worded.is_some() => "Changed the message of a commit".to_owned(),
        LeftDecision::Included => format!("Included {files}"),
        LeftDecision::LeftOut => format!("Left out {files}"),
        LeftDecision::Discarded => format!("Discarded {files}"),
        LeftDecision::Moved => format!("Moved {files} to a task of its own"),
    };
    say_done(c, task, false, &format!("Undone: {what}"));
    c.touch(task);
    Ok(())
}

/// Nothing is under way any more, or less than before: the card says what is.
fn settle_line(c: &mut Change<'_>, task: u32) {
    let open = !under_way(c, task).is_empty();
    let Some(record) = c.state.tasks.get_mut(&task) else { return };
    if open {
        let paths = record.sheet.as_ref().map(|s| s.adding.clone()).unwrap_or_default();
        if !paths.is_empty() {
            record.card.line = adding(&paths);
        }
        return;
    }
    if rebuilding(record) {
        work::put_together(c, task);
    } else {
        work::conclude_now(c, task);
    }
}

/// What the person had decided about these files then is what holds again.
fn decided_before(c: &mut Change<'_>, task: u32, paths: &[String], before: &CommitSheet) {
    let Some(record) = c.state.tasks.get_mut(&task) else { return };
    for path in paths {
        let file = left(before, path);
        match file.and_then(|f| f.decision) {
            Some(d @ (LeftDecision::Included | LeftDecision::LeftOut)) => {
                remember(record, path, Some(d));
            }
            _ => remember(record, path, None),
        }
        for found in file.into_iter().filter(|f| f.decision.is_none()).flat_map(|f| &f.secrets) {
            record.not_secret.remove(&found.print);
        }
    }
}

/// Puts these files on the sheet as they were before a move, and asks again what was asked then.
fn put_back(c: &mut Change<'_>, task: u32, paths: &[String], before: &CommitSheet) {
    decided_before(c, task, paths, before);
    if let Some(sheet) = c.state.tasks.get_mut(&task).and_then(|t| t.sheet.as_mut()) {
        sheet.adding.retain(|p| !paths.contains(p));
        for (at, file) in before.left.iter().enumerate().filter(|(_, f)| paths.contains(&f.file.path)) {
            match sheet.left.iter_mut().find(|f| f.file.path == file.file.path) {
                Some(f) => f.clone_from(file),
                None => sheet.left.insert(at.min(sheet.left.len()), file.clone()),
            }
        }
        for old in before.commits.iter().filter(|k| paths.contains(&k.commit)) {
            if let Some(k) = sheet.commits.iter_mut().find(|k| k.commit == old.commit) {
                (k.subject, k.body) = (old.subject.clone(), old.body.clone());
            }
        }
    }
    ask_as_before(c, task, paths, before);
}

fn ask_as_before(c: &mut Change<'_>, task: u32, paths: &[String], before: &CommitSheet) {
    let was = before.decision.clone().filter(|_| asked(before).is_some_and(|f| paths.contains(&f.file.path)));
    if let Some(id) = was {
        // The one that came after it waits until this one is answered again.
        let now = c.state.tasks.get(&task).and_then(sheet).and_then(|s| s.decision.clone());
        if now.is_some_and(|now| now != id) {
            withdraw(c, task);
        }
        if decide::ask_again(c, &id) {
            set_question(c, task, Some(id));
        }
    }
    ask(c, task);
}

/// The tasks these files were given are not needed: their change is back where it came from.
fn put_away(c: &mut Change<'_>, task: u32, sheet: &CommitSheet, paths: &[String], only_new: bool) -> IdeResult<()> {
    let to: BTreeSet<u32> =
        sheet.left.iter().filter(|f| paths.contains(&f.file.path)).filter_map(|f| f.moved_to).collect();
    let from = called(work::get(c.state, task)?);
    for id in to {
        let Some(other) = c.state.tasks.get(&id) else { continue };
        if only_new && other.card.state != TaskState::Planned {
            return Err(IdeError::invalid(format!("#{id} has started with this change. It can't be undone any more.")));
        }
        if other.card.state != TaskState::Done {
            work::set_aside(c, id, &format!("Its change is back in {from}."))?;
        }
    }
    c.task = Some(task);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// What the host made of it

/// The host carried a move out: the one it has begun, else the last one.
fn carried_out(c: &Change<'_>, task: u32) -> Option<String> {
    let of = |started: bool| {
        c.open.iter().filter(move |e| e.task == Some(task) && (!started || e.started_ms.is_some())).find_map(|e| {
            match &e.kind {
                EffectKind::Recommit { move_id } => Some(move_id.clone()),
                _ => None,
            }
        })
    };
    of(true).or_else(|| of(false)).or_else(|| c.state.tasks.get(&task)?.moves_wanted.last().map(|m| m.id.clone()))
}

/// The commits are as the person wanted them. Other files are a new candidate, which is tested
/// again; the same files keep what was shown about them.
pub fn committed(c: &mut Change<'_>, task: u32, done: Recommitted) -> IdeResult<()> {
    let Recommitted { sheet: mut new, facts, same_tree } = done;
    let record = work::get(c.state, task)?;
    c.task = Some(task);
    let Some(was) = record.sheet.clone() else { return Ok(()) };
    let id = carried_out(c, task);
    c.recommitted.clone_from(&id);
    let moves: Vec<SheetMove> = record.moves_wanted.iter().filter(|m| Some(&m.id) == id.as_ref()).cloned().collect();
    let paths: Vec<String> = moves.iter().map(|m| m.path.clone()).collect();
    let back = id.as_ref().is_some_and(|id| id.starts_with(UNDO));
    let ids = under_way(c, task);
    let adds = |p: &String| {
        let of = |m: &SheetMove| m.path == *p && m.decision == LeftDecision::Included && ids.contains(&m.id);
        record.moves_wanted.iter().any(of)
    };

    // The host read the sheet when it began; what was decided meanwhile is only here.
    new.left.retain(|f| !has(&new.commits, &f.file.path));
    for file in &mut new.left {
        if let Some(old) = left(&was, &file.file.path) {
            (file.decision, file.moved_to) = (old.decision, old.moved_to);
        }
        if file.decision.is_none() && paths.contains(&file.file.path) {
            file.decision = moves.iter().find(|m| m.path == file.file.path).map(|m| m.decision);
        }
    }
    new.adding = was.adding.iter().filter(|p| adds(p)).cloned().collect();
    new.sorting.clear();
    new.state = was.state;
    new.candidate.clone_from(&was.candidate);
    new.decision.clone_from(&was.decision);
    new.undo = if back { None } else { was.undo.clone() };
    new.pushed |= was.pushed;
    new.at_ms = c.now_ms;
    let last = new.commits.last().map(|k| k.commit.clone());

    let worded = was.commits.iter().any(|k| paths.contains(&k.commit));
    let commit = facts.as_ref().map(|f| f.commit.clone()).or(last.filter(|_| worded));

    for m in moves.iter().filter(|m| m.decision == LeftDecision::Moved) {
        let to = left(&was, &m.path).and_then(|f| f.moved_to);
        if let Some(t) = to.and_then(|to| c.state.tasks.get_mut(&to)) {
            t.left_patch = Some(patch_file(&m.id));
            c.tasks.insert(t.card.id);
        }
    }
    keep_contents(c, task);
    let record = work::get_mut(c.state, task)?;
    record.sheet = Some(new);
    let rebuilt = rebuilding(record);
    if same_tree
        && !was.pushed
        && !builder_has(record)
        && let (Some(commit), Some(k)) = (commit, record.candidates.last_mut())
    {
        // The same candidate under a new commit.
        k.commit = commit;
    }
    if back && let Some(before) = moves.first().and_then(|m| m.before.clone()) {
        if let Some(sheet) = c.state.tasks.get_mut(&task).and_then(|t| t.sheet.as_mut()) {
            let old = |p: &str| left(&before, p).filter(|_| paths.iter().any(|q| q == p));
            for file in &mut sheet.left {
                if let Some(old) = old(&file.file.path) {
                    file.clone_from(old);
                }
            }
        }
        ask_as_before(c, task, &paths, &before);
    }
    match facts.filter(|_| rebuilt && !same_tree) {
        Some(facts) => work::recommitted(c, task, &facts, !ids.is_empty())?,
        None => settle_line(c, task),
    }
    prune(c, task);
    c.touch(task);
    Ok(())
}

/// A move could not be carried out: nothing has changed in Git, and the sheet says so. Told twice, it
/// changes nothing more.
pub fn refused(c: &mut Change<'_>, task: u32, move_id: &str, why: &str) -> IdeResult<()> {
    let record = work::get(c.state, task)?;
    c.task = Some(task);
    let moves: Vec<SheetMove> = record.moves_wanted.iter().filter(|m| m.id == move_id).cloned().collect();
    let (Some(before), Some(sheet)) = (moves.first().and_then(|m| m.before.clone()), record.sheet.clone()) else {
        return Ok(());
    };
    c.recommitted = Some(move_id.into());
    let back = move_id.starts_with(UNDO);
    let paths: Vec<String> = moves.iter().map(|m| m.path.clone()).collect();
    let decision = moves[0].decision;
    let worded = sheet.commits.iter().any(|k| paths.contains(&k.commit));
    let what = if worded {
        "The message could not be changed".to_owned()
    } else {
        let how = match decision {
            _ if back => "put back",
            LeftDecision::Included => "included",
            LeftDecision::LeftOut => "left out",
            LeftDecision::Discarded => "discarded",
            LeftDecision::Moved => "moved to a task of its own",
        };
        format!("{} could not be {how}", names(&paths))
    };
    if decision == LeftDecision::Moved {
        put_away(c, task, &sheet, &paths, false)?;
    }
    if !back || worded {
        put_back(c, task, &paths, &before);
    } else if let Some(record) = c.state.tasks.get_mut(&task) {
        for path in &paths {
            if in_commit(&sheet, path) {
                remember(record, path, Some(LeftDecision::Included));
            } else if left(&sheet, path).is_some_and(|f| f.decision == Some(LeftDecision::LeftOut)) {
                remember(record, path, Some(LeftDecision::LeftOut));
            }
        }
    }
    let note = format!("{what}. {}", sentence(&secrets::mask(why)));
    if let Some(sheet) = c.state.tasks.get_mut(&task).and_then(|t| t.sheet.as_mut()) {
        sheet.undo = None;
        sheet.note = Some(note.trim().into());
    }
    talk::say(c, Some(task), MessageKind::Notice, NAME, &note);
    prune(c, task);
    settle_line(c, task);
    c.touch(task);
    Ok(())
}
