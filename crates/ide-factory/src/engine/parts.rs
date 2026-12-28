//! A ticket that needs several repositories: a parent, and one task for each repository. The parent
//! is not worked on itself. Where it stands follows from its parts, never by hand.

use super::view::{digits, listed};
use super::{commits, decide, outside, review, talk, work};
use crate::brief::{Brief, BriefRow, LandingWay, Verdict};
use crate::change::Change;
use crate::limits;
use crate::model::*;
use crate::repositories::elsewhere;
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use std::collections::BTreeSet;

/// Begins the line of a part Jira made no sub-task for.
const NO_SUB_TASK: &str = "No sub-task in Jira: ";
const NONE_LEFT: &str = "Every sub-task is set aside. Take one back, or set this aside too.";

pub(crate) fn is_parent(task: &TaskRecord) -> bool {
    !task.parts.is_empty()
}

/// Refuses what would make a parent something that is worked on itself.
pub(crate) fn not_divided(task: &TaskRecord) -> IdeResult<()> {
    if is_parent(task) {
        return Err(IdeError::invalid(format!("{} is worked on in its sub-tasks.", outside::called(task))));
    }
    Ok(())
}

/// The parts that count, in the order they land: one that was set aside does not.
pub(crate) fn counted<'a>(state: &'a State, parent: &'a TaskRecord) -> impl Iterator<Item = &'a TaskRecord> {
    parent.parts.iter().filter_map(|id| state.tasks.get(id)).filter(|t| !t.is_aside())
}

/// `tasks` with each parent replaced by its parts: they are what was built and checked.
pub(super) fn spread(state: &State, tasks: &[u32]) -> Vec<u32> {
    let mut out: Vec<u32> = Vec::new();
    for id in tasks {
        let parts: Vec<u32> = match state.tasks.get(id) {
            Some(parent) => counted(state, parent).map(|t| t.card.id).collect(),
            None => Vec::new(),
        };
        for id in if parts.is_empty() { vec![*id] } else { parts } {
            if !out.contains(&id) {
                out.push(id);
            }
        }
    }
    out
}

fn name(state: &State, task: &TaskRecord) -> String {
    // The parts of a design are in one repository: only their titles tell them apart.
    if crate::design::builds(state, task.card.id) {
        return task.card.title.clone();
    }
    state.repository_name(task.repository())
}

fn is_done(task: &TaskRecord) -> bool {
    task.card.state == TaskState::Done
}

fn has_begun(task: &TaskRecord) -> bool {
    task.card.state != TaskState::Planned
}

// ---------------------------------------------------------------------------------------------
// Dividing

/// The rows of a brief that change, in the order they land, each with the places of those it waits
/// for. A circle is refused.
fn in_order(brief: &Brief) -> IdeResult<Vec<(BriefRow, Vec<usize>)>> {
    let key = |id: &str| elsewhere(Some(id)).unwrap_or(HOME).to_owned();
    let mut rows: Vec<&BriefRow> = Vec::new();
    for row in brief.rows.iter().filter(|r| r.verdict == Verdict::Changes) {
        if !rows.iter().any(|r| key(&r.repository) == key(&row.repository)) {
            rows.push(row);
        }
    }
    let step = |row: &BriefRow| brief.steps.iter().position(|s| key(&s.repository) == key(&row.repository));
    rows.sort_by_key(|r| step(r).unwrap_or(usize::MAX));
    let changes: BTreeSet<String> = rows.iter().map(|r| key(&r.repository)).collect();
    let after = |row: &BriefRow| -> Vec<String> {
        if brief.landing == LandingWay::OnTheirOwn {
            return Vec::new();
        }
        let named = step(row).map(|at| brief.steps[at].after.iter().map(|a| key(a)).collect::<Vec<_>>());
        // What does not change is there already.
        named.unwrap_or_default().into_iter().filter(|a| changes.contains(a)).collect()
    };
    let mut out: Vec<(BriefRow, Vec<usize>)> = Vec::new();
    while !rows.is_empty() {
        let place = |k: &String| out.iter().position(|(r, _)| key(&r.repository) == *k);
        let ready = rows.iter().enumerate().find_map(|(at, row)| {
            let before: Option<Vec<usize>> = after(row).iter().map(place).collect();
            Some((at, before?))
        });
        let Some((at, before)) = ready else {
            let names: Vec<&str> = rows.iter().map(|r| r.name.as_str()).collect();
            return Err(IdeError::invalid(format!(
                "{} would wait for each other. Choose another way to land them.",
                listed(&names)
            )));
        };
        out.push((rows.remove(at).clone(), before));
    }
    Ok(out)
}

