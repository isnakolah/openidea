//! A task whose Builder finds halfway that the work belongs in another repository.
//!
//! The Builder says so once ([`said`]) and stops; the person answers ([`answered`]). What was written so
//! far is never thrown away: it stays in its folder and on its branch, noted in [`TaskRecord::left`], and
//! whoever works in that repository for the task goes on with it ([`settle`]).
//!
//! While the question waits, the entry of the repository the task is in says what is written there so far.

use super::{brief, commits, decide, outside, repositories, talk, work};
use crate::brief::{Brief, BriefEvidence, BriefRow, BriefState, BriefStep, LandingWay, Verdict};
use crate::change::Change;
use crate::limits;
use crate::model::*;
use crate::repositories::elsewhere;
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};

pub const MOVE: &str = "move";
pub const BOTH: &str = "both";
pub const STAY: &str = "stay";

/// Lines of evidence the question shows.
const EVIDENCE: usize = 6;

/// `home` for home, as [`Left`] and the actions write it.
fn id_of(repository: Option<&str>) -> &str {
    elsewhere(repository).unwrap_or(HOME)
}

fn is_in(task: &TaskRecord, repository: &str) -> bool {
    id_of(task.repository()) == id_of(Some(repository))
}

fn question_id(task: u32, repository: &str) -> String {
    format!("wrong-{task}-{}", id_of(Some(repository)))
}

fn waiting(state: &State, task: u32) -> Option<&Decision> {
    state.waiting().find(|d| d.kind == DecisionKind::WrongRepository && d.task == Some(task))
}

/// The repository the action names, when the factory has it.
fn known(state: &State, repository: &str) -> IdeResult<String> {
    let id = id_of(Some(repository));
    if state.knows(elsewhere(Some(id))) {
        return Ok(id.to_owned());
    }
    Err(IdeError::not_found(format!("The factory knows no repository {id}")))
}

/// Whether the work on the task can go on in another repository.
fn may_leave(state: &State, t: &TaskRecord) -> IdeResult<()> {
    let called = outside::called(t);
    let no = |why: String| Err(IdeError::invalid(why));
    if t.is_review() {
        return no(format!("{called} is a review of somebody else's pull request."));
    }
    if t.is_mirror() {
        return no(format!("{called} is not the team's."));
    }
    if t.card.state == TaskState::Done {
        return no(format!("{called} is done."));
    }
    if t.is_aside() {
        return no(format!("{called} is set aside. Take it back first."));
    }
    if t.trial {
        return no(format!("{called} tries the whole product, which is in one repository."));
    }
    if !t.parts.is_empty() {
        return no(format!("{called} is worked on in its parts."));
    }
    if t.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Open) {
        return no(format!("The pull request of {called} is open."));
    }
    if matches!(t.card.state, TaskState::Testing | TaskState::Review) {
        return no(format!("{called} is handed over already."));
    }
    if commits::held_back(t) || commits::change_comes(state, t) {
        return no(format!("{called} waits for its files to be sorted."));
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The question

/// [`FactoryAction::SayWrongRepository`]: the Builder stops, and the person is asked.
pub(super) fn said(
    c: &mut Change<'_>,
    task: u32,
    repository: &str,
    why: &str,
    evidence: Vec<BriefEvidence>,
) -> IdeResult<()> {
    c.task = Some(task);
    let to = known(c.state, repository)?;
    let t = work::get(c.state, task)?;
    let (called, name) = (outside::called(t), c.state.repository_name(elsewhere(Some(&to))));
    if t.holder() != Some(c.author().as_str()) {
        return Err(IdeError::invalid(format!("Only who builds {called} can say that.")));
    }
    if t.card.state != TaskState::Building {
        return Err(IdeError::invalid(format!("{called} is not being built.")));
    }
    if is_in(t, &to) {
        return Err(IdeError::invalid(format!("{called} is in {name} already.")));
    }
    if t.ruled_out.contains(&to) {
        return Err(IdeError::invalid(format!(
            "The person said that {called} does not belong in {name}. Build it here, or report that you are stuck."
        )));
    }
    may_leave(c.state, t)?;
    let why = why.trim();
    if why.is_empty() {
        return Err(IdeError::invalid("Say why it belongs there."));
    }

    let here = c.state.repository_name(t.repository());
    let both = t.card.part_of.is_none();
    let so_far = left_of(t);
    let mut d = decide::blank(DecisionKind::WrongRepository, Some(task), format!("This belongs in {name}. Move it?"));
    d.id = question_id(task, &to);
    d.why = Some(why.to_owned());
    d.impact = evidence.iter().take(EVIDENCE).filter_map(|e| line_of(c.state, e)).collect();
    let kept = format!("What was written in {here} is kept.");
    d.options = vec![decide::option(MOVE, &format!("Move It to {name}"), &kept, true)];
    if both {
        d.options.push(decide::option(BOTH, "It Needs Both", "Two sub-tasks, one in each repository.", false));
    }
    d.options.push(decide::option(STAY, &format!("Stay in {here}"), "The Builder goes on there.", false));
    d.blocks = vec![task];
    d.by = c.author();
    d.repository = Some(to);

    work::wait_for_person(c, task);
    let t = work::get_mut(c.state, task)?;
    forget_so_far(t);
    t.left.extend(so_far);
    decide::ask_anew(c, d);
    c.touch(task);
    c.next = Some("The person is asked. Stop here and end your turn: change nothing more.".into());
    Ok(())
}

/// One line of the question: the place, then what it shows.
fn line_of(state: &State, e: &BriefEvidence) -> Option<String> {
    let text = e.text.trim();
    let place = match (&e.at, &e.ticket) {
        (Some(at), _) => Some(format!("{}:{}", at.path, at.line + 1)),
        (None, ticket) => ticket.clone(),
    };
    let place = place.map(|p| format!("`{}`", p.replace('`', "'")));
    let text = match e.repository.as_deref().filter(|r| state.knows(elsewhere(Some(r)))) {
        Some(r) if !text.is_empty() => format!("{}: {text}", state.repository_name(elsewhere(Some(r)))),
        _ => text.to_owned(),
    };
    let line = [place.unwrap_or_default(), text].join(" ").trim().to_owned();
    (!line.is_empty()).then_some(line)
}

/// What the host counted in the folder of the task while the question waits. Until then, and when it could
/// not be counted, the numbers are zero: that means unknown, not nothing.
pub fn written(c: &mut Change<'_>, task: u32, files: u32, added: u32, removed: u32, base: Option<String>) {
    if waiting(c.state, task).is_none() {
        return;
    }
    let Some(t) = c.state.tasks.get_mut(&task) else { return };
    let here = id_of(t.repository()).to_owned();
    if let Some(left) = t.left.iter_mut().find(|l| l.repository == here) {
        (left.files, left.added, left.removed) = (files, added, removed);
        left.base = base.or(left.base.take());
        c.touch(task);
    }
}

/// The present workspace as something to leave behind; `None` when there is none.
fn left_of(t: &TaskRecord) -> Option<Left> {
    let w = &t.workspace;
    if w.path.is_none() && w.branch.is_none() {
        return None;
    }
    Some(Left {
        repository: id_of(t.repository()).to_owned(),
        workspace: w.path.clone(),
        branch: w.branch.clone(),
        files: 0,
        added: 0,
        removed: 0,
        base: t.start_commit.clone(),
    })
}

/// Drops the note of what is written where the task is. The work itself is in its workspace.
fn forget_so_far(t: &mut TaskRecord) {
    let here = id_of(t.repository()).to_owned();
    let path = t.workspace.path.clone();
    let branch = t.workspace.branch.clone();
    t.left.retain(|l| l.repository != here || l.workspace != path || l.branch != branch);
}

// ---------------------------------------------------------------------------------------------
// The answer

/// What the person chose, or wrote, in answer to the question that was just recorded as answered.
pub(super) fn answered(c: &mut Change<'_>, task: u32, answer: &str) -> IdeResult<()> {
    let of_it =
        |d: &&Decision| d.kind == DecisionKind::WrongRepository && d.task == Some(task) && d.answered_ms.is_some();
    let at = |d: &Decision| d.answered_ms.unwrap_or_default();
    let last = c.state.decisions.iter().filter(of_it).max_by(|a, b| at(a).total_cmp(&at(b)));
    let to = last.map(|d| id_of(d.repository.as_deref()).to_owned());
    let to = to.ok_or_else(|| IdeError::internal("no such question was asked"))?;
    match answer {
        MOVE => go(c, task, &to),
        BOTH => split(c, task, &to),
        STAY => remain(c, task, Some(&to)),
        // In the person's own words: the Builder goes on with them.
        _ => remain(c, task, None),
    }
}

/// Records what the person did as the answer to the question, when that waits and was about `repository`.
fn answer_it(c: &mut Change<'_>, task: u32, repository: Option<&str>, option: &str) -> Option<String> {
    let d = waiting(c.state, task)?;
    let (id, to) = (d.id.clone(), id_of(d.repository.as_deref()).to_owned());
    if repository.is_some_and(|r| id_of(Some(r)) != to) {
        decide::withdraw(c, task, |d| d.id == id);
        return None;
    }
    let now = c.now_ms;
    let d = c.state.decisions.iter_mut().find(|d| d.id == id)?;
    d.state = DecisionState::Answered;
    d.answer = Some(option.into());
    d.answered_ms = Some(now);
    d.revision += 1;
    let label = d.options.iter().find(|o| o.id == option).map(|o| o.label.clone()).unwrap_or_default();
    let message = talk::say(c, Some(task), MessageKind::Decision, "You", &format!("{label}."));
    if let Some(m) = c.state.message_mut(&message) {
        m.decision = Some(id);
    }
    c.message = Some(message);
    Some(to)
}

/// [`FactoryAction::MoveTask`]. Back to where it came from, it is also the undo of a move.
pub(super) fn move_task(c: &mut Change<'_>, task: u32, repository: &str) -> IdeResult<()> {
    c.task = Some(task);
    let to = known(c.state, repository)?;
    let t = work::get(c.state, task)?;
    if is_in(t, &to) && !c.state.book.unplaced.contains(&task) {
        return Ok(());
    }
    if untouched(t) && t.left.is_empty() {
        // Nobody has begun: that is choosing a repository.
        repositories::place(c, task, &to)?;
        return brief::chosen(c, task);
    }
    may_leave(c.state, t)?;
    if untouched(t) && t.left.iter().any(|l| l.repository == to) {
        return go_back(c, task, &to);
    }
    answer_it(c, task, Some(&to), MOVE);
    go(c, task, &to)
}

/// [`FactoryAction::NeedsBoth`].
pub(super) fn needs_both(c: &mut Change<'_>, task: u32, repository: &str) -> IdeResult<()> {
    c.task = Some(task);
    let to = known(c.state, repository)?;
    let t = work::get(c.state, task)?;
    if is_in(t, &to) {
        return Err(IdeError::invalid(format!("{} is in that repository already.", outside::called(t))));
    }
    may_leave(c.state, t)?;
    answer_it(c, task, Some(&to), BOTH);
    split(c, task, &to)
}

/// [`FactoryAction::StayHere`].
pub(super) fn stay(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    c.task = Some(task);
    let t = work::get(c.state, task)?;
    let called = outside::called(t);
    let to = answer_it(c, task, None, STAY)
        .ok_or_else(|| IdeError::invalid(format!("Nobody asks whether {called} belongs elsewhere.")))?;
    remain(c, task, Some(&to))
}

/// Nothing was made for it where it is now.
fn untouched(t: &TaskRecord) -> bool {
    t.started_ms.is_none() && t.lease.is_none() && t.workspace.path.is_none() && t.workspace.branch.is_none()
}

/// The hold ends and the Builder reads the answer. `not`: where the task does not belong, for good.
fn remain(c: &mut Change<'_>, task: u32, not: Option<&str>) -> IdeResult<()> {
    let t = work::get_mut(c.state, task)?;
    forget_so_far(t);
    if let Some(not) = not {
        t.ruled_out.insert(not.to_owned());
    }
    let here = t.repository().map(str::to_owned);
    if t.card.state != TaskState::NeedsYou {
        c.touch(task);
        return Ok(());
    }
    work::go_back_to_work(c, task);
    if let Some(message) = c.message.clone() {
        let name = c.state.repository_name(here.as_deref());
        work::go_on_with(c, task, &message, &format!("Goes on in {name}."));
    }
    Ok(())
}

/// Leaves the present workspace behind and makes the task one that has not begun. What is about files of
/// the old repository goes with it; the candidates stay in the record, and their letters are not used again.
pub(super) fn leave(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    if work::get(c.state, task)?.lease.is_some() {
        work::release(c, task);
    }
    work::close_requests(c, task, "The task was moved to another repository.");
    let now = c.now_ms;
    let t = work::get_mut(c.state, task)?;
    // With the host's count, when it was asked about.
    let counted = left_of(t).map(|new| {
        let same = |l: &&Left| l.repository == new.repository && l.workspace == new.workspace && l.branch == new.branch;
        t.left.iter().find(same).cloned().unwrap_or(new)
    });
    forget_so_far(t);
    t.left.extend(counted);
    t.workspace =
        Workspace { state: WorkspaceState::None, path: None, branch: None, note: None, running: None, on: None };
    t.workspace_ms = None;
    (t.start_commit, t.left_patch) = (None, None);
    (t.step, t.silent_ms, t.conflict, t.started_ms) = (None, None, None, None);
    t.steps.clear();
    (t.attempts, t.failed_restarts) = (0, 0);
    t.may_touch.clear();
    t.must_not_touch.clear();
    t.sheet = None;
    t.moves_wanted.clear();
    t.not_secret.clear();
    t.sheet_decided.clear();
    t.sheet_contents.clear();
    t.sheet_included.clear();
    for k in &mut t.checks {
        (k.state, k.note, k.expected) = (CheckState::NotRun, None, None);
        (k.candidate, k.cause, k.test) = (None, None, None);
        k.proof.clear();
    }
    t.card.hold = None;
    work::enter(t, TaskState::Planned, now);
    c.state.book.stuck.remove(&task);
    c.state.book.unplaced.remove(&task);
    // It was being worked on, so it goes on before anything new.
    let mut order = work::planned(c.state);
    order.retain(|id| *id != task);
    order.insert(0, task);
    work::reorder(c, &order);
    c.touch(task);
    Ok(())
}

fn go(c: &mut Change<'_>, task: u32, to: &str) -> IdeResult<()> {
    may_leave(c.state, work::get(c.state, task)?)?;
    limits::settle(c, task, false);
    leave(c, task)?;
    let t = work::get_mut(c.state, task)?;
    t.card.repository = elsewhere(Some(to)).map(str::to_owned);
    t.ruled_out.remove(to);
    let name = c.state.repository_name(elsewhere(Some(to)));
    // Chosen anew, it asks also where the work was stopped before.
    for waited in c.state.book.stopped_in.values_mut() {
        waited.remove(&task);
    }
    talk::say(c, Some(task), MessageKind::Change, "You", &format!("Moved to {name}."));
    brief::chosen(c, task)
}

/// Takes the last answer back while nobody has worked by it: the question waits again, with the work it is
/// about.
fn go_back(c: &mut Change<'_>, task: u32, to: &str) -> IdeResult<()> {
    let now = c.now_ms;
    let of_it = |d: &&Decision| d.kind == DecisionKind::WrongRepository && d.task == Some(task);
    let at = |d: &Decision| d.answered_ms.unwrap_or_default();
    let last = c.state.decisions.iter().filter(of_it).max_by(|a, b| at(a).total_cmp(&at(b)));
    let t = work::get(c.state, task)?;
    let is_split = t.brief.as_ref().is_some_and(|b| b.state == BriefState::Waits);
    // Only the answer the task stands by now.
    let question = last.filter(|d| match d.answer.as_deref() {
        Some(MOVE) => is_in(t, id_of(d.repository.as_deref())),
        Some(BOTH) => is_split,
        _ => false,
    });
    let question = question.map(|d| d.id.clone());
    let was_both = last.is_some_and(|d| d.answer.as_deref() == Some(BOTH));
    let t = work::get_mut(c.state, task)?;
    if is_split && was_both {
        // It was made for that answer alone.
        t.brief = None;
    }
    t.card.repository = elsewhere(Some(to)).map(str::to_owned);
    let at = t.left.iter().rposition(|l| l.repository == to);
    let left = at.map(|at| t.left[at].clone());
    if let Some(left) = left {
        t.workspace = workspace_of(&left);
        t.workspace_ms = Some(now);
        // Its rounds and candidates are of there, and so is its beginning.
        t.started_ms = t.rounds.first().map(|r| r.asked_ms).or(Some(now));
        t.checks_locked = true;
    }
    c.state.book.unplaced.remove(&task);
    let name = c.state.repository_name(elsewhere(Some(to)));
    talk::say(c, Some(task), MessageKind::Change, "You", &format!("Back in {name}."));
    brief::chosen(c, task)?;
    if question.is_some_and(|id| decide::ask_again(c, &id)) {
        work::wait_for_person(c, task);
    } else {
        let t = work::get_mut(c.state, task)?;
        forget_so_far(t);
        work::enter(t, TaskState::Building, now);
    }
    c.touch(task);
    Ok(())
}

fn workspace_of(left: &Left) -> Workspace {
    Workspace {
        state: WorkspaceState::Ready,
        path: left.workspace.clone(),
        branch: left.branch.clone(),
        note: None,
        running: None,
        on: None,
    }
}

// ---------------------------------------------------------------------------------------------
// Both

fn split(c: &mut Change<'_>, task: u32, to: &str) -> IdeResult<()> {
    let t = work::get(c.state, task)?;
    may_leave(c.state, t)?;
    if t.card.part_of.is_some() {
        return Err(IdeError::invalid(format!("{} is a sub-task already.", outside::called(t))));
    }
    let brief = brief_for_both(c.state, t, to, c.now_ms);
    let here = id_of(t.repository()).to_owned();
    limits::settle(c, task, false);
    leave(c, task)?;
    let t = work::get_mut(c.state, task)?;
    t.brief = Some(brief);
    // Its brief says where it is, and that waits.
    t.card.repository = None;
    t.ruled_out.retain(|r| r != to && *r != here);
    brief::ask(c, task);
    c.touch(task);
    Ok(())
}

/// Both repositories change, the one the work belongs in first. What an earlier brief says of others stays.
fn brief_for_both(state: &State, t: &TaskRecord, to: &str, now: f64) -> Brief {
    let here = id_of(t.repository()).to_owned();
    let asked = state.decisions.iter().find(|d| d.id == question_id(t.card.id, to));
    let why = asked.and_then(|d| d.why.clone()).unwrap_or_default();
    let row = |id: &str, text: String| BriefRow {
        repository: id.to_owned(),
        name: state.repository_name(elsewhere(Some(id))),
        verdict: Verdict::Changes,
        text,
        title: Some(t.card.title.clone()),
        goal: Some(t.goal.clone()).filter(|g| !g.is_empty()),
        evidence: Vec::new(),
        needed: false,
        without: false,
        by_you: true,
    };
    let mut rows = vec![row(to, why), row(&here, "The work began here, and what is written goes on.".into())];
    let mut revision = 1;
    if let Some(old) = &t.brief {
        revision = old.revision + 1;
        for row in &mut rows {
            if let Some(was) = old.rows.iter().find(|r| r.repository == row.repository) {
                row.evidence.clone_from(&was.evidence);
            }
        }
        rows.extend(old.rows.iter().filter(|r| r.repository != to && r.repository != here).cloned());
    }
    let step = |id: &str, after: Vec<String>, text: &str| BriefStep {
        repository: id.to_owned(),
        after,
        text: text.to_owned(),
    };
    Brief {
        state: BriefState::Waits,
        read: rows.len() as u32,
        rows,
        questions: Vec::new(),
        landing: LandingWay::InOrder,
        steps: vec![step(to, Vec::new(), "Where it belongs"), step(&here, vec![to.to_owned()], "What builds on it")],
        why: None,
        kept: t.brief.as_ref().map(|b| b.kept.clone()).unwrap_or_default(),
        took_ms: 0.0,
        at_ms: now,
        approved_ms: None,
        trouble: None,
        revision,
    }
}

// ---------------------------------------------------------------------------------------------
// Going on with what was left

/// It can still go on in a folder that is there.
fn may_take(t: &TaskRecord) -> bool {
    t.card.state != TaskState::Done && !t.is_aside() && untouched(t)
}

/// Whoever works for the task in a repository it left goes on in the folder that is there: its part of
/// that repository, or the task itself once it is there again. Runs before anything new starts.
pub(super) fn settle(c: &mut Change<'_>) {
    let mut goes_on: Vec<(u32, u32, usize)> = Vec::new();
    for t in c.state.tasks.values().filter(|t| !t.left.is_empty()) {
        let id = t.card.id;
        let decided = t.brief.as_ref().is_none_or(|b| !matches!(b.state, BriefState::Waits | BriefState::Reading));
        for (at, left) in t.left.iter().enumerate() {
            let part = |p: &&TaskRecord| p.card.part_of == Some(id) && is_in(p, &left.repository) && may_take(p);
            let by = c.state.tasks.values().find(part).or_else(|| {
                let itself = decided && t.parts.is_empty() && !c.state.book.unplaced.contains(&id);
                Some(t).filter(|t| itself && is_in(t, &left.repository) && may_take(t))
            });
            if let Some(by) = by
                && !goes_on.iter().any(|(_, taken, _)| *taken == by.card.id)
            {
                goes_on.push((id, by.card.id, at));
            }
        }
    }
    // From the end, so that the places of the others stay right.
    for (from, by, at) in goes_on.into_iter().rev() {
        let Some(left) = c.state.tasks.get_mut(&from).map(|t| t.left.remove(at)) else { continue };
        let now = c.now_ms;
        // What was begun there goes on from the branch it began on.
        let began = c.state.tasks.get(&from).and_then(|t| t.card.from_branch.clone());
        if let Some(t) = c.state.tasks.get_mut(&by) {
            if left.repository == HOME {
                t.card.from_branch = began;
            }
            t.workspace = workspace_of(&left);
            t.workspace_ms = Some(now);
        }
        let text = match so_far(&left) {
            Some(count) => format!("Its folder has what was written before: {count}. Go on from there."),
            None => "Its folder has what was written before. Go on from there.".into(),
        };
        talk::say(c, Some(by), MessageKind::Notice, "Factory", &text);
        c.touch(from);
        c.touch(by);
    }
}

/// `2 files, +18 −3`; `None` when nobody could count.
pub fn so_far(left: &Left) -> Option<String> {
    let files = match left.files {
        0 => return None,
        1 => "1 file".to_owned(),
        n => format!("{n} files"),
    };
    Some(format!("{files}, +{} −{}", left.added, left.removed))
}

#[cfg(test)]
mod tests {
    use super::super::tests::{lead, member, project};
    use super::*;
    use crate::brief::BriefEvidenceKind;
    use crate::network::CodePlace;
    use crate::repositories::tests::payments;
    use crate::state::{Actor, Lease};
    use ide_core::IpcPath;

    const ID: u32 = 59;
    const FOLDER: &str = "/w/ORD-846";

    /// Task 59 in home, built by Builder-1 in a folder of its own. The team works in payments when `works`.
    fn begun(works: bool) -> State {
        let mut state = project(1, 1);
        let mut there = payments(&state);
        if !works {
            (there.work, there.approved_ms) = (RepositoryWork::ReadOnly, None);
        }
        state.repositories.push(there);
        let mut t = TaskRecord::new(ID, "Total is wrong with a deposit", 1.0);
        t.goal = "An order with a deposit shows what is left to pay.".into();
        t.checks = work::new_checks(&[], &["The deposit is taken off once".into()]);
        t.checks_locked = true;
        t.no_ticket = Some("Nobody asked for it in Jira".into());
        t.may_touch = vec!["src/Orders.Web/**".into()];
        t.started_ms = Some(2.0);
        t.card.state = TaskState::Building;
        t.workspace = Workspace {
            state: WorkspaceState::Ready,
            path: Some(IpcPath(FOLDER.into())),
            branch: Some("fix/ORD-846".into()),
            note: None,
            running: None,
            on: None,
        };
        t.lease = Some(Lease { member: "Builder-1".into(), generation: 1, until_ms: 1e13 });
        state.tasks.insert(ID, t);
        let m = state.member_mut("Builder-1").unwrap();
        m.task = Some(ID);
        state
    }

    /// One change and what follows from it. Nothing of it stays when it is refused.
    fn change(state: &mut State, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) -> IdeResult<()> {
        let mut after = state.clone();
        let mut c = Change::new(&mut after, actor, 1e12 + state.messages.len() as f64 * 1000.0);
        f(&mut c)?;
        super::super::settle(&mut c);
        *state = after;
        super::super::tests::check(state);
        Ok(())
    }

    fn evidence(path: &str, line: u32, repository: &str, text: &str) -> BriefEvidence {
        BriefEvidence {
            kind: BriefEvidenceKind::File,
            text: text.into(),
            repository: Some(repository.into()),
            at: Some(CodePlace { path: path.into(), line, commit: "c1".into(), digest: "d1".into() }),
            ticket: None,
            task: None,
        }
    }

    fn say(state: &mut State) -> IdeResult<()> {
        let builder = member(state, "Builder-1");
        let shown = vec![
            evidence("src/Orders.Web/OrderPage.razor", 70, "home", "shows charge.Total as it is"),
            evidence("src/Charges/ChargeTotal.cs", 27, "payments", "takes the deposit off"),
        ];
        change(state, &builder, |c| said(c, ID, "payments", "The wrong one comes from `POST /charges`.", shown))
    }

    fn asked(works: bool) -> State {
        let mut state = begun(works);
        say(&mut state).unwrap();
        change(&mut state, &Actor::Host, |c| {
            written(c, ID, 2, 18, 3, Some("base".into()));
            Ok(())
        })
        .unwrap();
        state
    }

    fn you(state: &mut State, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) -> IdeResult<()> {
        change(state, &Actor::Person, f)
    }

    fn question(state: &State) -> &Decision {
        state.decisions.iter().find(|d| d.kind == DecisionKind::WrongRepository).unwrap()
    }

    #[test]
    fn the_builder_stops_and_the_person_is_asked_once() {
        let state = asked(true);
        let (t, d) = (&state.tasks[&ID], question(&state));
        assert_eq!((t.card.state, t.holder()), (TaskState::NeedsYou, None));
        assert_eq!(d.question, "This belongs in payments. Move it?");
        assert_eq!(d.repository.as_deref(), Some("payments"));
        let labels: Vec<_> = d.options.iter().map(|o| (o.id.as_str(), o.label.as_str())).collect();
        let here = state.repository_name(None);
        assert_eq!(
            labels,
            [(MOVE, "Move It to payments"), (BOTH, "It Needs Both"), (STAY, format!("Stay in {here}").as_str())]
        );
        assert_eq!(
            d.impact,
            [
                format!("`src/Orders.Web/OrderPage.razor:71` {here}: shows charge.Total as it is"),
                "`src/Charges/ChargeTotal.cs:28` payments: takes the deposit off".to_owned()
            ]
        );
        // Nothing has moved: the folder is where it was, and is counted.
        assert_eq!(t.workspace.path, Some(IpcPath(FOLDER.into())));
        assert_eq!(so_far(&t.left[0]).as_deref(), Some("2 files, +18 −3"));
    }

    #[test]
    fn who_does_not_build_it_can_not_say_it_and_it_names_another_known_repository() {
        let mut state = begun(true);
        let before = state.clone();
        assert!(change(&mut state, &lead(), |c| said(c, ID, "payments", "Why", vec![])).is_err());
        let builder = member(&state, "Builder-1");
        for (to, why) in [("notify", "Why"), (HOME, "Why"), ("payments", "  ")] {
            assert!(change(&mut state, &builder, |c| said(c, ID, to, why, vec![])).is_err(), "{to} {why}");
        }
        assert_eq!(state, before);
        for state_of in [TaskState::Testing, TaskState::Done, TaskState::Review] {
            let mut state = begun(true);
            state.tasks.get_mut(&ID).unwrap().card.state = state_of;
            let mut c = Change::new(&mut state, &builder, 1e12);
            assert!(said(&mut c, ID, "payments", "Why", vec![]).is_err(), "{state_of:?}");
        }
    }

    #[test]
    fn moving_keeps_what_was_written_and_begins_anew_there() {
        let mut state = asked(true);
        you(&mut state, |c| move_task(c, ID, "payments")).unwrap();
        let t = &state.tasks[&ID];
        assert_eq!(t.card.repository.as_deref(), Some("payments"));
        assert_eq!(t.card.state, TaskState::Building, "the team works there, so it goes on at once");
        assert_eq!((&t.workspace.path, &t.workspace.branch), (&None, &None));
        assert!(t.may_touch.is_empty(), "those paths were of the other repository");
        assert_eq!(
            t.left,
            [Left {
                repository: HOME.into(),
                workspace: Some(IpcPath(FOLDER.into())),
                branch: Some("fix/ORD-846".into()),
                files: 2,
                added: 18,
                removed: 3,
                base: Some("base".into()),
            }]
        );
        assert_eq!(question(&state).answer.as_deref(), Some(MOVE));
    }

    #[test]
    fn a_folder_nobody_could_count_is_kept_all_the_same() {
        let mut state = begun(true);
        say(&mut state).unwrap();
        you(&mut state, |c| move_task(c, ID, "payments")).unwrap();
        let left = &state.tasks[&ID].left[0];
        assert_eq!(left.workspace, Some(IpcPath(FOLDER.into())));
        assert_eq!(so_far(left), None);
    }

    #[test]
    fn where_the_team_may_not_work_yet_the_first_work_is_asked_for() {
        let mut state = asked(false);
        you(&mut state, |c| move_task(c, ID, "payments")).unwrap();
        let t = &state.tasks[&ID];
        assert_eq!((t.card.state, t.holder()), (TaskState::Planned, None));
        assert_eq!(t.card.hold.as_ref().unwrap().reason, HoldReason::Repository);
        assert_eq!(t.left.len(), 1);
        let first = state.waiting().find(|d| d.kind == DecisionKind::FirstWork).unwrap();
        assert_eq!((first.repository.as_deref(), first.task), (Some("payments"), Some(ID)));
    }

    #[test]
    fn a_move_nobody_worked_on_can_be_taken_back() {
        let mut state = asked(false);
        you(&mut state, |c| move_task(c, ID, "payments")).unwrap();
        you(&mut state, |c| move_task(c, ID, HOME)).unwrap();
        let t = &state.tasks[&ID];
        assert_eq!((t.card.state, t.repository()), (TaskState::NeedsYou, None));
        assert_eq!(t.workspace.path, Some(IpcPath(FOLDER.into())));
        assert_eq!(so_far(&t.left[0]).as_deref(), Some("2 files, +18 −3"));
        assert_eq!(question(&state).state, DecisionState::Waiting);
        assert!(!state.waiting().any(|d| d.kind == DecisionKind::FirstWork));
    }

    #[test]
    fn staying_goes_on_and_is_not_asked_again() {
        let mut state = asked(true);
        you(&mut state, |c| stay(c, ID)).unwrap();
        let t = &state.tasks[&ID];
        assert_eq!((t.card.state, t.repository()), (TaskState::Building, None));
        assert_eq!(t.workspace.path, Some(IpcPath(FOLDER.into())));
        assert!(t.left.is_empty() && t.ruled_out.contains("payments"));
        assert_eq!(t.holder(), Some("Builder-1"));
        let told = state.messages.iter().find(|m| m.decision.is_some() && m.author == "You").unwrap();
        assert!(!told.deliveries.is_empty(), "the Builder is told");
        assert!(say(&mut state).is_err());
        assert!(you(&mut state, |c| stay(c, ID)).is_err(), "nothing is asked any more");
    }

    #[test]
    fn it_needs_both_and_the_part_of_the_old_repository_gets_the_work() {
        let mut state = asked(true);
        you(&mut state, |c| needs_both(c, ID, "payments")).unwrap();
        let t = &state.tasks[&ID];
        let brief = t.brief.as_ref().unwrap();
        assert_eq!(brief.state, BriefState::Waits);
        let rows: Vec<_> = brief.rows.iter().map(|r| (r.repository.as_str(), r.verdict)).collect();
        assert_eq!(rows, [("payments", Verdict::Changes), (HOME, Verdict::Changes)]);
        assert_eq!(brief.steps[1].after, ["payments"]);
        assert_eq!((t.card.state, t.left.len()), (TaskState::Planned, 1));
        assert!(state.waiting().any(|d| d.kind == DecisionKind::Brief && d.task == Some(ID)));

        // Taken back, the question waits as before.
        let mut undone = state.clone();
        you(&mut undone, |c| move_task(c, ID, HOME)).unwrap();
        assert_eq!(question(&undone).state, DecisionState::Waiting);
        let t = &undone.tasks[&ID];
        assert_eq!((t.card.state, t.brief.is_none()), (TaskState::NeedsYou, true));
        assert_eq!(t.workspace.path, Some(IpcPath(FOLDER.into())));

        // Divided, as an approval does it.
        for (id, repository) in [(60, Some("payments")), (61, None)] {
            let mut part = TaskRecord::new(id, "A part", 3.0);
            (part.card.part_of, part.card.repository) = (Some(ID), repository.map(str::to_owned));
            state.tasks.insert(id, part);
        }
        let t = state.tasks.get_mut(&ID).unwrap();
        t.parts = vec![60, 61];
        t.brief.as_mut().unwrap().state = BriefState::Approved;
        let mut c = Change::new(&mut state, &Actor::Host, 1e12);
        settle(&mut c);
        assert_eq!(state.tasks[&61].workspace.path, Some(IpcPath(FOLDER.into())));
        assert_eq!(state.tasks[&60].workspace.path, None);
        assert!(state.tasks[&ID].left.is_empty());
    }

    #[test]
    fn it_does_not_leave_with_an_open_pull_request_or_in_its_parts() {
        for f in [
            (|t: &mut TaskRecord| t.trial = true) as fn(&mut TaskRecord),
            |t| t.parts = vec![60],
            |t| t.card.state = TaskState::Done,
            |t| t.card.state = TaskState::Testing,
        ] {
            let mut state = asked(true);
            f(state.tasks.get_mut(&ID).unwrap());
            let before = state.clone();
            let mut c = Change::new(&mut state, &Actor::Person, 1e12);
            assert!(move_task(&mut c, ID, "payments").is_err());
            assert!(needs_both(&mut c, ID, "payments").is_err());
            assert_eq!(state, before);
        }
    }

    #[test]
    fn work_nobody_moved_is_left_alone() {
        let mut state = begun(true);
        let before = state.clone();
        settle(&mut Change::new(&mut state, &Actor::Host, 1e12));
        assert_eq!(state, before);
    }
}