/// Divides a task by its brief, which holds the approved way to land: one task for each repository that
/// changes, in the order they land. A task that is divided stays as it is.
pub(super) fn split(c: &mut Change<'_>, id: u32) -> IdeResult<Vec<u32>> {
    let parent = work::get(c.state, id)?;
    if is_parent(parent) {
        return Ok(parent.parts.clone());
    }
    if parent.card.part_of.is_some() {
        return Err(IdeError::invalid(format!("{} is a sub-task already.", outside::called(parent))));
    }
    if parent.is_aside() || is_done(parent) {
        return Err(IdeError::invalid(format!("{} is not open.", outside::called(parent))));
    }
    let brief = parent.brief.clone().ok_or_else(|| IdeError::invalid("It has no brief yet"))?;
    let rows = in_order(&brief)?;
    if rows.len() < 2 {
        return Err(IdeError::invalid("Only a task that changes several repositories is divided"));
    }
    if let Some((row, _)) = rows.iter().find(|(r, _)| !c.state.knows(Some(&r.repository))) {
        return Err(IdeError::not_found(format!("The factory knows no repository {}", row.repository)));
    }
    work::stop_merge(c, id)?;
    work::keep_in(c, id);
    let goes_out = |k: &EffectKind| matches!(k, EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. });
    let parent = work::get(c.state, id)?;
    let called = outside::called(parent);
    if c.pending(Some(id), goes_out) {
        return Err(IdeError::unavailable(format!(
            "{called} is on its way to its pull request. Try again in a minute."
        )));
    }
    if parent.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Open) {
        return Err(IdeError::invalid(format!("The pull request of {called} is open.")));
    }
    let (now, by) = (c.now_ms, c.author());
    let card = parent.card.clone();
    let has_ticket = card.ticket.is_some() || parent.ticket.is_some();
    let wanted: Vec<String> = parent.checks.iter().map(|k| format!("- {}", k.text)).collect();

    let mut made: Vec<u32> = Vec::new();
    for (row, before) in &rows {
        let part = c.state.next_task.max(c.state.tasks.keys().max().map_or(1, |m| m + 1));
        c.state.next_task = part + 1;
        let text = |t: &Option<String>| t.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
        let title = text(&row.title).unwrap_or_else(|| format!("{}: {}", card.title, row.name));
        let mut task = TaskRecord::new(part, &title, now);
        task.goal = text(&row.goal).unwrap_or_else(|| row.text.trim().to_owned());
        task.card.repository = elsewhere(Some(&row.repository)).map(str::to_owned);
        task.card.part_of = Some(id);
        task.card.priority = card.priority;
        // Side by side where their parent was; equal ones go by their number.
        task.card.order = card.order;
        c.state.tasks.insert(part, task);
        c.touch(part);
        work::connect(c, part, LinkKind::Parent, id, None, None, &by)?;
        for first in &card.after {
            work::connect(c, part, LinkKind::DependsOn, *first, None, None, &by)?;
        }
        if brief.landing == LandingWay::InOrder {
            for at in before {
                work::connect(c, part, LinkKind::DependsOn, made[*at], None, None, &by)?;
            }
        }
        if has_ticket {
            c.effect(Some(part), EffectKind::MakeSubTask);
        }
        made.push(part);
    }
    work::get_mut(c.state, id)?.parts.clone_from(&made);
    hand_on(c, id)?;

    let bare: Vec<String> = made.iter().zip(&rows).map(|(part, (r, _))| format!("#{part} in {}", r.name)).collect();
    let mut text = format!(
        "{called} is divided, one task for each repository. Write the checks of {}: they can't start without them. Each \
         proves only what its own repository has to do.",
        listed(&bare)
    );
    if !wanted.is_empty() {
        text.push_str(&format!("\nWhat {called} had to show as a whole:\n{}", wanted.join("\n")));
    }
    talk::tell_lead(c, Some(id), &text);
    c.task = Some(id);
    Ok(made)
}

/// Makes `made`, which are on the board already, the parts of a task that is only worked on in them.
pub(super) fn divide(c: &mut Change<'_>, id: u32, made: &[u32]) -> IdeResult<()> {
    for part in made {
        work::get_mut(c.state, *part)?.card.part_of = Some(id);
        c.touch(*part);
    }
    let parent = work::get_mut(c.state, id)?;
    parent.parts = made.to_vec();
    parent.checks.clear();
    parent.checks_locked = false;
    c.touch(id);
    Ok(())
}

/// Takes everything that is worked with away from a new parent. What was written so far is kept: the part
/// of its repository goes on with it ([`super::moved::settle`]).
fn hand_on(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    work::release(c, id);
    work::close_requests(c, id, "It is worked on in its sub-tasks");
    decide::withdraw(c, id, |d| d.kind != DecisionKind::Brief);
    limits::settle(c, id, false);
    let now = c.now_ms;
    let parent = work::get_mut(c.state, id)?;
    let mut old = TaskRecord::new(id, "", now);
    macro_rules! take_out {
        ($($field:ident),* $(,)?) => { $(std::mem::swap(&mut parent.$field, &mut old.$field);)* };
    }
    take_out!(
        workspace,
        workspace_ms,
        candidates,
        rounds,
        checks,
        checks_locked,
        may_touch,
        started_ms,
        attempts,
        failed_restarts,
        step,
        steps,
        trees,
        visible,
        news,
        only_test_wrong,
        conflict,
        silent_ms,
        sheet,
        moves_wanted,
        sheet_decided,
        sheet_contents,
        sheet_included,
        start_commit,
        left_patch,
        held,
        ticket_lookup,
    );
    let at = elsewhere(parent.card.repository.take().as_deref()).unwrap_or(HOME).to_owned();
    parent.card.hold = None;
    parent.card.people.clear();
    let (path, branch) = (old.workspace.path.clone(), old.workspace.branch.clone());
    let known = parent.left.iter().any(|l| l.repository == at && l.workspace == path && l.branch == branch);
    if (path.is_some() || branch.is_some()) && !known {
        let last = old.candidate();
        parent.left.push(Left {
            repository: at,
            workspace: path,
            branch,
            files: last.map_or(0, |k| k.files),
            added: last.map_or(0, |k| k.added),
            removed: last.map_or(0, |k| k.removed),
            base: last.map(|k| k.base.clone()).or(old.start_commit.clone()),
        });
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The sub-tasks in Jira

/// Whether the part still waits for its sub-task: its branch has the key in its name.
pub(super) fn wants_sub_task(state: &State, part: &TaskRecord) -> bool {
    // The person may have taken it back: then its ticket is found like any other.
    if part.ticket.is_some() || part.no_ticket.is_some() || part.ticket_lookup.is_some() {
        return false;
    }
    has_ticket_above(state, part)
}

/// Whether the task it is a part of has a ticket. One whose brief was opened again has no parts any more.
fn has_ticket_above(state: &State, part: &TaskRecord) -> bool {
    let parent = part.card.part_of.and_then(|p| state.tasks.get(&p));
    let parent = parent.filter(|p| p.parts.contains(&part.card.id));
    parent.is_some_and(|p| p.ticket.is_some() || p.card.ticket.is_some())
}

/// Asks for the sub-task of a part, once.
pub(super) fn ask_sub_task(c: &mut Change<'_>, id: u32) {
    if !c.pending(Some(id), |k| matches!(k, EffectKind::MakeSubTask)) {
        c.effect(Some(id), EffectKind::MakeSubTask);
    }
}

pub(super) fn sub_task_made(c: &mut Change<'_>, id: u32, ticket: Ticket) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    if task.ticket.is_some() {
        return Ok(());
    }
    let key = ticket.key.clone();
    let text = format!("{key} is its sub-task in Jira.");
    task.card.ticket = Some(ticket.key.clone());
    task.ticket = Some(ticket);
    task.no_ticket = None;
    task.ticket_lookup = None;
    if task.card.line.starts_with(NO_SUB_TASK) {
        task.card.line.clear();
    }
    talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    stands_for(c, id, &key)?;
    c.touch(id);
    Ok(())
}

/// The board may have the sub-task as a card of Jira's, when it was found only after a lost answer. The part
/// is its card from now on.
fn stands_for(c: &mut Change<'_>, id: u32, key: &str) -> IdeResult<()> {
    let about = c.task;
    let is_it = |t: &&TaskRecord| {
        t.card.id != id && t.card.mirror.as_ref().is_some_and(|m| m.key == key) && !t.is_aside() && !is_done(t)
    };
    let doubles: Vec<u32> = c.state.tasks.values().filter(is_it).map(|t| t.card.id).collect();
    for double in doubles {
        work::put_aside(c, double, &format!("The team works on it as #{id}."))?;
    }
    c.task = about;
    Ok(())
}

/// Jira makes none: the part goes on by its number, and its card says why.
pub(super) fn sub_task_refused(c: &mut Change<'_>, id: u32, reason: &str) -> IdeResult<()> {
    let task = work::get_mut(c.state, id)?;
    if task.ticket.is_some() {
        return Ok(());
    }
    let reason = talk::first_line(reason);
    let text = format!("{NO_SUB_TASK}{}.", reason.trim().trim_end_matches('.'));
    task.no_ticket = Some(text.clone());
    task.ticket_lookup = None;
    if !is_done(task) {
        task.card.line.clone_from(&text);
    }
    talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    c.touch(id);
    Ok(())
}

/// The person tries a refused sub-task again. A part that has begun goes on meanwhile.
pub fn try_sub_task_again(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let task = work::get(c.state, id)?;
    c.task = Some(id);
    if task.ticket.is_some() {
        return Ok(());
    }
    if !has_ticket_above(c.state, task) {
        return Err(IdeError::invalid(format!("#{id} is a part of no ticket.")));
    }
    let task = work::get_mut(c.state, id)?;
    task.no_ticket = None;
    if task.card.line.starts_with(NO_SUB_TASK) {
        task.card.line.clear();
    }
    ask_sub_task(c, id);
    c.touch(id);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Together

fn lands_together<'a>(state: &'a State, part: &TaskRecord) -> Option<&'a TaskRecord> {
    let parent = state.tasks.get(&part.card.part_of?)?;
    let together = parent.brief.as_ref().is_some_and(|b| b.landing == LandingWay::Together);
    (together && is_parent(parent)).then_some(parent)
}

/// Whether every check of its newest candidate passed.
fn has_passed(task: &TaskRecord) -> bool {
    let out = task.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Open);
    is_done(task) || out || task.candidate().is_some_and(|k| k.state == CandidateState::Passed)
}

/// Whether its pull request only waits to be merged.
fn is_approved(task: &TaskRecord) -> bool {
    let approved = |p: &PullRequest| {
        p.state == PullRequestState::Open && p.rejections == 0 && p.approvals >= p.required.unwrap_or(1)
    };
    task.card.state == TaskState::Review && task.card.pull_request.as_ref().is_some_and(approved)
}

/// Why the finished work of a part that lands together with others does not go out yet. No pull request
/// opens before all of them passed. A part that is merged here comes when its turn is in their order.
pub(super) fn held_back(state: &State, part: &TaskRecord) -> Option<(HoldReason, String)> {
    let parent = lands_together(state, part)?;
    if part.is_aside() || part.card.pull_request.as_ref().is_some_and(|p| p.state == PullRequestState::Open) {
        return None;
    }
    let by_pull_request = review::goes_out(state, part);
    let mut earlier = true;
    let mut waits_for: Vec<String> = Vec::new();
    for other in counted(state, parent) {
        if other.card.id == part.card.id {
            earlier = false;
            continue;
        }
        let there = match review::goes_out(state, other) {
            _ if by_pull_request => has_passed(other),
            _ if earlier => is_done(other),
            true => is_done(other) || is_approved(other),
            false => has_passed(other),
        };
        if !there {
            waits_for.push(name(state, other));
        }
    }
    (!waits_for.is_empty())
        .then(|| (HoldReason::Dependency, format!("Built and tested. Waits for {}.", listed(&waits_for))))
}

/// The same for the card of a part whose work is ready to go out.
pub(super) fn waits_to_land(state: &State, part: &TaskRecord) -> Option<(HoldReason, String)> {
    let ready =
        part.card.state == TaskState::Testing && part.candidate().is_some_and(|k| k.state == CandidateState::Passed);
    if ready { held_back(state, part) } else { None }
}

/// Parts whose work may go out now, because the last of the others passed or was set aside.
pub(super) fn let_go(c: &mut Change<'_>) {
    let ready = |t: &&TaskRecord| {
        t.card.state == TaskState::Testing
            && t.candidate().is_some_and(|k| k.state == CandidateState::Passed)
            && lands_together(c.state, t).is_some()
    };
    let ready: Vec<u32> = c.state.tasks.values().filter(ready).map(|t| t.card.id).collect();
    for id in ready {
        if held_back(c.state, &c.state.tasks[&id]).is_none() {
            work::conclude_now(c, id);
        }
    }
}

fn order_id(parent: u32) -> String {
    format!("landing-order-{parent}")
}

/// Once every pull request is approved, the person hears in which order to merge them. Nothing can merge
/// two at once, and the factory merges none.
fn tell_order(c: &mut Change<'_>, id: u32) {
    let question = order_id(id);
    let asked = c.state.decisions.iter().find(|d| d.id == question).map(|d| d.state);
    let Some(parent) = c.state.tasks.get(&id) else { return };
    let together = parent.brief.as_ref().is_some_and(|b| b.landing == LandingWay::Together);
    let left: Vec<&TaskRecord> =
        counted(c.state, parent).filter(|t| !is_done(t) && review::goes_out(c.state, t)).collect();
    let approved = together && !parent.is_aside() && !left.is_empty() && left.iter().all(|t| is_approved(t));
    if !approved {
        if asked == Some(DecisionState::Waiting) {
            decide::withdraw(c, id, |d| d.id == question);
            c.touch(id);
        }
        return;
    }
    if matches!(asked, Some(DecisionState::Waiting | DecisionState::Answered)) || left.len() < 2 {
        return;
    }
    let names: Vec<String> = left.iter().map(|t| name(c.state, t)).collect();
    let steps: Vec<String> = left
        .iter()
        .zip(&names)
        .enumerate()
        .filter_map(|(at, (t, name))| {
            Some(format!("{}. {name}: pull request {}", at + 1, t.card.pull_request.as_ref()?.id))
        })
        .collect();
    let called = outside::called(parent);
    let text = format!("Every pull request of {called} is approved. Merge them one after the other, in this order?");
    let mut d = decide::blank(DecisionKind::Choice, Some(id), text);
    d.id = question;
    d.why = Some(format!(
        "First {}, then {}. They can't land at the same moment, and the factory merges none of them.",
        names[0],
        listed(&names[1..])
    ));
    d.impact = steps;
    d.recommendation = Some("Merge in this order".into());
    d.options = vec![
        decide::option("order", "Merge in This Order", "You merge each one where it is reviewed.", true),
        decide::option("own", "My Own Order", "Nothing here waits for the order.", false),
    ];
    decide::ask_anew(c, d);
    c.touch(id);
}

// ---------------------------------------------------------------------------------------------
// Where a parent stands

/// "orders has landed", "orders and notify have landed".
fn say(names: &[String], one: &str, many: &str) -> Option<String> {
    let text = if names.len() == 1 { one } else { many };
    (!names.is_empty()).then(|| format!("{} {text}.", listed(names)))
}

/// Where the parts stand in a sentence or two: what has landed, then what needs somebody, else what is
/// under way.
fn line(state: &State, parent: &TaskRecord) -> String {
    let parts: Vec<&TaskRecord> = counted(state, parent).collect();
    let named = |which: &dyn Fn(&TaskRecord) -> bool| -> Vec<String> {
        parts.iter().filter(|t| which(t)).map(|t| name(state, t)).collect()
    };
    let is_stuck = |t: &TaskRecord| {
        !is_done(t) && has_begun(t) && work::is_held(t) && !commits::held_back(t)
            || state.waiting().any(|d| d.task == Some(t.card.id) && d.kind == DecisionKind::Stuck)
    };
    let asks = |t: &TaskRecord| (t.card.state == TaskState::NeedsYou || commits::held_back(t)) && !is_stuck(t);
    let built = |t: &TaskRecord| matches!(t.card.state, TaskState::Building | TaskState::Testing) && !is_stuck(t);
    let landed = say(&named(&is_done), "has landed", "have landed");
    let stuck = say(&named(&is_stuck), "is stuck", "are stuck");
    let waits = say(&named(&asks), "waits for you", "wait for you");
    let now = stuck.or(waits).or_else(|| say(&named(&built), "is being built", "are being built")).or_else(|| {
        let review = named(&|t| t.card.state == TaskState::Review);
        say(&review, "is in review", "are in review")
    });
    let said: Vec<String> = landed.into_iter().chain(now).collect();
    if !said.is_empty() {
        return said.join(" ");
    }
    let count = digits(parts.len(), "sub-task", "sub-tasks");
    let ids: BTreeSet<u32> = parts.iter().map(|t| t.card.id).collect();
    let first: Vec<String> =
        parts.iter().filter(|t| !t.card.after.iter().any(|a| ids.contains(a))).map(|t| name(state, t)).collect();
    match first.as_slice() {
        [first] if parts.len() > 1 => format!("{count}, {first} first"),
        _ => count,
    }
}

/// Puts every parent where its parts are. Runs again whenever something changed, and changes nothing the
/// second time.
pub(super) fn settle(c: &mut Change<'_>) {
    let parents: Vec<u32> =
        c.state.tasks.values().filter(|t| is_parent(t) && !t.is_aside()).map(|t| t.card.id).collect();
    let now = c.now_ms;
    for id in parents {
        let parent = &c.state.tasks[&id];
        let parts: Vec<&TaskRecord> = counted(c.state, parent).collect();
        let total = parts.len() as u32;
        let done = parts.iter().filter(|t| is_done(t)).count() as u32;
        let building = parts.iter().filter(|t| has_begun(t) && !is_done(t)).count() as u32;
        let last =
            parts.iter().filter_map(|t| t.done_ms).fold(None, |a: Option<f64>, b| Some(a.map_or(b, |a| a.max(b))));
        let stands = match total {
            0 => TaskState::Planned,
            _ if done == total => TaskState::Done,
            _ if done + building > 0 => TaskState::Building,
            _ => TaskState::Planned,
        };
        let line = if total == 0 || stands == TaskState::Done { String::new() } else { line(c.state, parent) };
        let hold = (total == 0).then(|| (HoldReason::Blocked, NONE_LEFT.to_owned()));
        let before = parent.card.clone();

        let Some(parent) = c.state.tasks.get_mut(&id) else { continue };
        parent.card.parts = Some(Parts { total, done, building });
        parent.card.line = line;
        parent.card.next = false;
        work::set_hold(parent, now, hold);
        work::enter(parent, stands, now);
        if stands != TaskState::Planned {
            parent.started_ms.get_or_insert(now);
            // It has none of its own, and gets none.
            parent.checks_locked = true;
        }
        parent.done_ms = (stands == TaskState::Done).then(|| parent.done_ms.or(last).unwrap_or(now));
        let landed = stands == TaskState::Done && before.state != TaskState::Done;
        if parent.card != before {
            c.tasks.insert(id);
        }
        if landed {
            talk::say(c, Some(id), MessageKind::Notice, "Factory", "All its sub-tasks are done.");
        }
        tell_order(c, id);
    }
}

// ---------------------------------------------------------------------------------------------
// Aside and back

/// The open parts of a parent, which are set aside together with it.
pub(super) fn open_parts(state: &State, parent: u32) -> Vec<u32> {
    let Some(parent) = state.tasks.get(&parent) else { return Vec::new() };
    counted(state, parent).filter(|t| !is_done(t)).map(|t| t.card.id).collect()
}

/// The parts that were set aside together with their parent, at `since`.
pub(super) fn went_with(state: &State, parent: u32, since: f64) -> Vec<u32> {
    let parts = state.tasks.get(&parent).map(|t| t.parts.clone()).unwrap_or_default();
    let with = |id: &u32| {
        let part = state.tasks.get(id).filter(|t| t.is_aside());
        part.and_then(|t| t.card.hold.as_ref()).is_some_and(|h| h.since_ms == since)
    };
    parts.into_iter().filter(with).collect()
}

#[cfg(test)]
mod tests;
