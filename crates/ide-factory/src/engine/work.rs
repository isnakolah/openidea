//! Tasks: from Planned through Building and Testing to a version, and back.

use super::talk::{self, Mention, Target};
use super::view::{count, digits, listed, number_word};
use super::{
    Agreement, LEASE_MS, MAX_TRIES, Seat, Undo, access, commits, decide, goal, learn, parts, quick, repositories,
    review, seat, starts_held_for,
};
use crate::change::{CandidateFacts, Change};
use crate::health::{self, IncidentKind};
use crate::limits;
use crate::model::*;
use crate::policy::{self, Access, denied};
use crate::repositories::elsewhere;
use crate::state::{Actor, EffectKind, Lease, State, TaskRecord};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult, IpcPath};
use std::collections::BTreeSet;

pub(super) fn get(state: &State, task: u32) -> IdeResult<&TaskRecord> {
    state.tasks.get(&task).ok_or_else(|| IdeError::not_found(format!("There is no task #{task}")))
}

pub(super) fn get_mut(state: &mut State, task: u32) -> IdeResult<&mut TaskRecord> {
    state.tasks.get_mut(&task).ok_or_else(|| IdeError::not_found(format!("There is no task #{task}")))
}

/// Why a candidate went back that no check had failed.
pub(crate) const ASKED: &str = "Changes were asked for";
/// A task that waits for the Lead is brought up again after this.
const FORGOTTEN_MS: f64 = 45.0 * 60_000.0;
/// Times the Lead is reminded of it before the person is asked.
const REMINDED: u32 = 2;
/// Checks the Lead may ask of one change: more of them test the plan, not the product.
const MOST_CHECKS: usize = 4;
/// Checks of a task that only answers something.
const MOST_ANSWERS: usize = 7;
/// Times a task may go round for something that was not its product's fault.
const NO_FAULT: u32 = 2;
/// Begins the note of a candidate whose product is right and whose test is not.
pub(super) const TEST_ONLY: &str = "Its test, not the product: ";
/// Begins the host's word that a commit on the way to a candidate holds a secret. Nothing has failed:
/// it was not merged at all.
const HOLDS_SECRET: &str = "An earlier commit on this branch holds a secret in ";
/// Begins the note of a candidate that has to be joined with what landed meanwhile.
pub(super) const REJOIN: &str = "Something else landed first: ";

pub(super) fn stale(message: impl Into<String>) -> IdeError {
    IdeError::new(ErrorKind::OutOfSync, message)
}

/// Held until somebody does something about it; the other holds are worked out every time.
pub(super) fn is_held(task: &TaskRecord) -> bool {
    if commits::held_back(task) {
        return true;
    }
    let Some(hold) = &task.card.hold else { return false };
    match hold.reason {
        HoldReason::SetAside => true,
        HoldReason::Blocked | HoldReason::FailedRestarts | HoldReason::MissingRunner => {
            task.card.state != TaskState::Planned
        }
        _ => false,
    }
}

pub(super) fn set_hold(task: &mut TaskRecord, now: f64, hold: Option<(HoldReason, String)>) {
    task.card.hold = hold.map(|(reason, text)| {
        let since = task.card.hold.as_ref().filter(|h| h.reason == reason).map_or(now, |h| h.since_ms);
        TaskHold { reason, text, since_ms: since }
    });
}

pub(super) fn enter(task: &mut TaskRecord, state: TaskState, now: f64) {
    if task.card.state != state {
        task.card.state = state;
        task.card.since_ms = now;
        task.moves.push(TaskMove { state, at_ms: now });
    }
}

/// A, B … Z, AA.
pub(super) fn letter(n: usize) -> String {
    let mut n = n + 1;
    let mut out = Vec::new();
    while n > 0 {
        n -= 1;
        out.push(b'A' + (n % 26) as u8);
        n /= 26;
    }
    out.reverse();
    out.into_iter().map(char::from).collect()
}

// ---------------------------------------------------------------------------------------------
// Who holds a task

/// Gives the task to `member`; anything an earlier holder still sends is refused.
fn lease(c: &mut Change<'_>, task: u32, member: &str) {
    let now = c.now_ms;
    let generation = c.state.book.generations.entry(task).or_default();
    *generation += 1;
    let generation = *generation;
    if let Some(t) = c.state.tasks.get_mut(&task) {
        t.lease = Some(Lease { member: member.into(), generation, until_ms: now + LEASE_MS });
        t.step = None;
        t.steps.clear();
        t.failed_restarts = 0;
        t.silent_ms = None;
    }
    c.touch(task);
}

/// Makes the task the one its holder works on and has the host start it.
fn begin(c: &mut Change<'_>, task: u32, member: &str) {
    let now = c.now_ms;
    if c.state.tasks.get(&task).is_some_and(|t| t.trial) {
        super::team::strong_for(c, member, task);
    }
    let tests = c.state.member(member).is_some_and(|m| m.role == Role::Tester && m.model_reason.is_none());
    let effort = tests.then(|| super::team::effort_of(c.state, Role::Tester, Some(task)));
    if let Some(m) = c.state.member_mut(member) {
        if let Some(effort) = effort {
            m.effort = effort;
        }
        m.task = Some(task);
        m.since_ms = Some(now);
        m.activity = None;
    }
    if let Some(l) = c.state.tasks.get_mut(&task).and_then(|t| t.lease.as_mut()) {
        l.until_ms = now + LEASE_MS;
    }
    c.freed.remove(member);
    // Resuming starts everybody who has something to do.
    if !c.state.paused {
        c.effect(Some(task), EffectKind::StartWork { member: member.into() });
    }
    commits::stopped(c, task);
    c.touch(task);
}

/// Takes the task from whoever holds it. Their extra access ends with it.
pub(super) fn release(c: &mut Change<'_>, task: u32) -> Option<String> {
    let member = c.state.tasks.get_mut(&task)?.lease.take()?.member;
    access::end_for(c, task, &member);
    c.drop_pending(Some(task), |k| matches!(k, EffectKind::StartWork { .. }));
    let now = c.now_ms;
    if let Some(m) = c.state.member_mut(&member).filter(|m| m.task == Some(task)) {
        m.task = None;
        m.since_ms = Some(now);
        m.activity = None;
        c.freed.insert(member.clone());
    }
    c.touch(task);
    Some(member)
}

/// Whether the factory gave the task to somebody and the host has not begun to start them: nobody has
/// looked at it yet.
pub(super) fn only_given(c: &Change<'_>, id: u32) -> bool {
    let Some(t) = c.state.tasks.get(&id) else { return false };
    let mut starts = c
        .open
        .iter()
        .filter(|e| e.task == Some(id) && matches!(e.kind, EffectKind::StartWork { .. }) && !c.dropped.contains(&e.id));
    t.card.state == TaskState::Building
        && !t.is_aside()
        && t.lease.is_some()
        && c.state.book.generations.get(&id) == Some(&1)
        && t.rounds.len() == 1
        && t.candidates.is_empty()
        && t.workspace.path.is_none()
        && t.workspace.branch.is_none()
        && starts.next().is_some_and(|e| e.started_ms.is_none() && e.attempts == 0 && !e.interrupted)
}

/// Takes back a start that [`only_given`] is true for: the task is planned as before.
pub(super) fn not_given(c: &mut Change<'_>, id: u32, why: &str) -> IdeResult<()> {
    release(c, id);
    close_requests(c, id, why);
    limits::settle(c, id, false);
    c.state.book.generations.remove(&id);
    let (now, open) = (c.now_ms, c.state.book.open_checks.contains(&id));
    let t = get_mut(c.state, id)?;
    t.started_ms = None;
    t.checks_locked &= !open;
    t.rounds.clear();
    enter(t, TaskState::Planned, now);
    Ok(())
}

/// Picking up a request of another task it holds: the member turns to that one. The first keeps
/// its place and goes on afterwards.
pub(super) fn turn_to(c: &mut Change<'_>, member: &str, task: u32) {
    let holds = c.state.tasks.get(&task).is_some_and(|t| t.holder() == Some(member) && !is_held(t));
    let elsewhere = c.state.member(member).is_some_and(|m| m.task != Some(task));
    if holds && elsewhere {
        begin(c, task, member);
    }
}

/// After a crash or a long silence: the same member goes on from the last saved step, three
/// times at most. `after`: what went wrong, for the record.
pub(super) fn start_again(c: &mut Change<'_>, task: u32, member: &str, after: Option<IncidentKind>) {
    let now = c.now_ms;
    let Some(t) = c.state.tasks.get_mut(&task) else { return };
    if t.failed_restarts >= MAX_TRIES {
        hold_and_ask(c, task, "The work was started again three times and did not get going");
        return;
    }
    t.failed_restarts += 1;
    if let Some(l) = &mut t.lease {
        l.until_ms = now + LEASE_MS;
    }
    if let Some(kind) = after {
        let step = t.step.as_ref().map_or_else(|| "Before the first step".into(), super::step_words);
        health::note(c.state, now, kind, task, Some(member), &step);
    }
    c.effect(Some(task), EffectKind::StartWork { member: member.into() });
    commits::stopped(c, task);
    c.touch(task);
}

/// Whoever has the task and has given no sign of life, or was given up on.
pub(super) fn silence(state: &State, task: &TaskRecord) -> Option<Silence> {
    let member = state.member(task.holder()?)?;
    let away = member.since_ms.filter(|_| member.state == MemberState::NotAnswering);
    let since_ms = task.silent_ms.or(away)?;
    Some(Silence { member: member.name.clone(), since_ms, restarts: task.failed_restarts })
}

/// Nobody waits for a silent member's time to run out: its turn ends and it goes on from the last
/// saved step. A held task is tried again.
pub(super) fn restart(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let task = get(c.state, id)?;
    c.task = Some(id);
    if task.is_aside() {
        return Err(IdeError::invalid(format!("#{id} is set aside. Take it back first.")));
    }
    if is_held(task) {
        return take_back(c, id);
    }
    if c.state.paused {
        return Err(IdeError::unavailable("The factory is paused. Resume it first."));
    }
    let Some(holder) = task.holder().map(str::to_owned) else {
        return Err(IdeError::invalid(format!("Nobody works on #{id} now.")));
    };
    if c.state.member(&holder).and_then(|m| m.task).is_some_and(|t| t != id) {
        return Err(IdeError::unavailable(format!("{} works on something else first.", c.state.label(&holder))));
    }
    if c.pending(Some(id), |k| matches!(k, EffectKind::StartWork { .. })) {
        return Ok(());
    }
    super::sign_of_life(c, &holder);
    c.effect(Some(id), EffectKind::EndTurn { member: holder.clone() });
    begin(c, id, &holder);
    talk::say(c, Some(id), MessageKind::Notice, "Factory", "Started again from the last saved step");
    Ok(())
}

/// Stops a task and asks the person how to go on. The rest of the board goes on.
pub(super) fn hold_and_ask(c: &mut Change<'_>, task: u32, why: &str) {
    release(c, task);
    let now = c.now_ms;
    c.touch(task);
    let Some(t) = c.state.tasks.get_mut(&task) else { return };
    enter(t, TaskState::NeedsYou, now);
    if t.is_aside() {
        // It is asked when the task is taken back.
        t.held = Some(TaskHold { reason: HoldReason::FailedRestarts, text: why.into(), since_ms: now });
        decide::stuck(c, Some(task), why);
        return;
    }
    set_hold(t, now, Some((HoldReason::FailedRestarts, why.into())));
    c.state.book.trouble.remove(&task);
    decide::stuck(c, Some(task), why);
    if c.state.tasks[&task].quick.is_some() {
        return;
    }
    // The question is there for the person, but nothing has to wait for them.
    talk::tell_lead(
        c,
        Some(task),
        &format!(
            "{why}. The person has been asked. If somebody else can do it, board_assign gives it to them and takes the \
             question back."
        ),
    );
}

/// An effect of the task fails again and again and is still tried: the card says so, and the
/// Lead can do something about the cause meanwhile.
pub(super) fn keeps_failing(c: &mut Change<'_>, task: u32, what: &str, reason: &str) {
    let reason = reason.trim().trim_end_matches('.');
    let known = c.state.book.trouble.insert(task, reason.to_owned());
    c.touch(task);
    let quick = c.state.tasks.get(&task).is_some_and(|t| t.quick.is_some());
    if known.is_none() && !quick {
        talk::tell_lead(
            c,
            Some(task),
            &format!(
                "{what} #{task} has failed three times: {reason}. It is tried again by itself. Remove the cause if you can."
            ),
        );
    }
}

/// Tasks that wait for the Lead's word and don't get it. Nothing else would ever move them.
pub(super) fn forgotten(c: &mut Change<'_>) {
    let held = |t: &TaskRecord| {
        is_held(t)
            && !t.is_aside()
            && !t.is_mirror()
            && !commits::held_back(t)
            && matches!(t.card.state, TaskState::Building | TaskState::Testing)
    };
    let tasks = &c.state.tasks;
    c.state.book.reminded.retain(|id, _| tasks.get(id).is_some_and(held));
    if talk::lead_name(c.state).and_then(|l| c.state.member(&l)).is_none_or(|l| l.state == MemberState::NotAnswering) {
        return;
    }
    let now = c.now_ms;
    let late: Vec<(u32, String, u32)> = tasks
        .values()
        .filter(|t| held(t))
        .filter_map(|t| {
            let hold = t.card.hold.as_ref()?;
            let (at, times) = c.state.book.reminded.get(&t.card.id).copied().unwrap_or((hold.since_ms, 0));
            (now - at >= FORGOTTEN_MS).then(|| (t.card.id, hold.text.clone(), times))
        })
        .collect();
    for (id, text, times) in late {
        let text = text.trim().trim_end_matches('.').to_owned();
        if times >= REMINDED {
            c.state.book.reminded.remove(&id);
            hold_and_ask(c, id, &format!("{text}. The Lead was asked three times and did not decide"));
            continue;
        }
        c.state.book.reminded.insert(id, (now, times + 1));
        if c.state.tasks.get(&id).is_some_and(quick::writes_checks) {
            let text = format!("#{id} still waits for its checks. Read what is on its branch and write them.");
            talk::tell_lead(c, Some(id), &text);
            continue;
        }
        talk::tell_lead(
            c,
            Some(id),
            &format!(
                "#{id} still waits for you: {text}. Answer this message with what to do and the work goes on, give it to \
                 somebody else with board_assign, try it again with board_lead takeBack, or set it aside."
            ),
        );
    }
}

/// The Lead said how to go on with work that waits for its word: it goes on with that.
pub(super) fn advised(c: &mut Change<'_>, id: u32, message: &str, to: Option<&str>) -> bool {
    let blocked = c.state.tasks.get(&id).filter(|t| {
        t.card.state == TaskState::Building
            && t.card.hold.as_ref().is_some_and(|h| h.reason == HoldReason::Blocked)
            && !quick::writes_checks(t)
    });
    let Some(blocked) = blocked else { return false };
    let now = c.now_ms;
    if let Some(holder) = blocked.holder().map(str::to_owned) {
        // The message reaches whoever still has the work, and that is all it waited for.
        unblock(c, id, &holder);
        return false;
    }
    if let Some(t) = c.state.tasks.get_mut(&id) {
        set_hold(t, now, None);
    }
    let last = c.state.tasks[&id].candidate().map(|k| k.by.clone());
    let other = to.filter(|to| last.as_deref() != Some(to)).map(str::to_owned);
    if let Some(name) = other
        && hand_to(c, id, &name).is_ok()
    {
        talk::deliver(c, message, &name, Some(&name), DeliveryState::Queued, None);
        return true;
    }
    return_to_builder(c, id, message, "The Lead says how to go on.".into());
    true
}

/// The host started somebody.
pub(super) fn started(
    c: &mut Change<'_>,
    task: Option<u32>,
    name: &str,
    session: Option<String>,
    worktree: Option<IpcPath>,
    branch: Option<String>,
) {
    let now = c.now_ms;
    c.state.book.running.insert(name.into());
    let Some(m) = c.state.member_mut(name) else { return };
    if session.is_some() {
        m.session = session;
    }
    let current = task.is_none() || m.task == task;
    if !current || m.state == MemberState::Gone {
        // It lost the task while it was starting.
        if m.task.is_none() {
            c.effect(None, EffectKind::Release { member: name.into() });
        }
        return;
    }
    m.worktree = worktree.clone().or(m.worktree.take());
    m.branch = branch.clone().or(m.branch.take());
    let Some(task) = task else { return };
    if let Some(t) = c.state.tasks.get_mut(&task) {
        if let Some(l) = &mut t.lease {
            l.until_ms = now + LEASE_MS;
        }
        // A Tester runs the candidate in a copy of its own; the task's workspace is the Builder's.
        if t.card.state == TaskState::Building && worktree.is_some() {
            t.workspace = Workspace {
                state: WorkspaceState::Ready,
                path: worktree,
                // Recorded once: what is checked out later does not change it.
                branch: t.workspace.branch.take().or(branch),
                note: None,
                running: t.workspace.running.take(),
                on: t.workspace.on.take(),
            };
        }
    }
    for d in c.state.messages.iter_mut().filter(|m| m.task == Some(task)).flat_map(|m| &mut m.deliveries) {
        if d.member.as_deref() == Some(name) && d.state == DeliveryState::Queued {
            d.state = DeliveryState::PickedUp;
            d.at_ms = now;
        }
    }
    c.touch(task);
}

pub(super) fn unblock(c: &mut Change<'_>, task: u32, member: &str) {
    if let Some(t) = c.state.tasks.get_mut(&task)
        && t.holder() == Some(member)
        && t.card.hold.as_ref().is_some_and(|h| h.reason == HoldReason::Blocked)
    {
        t.card.hold = None;
        c.touch(task);
    }
}

/// Everything `member` holds goes on without it.
pub(super) fn give_up_all(c: &mut Change<'_>, member: &str) {
    let held: Vec<u32> = c.state.tasks.values().filter(|t| t.holder() == Some(member)).map(|t| t.card.id).collect();
    for id in held {
        release(c, id);
    }
}

/// Everything `from` holds goes to `to`, which starts with the one that was being worked on.
pub(super) fn hand_all(c: &mut Change<'_>, from: &str, to: &str) {
    let current = c.state.member(from).and_then(|m| m.task);
    let held: Vec<u32> = c.state.tasks.values().filter(|t| t.holder() == Some(from)).map(|t| t.card.id).collect();
    for t in c.state.tasks.values_mut().filter(|t| t.card.state == TaskState::Planned) {
        for p in t.card.people.iter_mut().filter(|p| *p == from) {
            *p = to.into();
        }
    }
    for id in held {
        let (step, steps) = (c.state.tasks[&id].step.clone(), c.state.tasks[&id].steps.clone());
        release(c, id);
        lease(c, id, to);
        if let Some(t) = c.state.tasks.get_mut(&id) {
            (t.step, t.steps) = (step, steps);
        }
        if current == Some(id) && !c.state.paused {
            begin(c, id, to);
        } else if current == Some(id)
            && let Some(m) = c.state.member_mut(to)
        {
            m.task = Some(id);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The branch of a task

/// What is checked out in the folder of a task, as the host has just seen it. The recorded branch
/// stays; another one is noted beside it, and nobody is asked before something is committed.
pub fn checked_out(c: &mut Change<'_>, id: u32, branch: &str) {
    let Some(t) = c.state.tasks.get_mut(&id) else { return };
    let Some(own) = t.workspace.branch.clone() else { return };
    if branch.is_empty() || t.is_review() || t.is_mirror() {
        return;
    }
    let on = (branch != own).then(|| branch.to_owned());
    if t.workspace.on == on {
        return;
    }
    t.workspace.on.clone_from(&on);
    c.touch(id);
    if !decide::asks_branch(c.state, id) {
        return;
    }
    match on {
        Some(on) => decide::branch(c, id, &on, &own, None),
        None => {
            decide::branch_is_right(c, id);
            if c.state.tasks[&id].card.state == TaskState::NeedsYou {
                go_back_to_work(c, id);
            }
        }
    }
}

/// The host was about to commit or land and found `branch` checked out. Answers whether that has to
/// wait: then the person has the question and nothing may be committed.
pub fn ask_which_branch(c: &mut Change<'_>, id: u32, branch: &str) -> bool {
    checked_out(c, id, branch);
    on_other_branch(c, id)
}

/// Holds the task and asks when its folder is on another branch than its own.
pub(super) fn on_other_branch(c: &mut Change<'_>, id: u32) -> bool {
    let Some(t) = c.state.tasks.get(&id) else { return false };
    let (Some(on), Some(own)) = (t.workspace.on.clone(), t.workspace.branch.clone()) else { return false };
    if t.finds || t.is_aside() || t.is_review() || t.is_mirror() || t.card.state == TaskState::Done {
        return false;
    }
    wait_for_person(c, id);
    decide::branch(c, id, &on, &own, None);
    true
}

/// The person said which branch is right: its own, so that the folder is switched `back`, or the one
/// that is checked out.
pub(super) fn branch_answered(c: &mut Change<'_>, id: u32, back: bool) -> IdeResult<()> {
    let task = get(c.state, id)?;
    c.task = Some(id);
    let (Some(on), Some(own)) = (task.workspace.on.clone(), task.workspace.branch.clone()) else {
        go_back_to_work(c, id);
        return Ok(());
    };
    let now = c.now_ms;
    if back {
        let task = get_mut(c.state, id)?;
        enter(task, TaskState::Building, now);
        set_hold(task, now, Some((HoldReason::Blocked, format!("Its folder goes back to `{own}`."))));
        c.effect(Some(id), EffectKind::SwitchBranch { branch: own });
        c.touch(id);
        return Ok(());
    }
    let no = |why: String| Err(IdeError::invalid(format!("{why} Switch the folder back to `{own}`.")));
    if on == c.state.branch_of(task) || on == c.state.terms(task.repository()).branch {
        return no(format!("`{on}` is the branch work lands on, and nobody works on it directly."));
    }
    let has = |t: &&TaskRecord| {
        t.card.id != id
            && t.card.state != TaskState::Done
            && t.repository() == task.repository()
            && t.workspace.branch.as_ref() == Some(&on)
    };
    if let Some(other) = c.state.tasks.values().find(has) {
        return no(format!("`{on}` is the branch of {}.", super::outside::called(other)));
    }
    if let Some(pr) = task.card.pull_request.as_ref().filter(|p| p.state == PullRequestState::Open) {
        return no(format!("Pull request {} is open from `{own}`.", pr.id));
    }
    // What was tested is on the other branch, so it is not what goes on.
    let old = task
        .candidate()
        .is_some_and(|k| matches!(k.state, CandidateState::Testing | CandidateState::Passed) && k.branch != on);
    let task = get_mut(c.state, id)?;
    (task.workspace.branch, task.workspace.on) = (Some(on.clone()), None);
    if old {
        give_back(c, id, format!("The work goes on on `{on}`. Hand over what is there."));
    }
    go_back_to_work(c, id);
    if old && let Some(message) = c.message.clone() {
        return_to_builder(c, id, &message, format!("Goes on on `{on}`."));
    }
    Ok(())
}

/// The host switched the folder back to its branch.
pub(super) fn switched_back(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let task = get_mut(c.state, id)?;
    task.workspace.on = None;
    let waits = task.lease.is_none() && !task.is_aside() && task.card.state != TaskState::Done;
    c.touch(id);
    decide::branch_is_right(c, id);
    if waits {
        go_back_to_work(c, id);
    }
    Ok(())
}

/// The folder could not be switched back: the person hears why and is asked again.
pub(super) fn not_switched_back(c: &mut Change<'_>, id: u32, why: &str) -> IdeResult<()> {
    let task = get(c.state, id)?;
    let (Some(on), Some(own)) = (task.workspace.on.clone(), task.workspace.branch.clone()) else { return Ok(()) };
    if task.is_aside() || task.card.state == TaskState::Done || task.lease.is_some() {
        return Ok(());
    }
    wait_for_person(c, id);
    decide::branch(c, id, &on, &own, Some(why));
    Ok(())
}

/// The task can't go on before the person has answered.
pub(super) fn wait_for_person(c: &mut Change<'_>, id: u32) {
    release(c, id);
    let now = c.now_ms;
    if let Some(t) = c.state.tasks.get_mut(&id) {
        t.card.hold = None;
        enter(t, TaskState::NeedsYou, now);
    }
    c.touch(id);
}

// ---------------------------------------------------------------------------------------------
// Planned

pub(super) fn new_checks(existing: &[TaskCheck], texts: &[String]) -> Vec<TaskCheck> {
    let mut out: Vec<TaskCheck> = Vec::with_capacity(texts.len());
    let mut next = existing.iter().filter_map(|k| k.id.strip_prefix('c')?.parse::<u32>().ok()).max().unwrap_or(0) + 1;
    for text in texts.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        if out.iter().any(|k| k.text == text) {
            continue;
        }
        if let Some(same) = existing.iter().find(|k| k.text == text) {
            out.push(same.clone());
            continue;
        }
        out.push(TaskCheck {
            id: format!("c{next}"),
            text: text.into(),
            state: CheckState::NotRun,
            note: None,
            expected: None,
            candidate: None,
            proof: Vec::new(),
            from_comment: false,
            test: None,
            untested: None,
            cause: None,
            by: None,
            at_ms: None,
        });
        next += 1;
    }
    out
}

fn lines(list: Vec<String>) -> Vec<String> {
    list.into_iter().map(|l| l.trim().to_owned()).filter(|l| !l.is_empty()).collect()
}

/// The Lead asks for few checks, each something a user can see or do. The person may ask for any.
fn few_checks(c: &Change<'_>, checks: &[String], finds: bool) -> IdeResult<()> {
    let most = if finds { MOST_ANSWERS } else { MOST_CHECKS };
    let asked = checks.iter().filter(|k| !k.trim().is_empty()).count();
    if c.is_person() || asked <= most {
        return Ok(());
    }
    Err(IdeError::invalid(format!(
        "{asked} checks are too many: name at most {most}, each something a user of the product can see or do. What the \
         code has to do inside belongs in the project's own tests."
    )))
}

/// Places the Lead opens to a task have to be inside what it was handed.
fn check_places(c: &Change<'_>, places: &[String]) -> IdeResult<()> {
    if c.is_person() {
        return Ok(());
    }
    for place in places {
        policy::lead_may_grant(c.state, "edit", place)?;
    }
    Ok(())
}

pub(super) fn add(c: &mut Change<'_>, new: NewTask) -> IdeResult<()> {
    put_on_board(c, new, false)
}

/// [`add`] for a task whose words come from a design and not from whoever asks for it.
pub(super) fn add_from_design(c: &mut Change<'_>, new: NewTask) -> IdeResult<()> {
    put_on_board(c, new, true)
}

fn put_on_board(c: &mut Change<'_>, new: NewTask, from_design: bool) -> IdeResult<()> {
    let title = new.title.trim().to_owned();
    if title.is_empty() {
        return Err(IdeError::invalid("A task needs a title"));
    }
    goal::may_add(c, !new.fixes.is_empty())?;
    // One that was set aside does not keep its design from being built, and a feature may have several
    // stories. A sub-task goes by the story it is in.
    let is_part = from_design && new.parent.is_some();
    let other_story = |t: &TaskRecord| from_design && (t.is_aside() || crate::design::builds(c.state, t.card.id));
    let counts =
        |t: &TaskRecord| !is_part && t.card.state != TaskState::Done && !other_story(t) && !quick::is_dropped(t);
    let same = c.state.tasks.values().find(|t| counts(t) && t.card.title.eq_ignore_ascii_case(&title));
    if let Some(same) = same {
        return Err(IdeError::new(
            ErrorKind::AlreadyExists,
            format!("#{} is already called “{title}”. Write in its conversation instead.", same.card.id),
        ));
    }
    for other in new.after.iter().chain(&new.parent) {
        get(c.state, *other)?;
    }
    let from = match &new.from_message {
        None => None,
        Some(id) => Some(c.state.message(id).ok_or_else(|| IdeError::not_found("The message it comes from is gone"))?),
    };
    let from_task = from.and_then(|m| m.task);
    let repository = match new.repository {
        Some(id) if !c.state.knows(Some(&id)) => {
            return Err(IdeError::not_found(format!("The factory knows no repository {id}")));
        }
        Some(id) => elsewhere(Some(&id)).map(str::to_owned),
        None => new.parent.and_then(|p| get(c.state, p).ok()?.card.repository.clone()),
    };
    let mut steps = policy::steps_for(c.state, repository.as_deref(), new.way)?;
    if !steps.checks {
        let has_checks = new.checks.iter().any(|k| !k.trim().is_empty());
        if new.findings || new.parent.is_some() || from_design {
            steps = WorkSteps::default();
        } else if has_checks && c.is_lead() {
            return Err(IdeError::invalid(
                "Tasks here are quick and have no checks. Say with_checks when the person can't judge it by looking.",
            ));
        } else if has_checks {
            steps = WorkSteps::default();
        }
    }
    let may_touch = lines(new.may_touch);
    check_places(c, &may_touch)?;
    if !from_design {
        few_checks(c, &new.checks, new.findings)?;
    }

    let now = c.now_ms;
    let id = c.state.next_task.max(c.state.tasks.keys().max().map_or(1, |m| m + 1));
    c.state.next_task = id + 1;
    let mut task = TaskRecord::new(id, &title, now);
    task.goal = new.goal.trim().into();
    task.card.repository = repository;
    task.card.size = new.size;
    task.card.priority = new.priority;
    task.card.order = c.state.tasks.values().map(|t| t.card.order).max().unwrap_or(0) + 1;
    task.includes = lines(new.includes);
    task.excludes = lines(new.excludes);
    task.checks = new_checks(&[], &new.checks);
    for standing in crate::retro::standing_checks(c.state, &may_touch).into_iter().filter(|_| steps.checks) {
        if !task.checks.iter().any(|k| k.id == standing.id || k.text == standing.text) {
            task.checks.push(standing);
        }
    }
    // What the person wrote is approved by writing it.
    task.checks_locked = c.is_person() && !task.checks.is_empty();
    task.may_touch = may_touch;
    task.finds = new.findings;
    task.person_judges = lines(new.person_judges);
    quick::take_steps(&mut task, steps);
    if let Some(quick) = &mut task.quick {
        quick.by_person = c.is_person();
    }
    let own_wish = task.quick.as_ref().is_some_and(|q| q.by_person);
    c.state.tasks.insert(id, task);
    c.touch(id);
    goal::repairs(c, id, &new.fixes)?;
    // There is more to do than what the person was asked to try.
    if own_wish {
        goal::wished(c);
    } else {
        goal::goes_further(c);
    }
    let by = c.author();
    let message = new.from_message.as_deref();
    for before in &new.after {
        connect(c, id, LinkKind::DependsOn, *before, message, None, &by)?;
    }
    if let Some(parent) = new.parent {
        connect(c, id, LinkKind::Parent, parent, message, None, &by)?;
    }
    if let Some(from_task) = from_task.filter(|t| Some(*t) != new.parent) {
        connect(c, id, LinkKind::DiscoveredDuring, from_task, message, None, &by)?;
    }
    if c.is_lead() && !is_part {
        let why = match from_task {
            Some(t) => format!("It came up in #{t}."),
            None if from_design => "Its design is ready.".into(),
            None => "Part of the plan.".into(),
        };
        let limit = c.state.limits.spend_usd;
        let would_ask = limit.map(|l| format!("Only if it would take the goal past {}.", limits::money(l)));
        let undo = Some(Undo::Added { task: id });
        // It is said where the task came up; its own conversation starts empty.
        let change = decide::did_in(c, from_task, Some(id), &format!("Added #{id} {title}"), &why, would_ask, undo);
        if let Some(m) = c.state.messages.iter_mut().rev().find(|m| m.change.as_ref() == Some(&change)) {
            m.links = vec![id];
        }
        let new = summary(&agreement(get(c.state, id)?));
        decide::shows(c, &change, None, Some(new));
    }
    c.task = Some(id);
    c.made = Some(id.to_string());
    c.next = Some(if steps.checks && c.state.tasks[&id].checks.is_empty() {
        format!("Write the checks of #{id}: it can't start without them.")
    } else {
        format!("#{id} starts when its turn comes and there is room.")
    });
    if c.is_person() && !from_design {
        super::start::ask_for_checks(c, id);
    }
    Ok(())
}

fn agreement(t: &TaskRecord) -> Agreement {
    Agreement {
        title: t.card.title.clone(),
        goal: t.goal.clone(),
        line: t.card.line.clone(),
        size: t.card.size,
        priority: t.card.priority,
        includes: t.includes.clone(),
        excludes: t.excludes.clone(),
        may_touch: t.may_touch.clone(),
        after: t.card.after.clone(),
        checks: t.checks.clone(),
        person_judges: t.person_judges.clone(),
    }
}

pub(super) fn edit(c: &mut Change<'_>, id: u32, revision: u32, change: TaskChange) -> IdeResult<()> {
    let task = get(c.state, id)?;
    if task.card.revision != revision {
        return Err(stale(format!(
            "#{id} has changed since you read it (revision {}, you have {revision}). Read it again.",
            task.card.revision
        )));
    }
    if change.checks.is_some() || change.may_touch.is_some() || change.after.is_some() {
        parts::not_divided(task)?;
    }
    let person = c.is_person();
    if task.card.state == TaskState::Done && !person {
        return Err(IdeError::invalid(format!("#{id} is done. Start a new round or add a task.")));
    }
    if change.checks.is_some() && task.checks_locked && !person {
        return Err(denied("The checks are locked. Only the person can change them: ask with a decision."));
    }
    let brief = change.goal.is_some() || change.includes.is_some() || change.excludes.is_some();
    if brief && task.started_ms.is_some() && !person {
        return Err(denied(format!("#{id} has started. A different outcome is a new task, or the person's decision.")));
    }
    if let Some(places) = &change.may_touch {
        check_places(c, places)?;
    }
    if let Some(checks) = &change.checks {
        few_checks(c, checks, task.finds)?;
    }
    if change.title.as_ref().is_some_and(|t| t.trim().is_empty()) {
        return Err(IdeError::invalid("A task needs a title"));
    }
    let before = agreement(task);
    if let Some(after) = &change.after {
        depend(c, id, after)?;
    }
    let task = get_mut(c.state, id)?;
    let mut what = Vec::new();
    if let Some(title) = change.title {
        task.card.title = title.trim().into();
        what.push("title");
    }
    if let Some(goal) = change.goal {
        task.goal = goal.trim().into();
        what.push("goal");
    }
    if let Some(line) = change.line {
        task.card.line = line.trim().into();
    }
    if let Some(size) = change.size {
        task.card.size = size;
        what.push("size");
    }
    if let Some(priority) = change.priority {
        task.card.priority = priority;
        what.push("priority");
    }
    if let Some(includes) = change.includes {
        task.includes = lines(includes);
        what.push("what is part of it");
    }
    if let Some(excludes) = change.excludes {
        task.excludes = lines(excludes);
        what.push("what is not part of it");
    }
    if let Some(places) = change.may_touch {
        task.may_touch = lines(places);
        what.push("where it may work");
    }
    if change.after.is_some() {
        what.push("what it waits for");
    }
    if let Some(judges) = change.person_judges {
        task.person_judges = lines(judges);
        what.push("what only you can judge");
    }
    if let Some(checks) = change.checks {
        task.checks = new_checks(&task.checks, &checks);
        task.checks_locked = person || task.checks_locked;
        what.push("checks");
        checks_changed(c, id)?;
    }
    c.touch(id);
    c.task = Some(id);
    let after = agreement(get(c.state, id)?);
    if after == before || what.is_empty() {
        return Ok(());
    }
    if c.is_lead() {
        let text = format!("Changed #{id}: {}", listed(&what));
        let (was, is) = rows(&before, &after);
        let undo = Undo::Edited { task: id, before: Box::new(before), after: Box::new(after) };
        let change = decide::did(c, Some(id), &text, "", None, Some(undo));
        decide::shows(c, &change, was, is);
    } else if person && get(c.state, id)?.holder().is_some() {
        // Whoever works on it has to know.
        let holder = get(c.state, id)?.holder().unwrap_or_default().to_owned();
        let message = talk::say(c, Some(id), MessageKind::Change, "You", &format!("Changed {}.", listed(&what)));
        talk::send(c, &message, &holder, Some(&holder), DeliveryState::Queued, None);
    }
    Ok(())
}

fn numbers(tasks: &[u32]) -> String {
    tasks.iter().map(|t| format!("#{t}")).collect::<Vec<_>>().join(", ")
}

/// A card in a few words: "Booking form · Large · 5 checks".
fn summary(a: &Agreement) -> String {
    format!("{} · {:?} · {}", a.title, a.size, digits(a.checks.len(), "check", "checks"))
}

/// What an edit changed about a card, before and after: its summary when that differs, then the
/// other fields, a line each.
fn rows(before: &Agreement, after: &Agreement) -> (Option<String>, Option<String>) {
    let checks = |a: &Agreement, b: &Agreement| {
        let new: Vec<&str> =
            a.checks.iter().map(|k| k.text.as_str()).filter(|t| !b.checks.iter().any(|k| k.text == *t)).collect();
        new.join("; ")
    };
    let fields = |a: &Agreement, b: &Agreement| {
        [
            ("Goal", a.goal.clone()),
            ("Status line", a.line.clone()),
            ("Priority", format!("{:?}", a.priority)),
            ("Part of it", a.includes.join("; ")),
            ("Not part of it", a.excludes.join("; ")),
            ("Works in", a.may_touch.join(", ")),
            ("After", numbers(&a.after)),
            ("Only you can judge", a.person_judges.join("; ")),
            ("Checks", checks(a, b)),
        ]
    };
    let (mut was, mut is) = (Vec::new(), Vec::new());
    if summary(before) != summary(after) {
        was.push(summary(before));
        is.push(summary(after));
    }
    let line = |name: &str, text: &str| format!("{name}: {}", if text.is_empty() { "–" } else { text });
    for ((name, b), (_, a)) in fields(before, after).into_iter().zip(fields(after, before)).filter(|(b, a)| b != a) {
        was.push(line(name, &b));
        is.push(line(name, &a));
    }
    let text = |lines: Vec<String>| (!lines.is_empty()).then(|| lines.join("\n"));
    (text(was), text(is))
}

/// New checks make an earlier pass incomplete: the candidate goes back to a Tester.
fn checks_changed(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let t = get_mut(c.state, id)?;
    // Only one the person wanted tested properly is begun without any.
    if t.started_ms.is_some() && !t.checks.is_empty() && (quick::writes_checks(t) || !t.checks_locked) {
        return quick::checks_written(c, id);
    }
    let open = t.checks.iter().any(|k| k.state != CheckState::Passed);
    let Some(candidate) = t.candidates.last_mut() else { return Ok(()) };
    if open && candidate.state == CandidateState::Passed {
        candidate.state = CandidateState::Testing;
        let now = c.now_ms;
        enter(t, TaskState::Testing, now);
        stop_merge(c, id)?;
        decide::withdraw(c, id, |d| matches!(d.kind, DecisionKind::Result | DecisionKind::PullRequest));
    }
    Ok(())
}

/// Takes back a merge that has not begun.
pub(super) fn stop_merge(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let merge = |k: &EffectKind| matches!(k, EffectKind::Integrate { .. });
    c.drop_pending(Some(id), merge);
    if c.pending(Some(id), merge) {
        return Err(IdeError::unavailable(format!("#{id} is being merged right now. Try again when it is done.")));
    }
    Ok(())
}

/// Takes back a pull request that has not begun to open and a push to it.
pub(super) fn keep_in(c: &mut Change<'_>, id: u32) {
    let goes_out = |k: &EffectKind| matches!(k, EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. });
    c.drop_pending(Some(id), goes_out);
}

/// Puts back what still is as the Lead's edit left it.
pub(super) fn undo_edit(c: &mut Change<'_>, id: u32, before: &Agreement, after: &Agreement) -> IdeResult<()> {
    let task = get_mut(c.state, id)?;
    macro_rules! back {
        ($($slot:expr => $field:ident),* $(,)?) => {
            $(if $slot == after.$field { $slot = before.$field.clone(); })*
        };
    }
    back!(
        task.card.title => title,
        task.goal => goal,
        task.card.line => line,
        task.card.size => size,
        task.card.priority => priority,
        task.includes => includes,
        task.excludes => excludes,
        task.may_touch => may_touch,
        task.person_judges => person_judges,
    );
    if task.checks == after.checks && !task.checks_locked {
        task.checks = before.checks.clone();
    }
    if task.card.after == after.after && before.after != after.after {
        depend(c, id, &before.after)?;
    }
    c.touch(id);
    Ok(())
}

/// The team's planned tasks, in their order. One that is worked on in its parts starts by them.
pub(super) fn planned(state: &State) -> Vec<u32> {
    let mut out: Vec<(u32, u32)> = state
        .tasks
        .values()
        .filter(|t| t.card.state == TaskState::Planned && !t.is_aside() && !t.is_mirror() && !parts::is_parent(t))
        .map(|t| (t.card.order, t.card.id))
        .collect();
    out.sort_unstable();
    out.into_iter().map(|(_, id)| id).collect()
}

pub(super) fn order(c: &mut Change<'_>, tasks: &[u32]) -> IdeResult<()> {
    let before = planned(c.state);
    // The screen shows a parent in Planned too. Its place says nothing: its parts have theirs.
    let divided = |id: &u32| c.state.tasks.get(id).is_some_and(parts::is_parent);
    let tasks: Vec<u32> = tasks.iter().copied().filter(|id| !divided(id)).collect();
    let mut seen = BTreeSet::new();
    for id in &tasks {
        if !before.contains(id) {
            get(c.state, *id)?;
            return Err(stale(format!("#{id} is not in Planned any more. Read the board again.")));
        }
        if !seen.insert(*id) {
            return Err(IdeError::invalid(format!("#{id} is named twice")));
        }
    }
    let after: Vec<u32> = tasks.iter().chain(before.iter().filter(|id| !seen.contains(id))).copied().collect();
    if after == before {
        return Ok(());
    }
    reorder(c, &after);
    if c.is_lead() {
        let moved = after.iter().zip(&before).find(|(a, b)| a != b).map(|(a, _)| *a);
        let what = match moved {
            Some(first) => format!("Changed the order of Planned: #{first} moves up"),
            None => "Changed the order of Planned".into(),
        };
        let (was, is) = (numbers(&before), numbers(&after));
        let id = decide::did(c, None, &what, "", None, Some(Undo::Ordered { before, after }));
        decide::shows(c, &id, Some(was), Some(is));
    }
    Ok(())
}

/// Puts back the order the Lead changed, unless somebody ordered them since.
pub(super) fn undo_order(c: &mut Change<'_>, before: &[u32], after: &[u32]) -> IdeResult<()> {
    let now = planned(c.state);
    let still = |ids: &[u32]| ids.iter().filter(|id| now.contains(id)).copied().collect::<Vec<u32>>();
    let stands = now.iter().filter(|id| after.contains(id)).copied().collect::<Vec<u32>>();
    if stands != still(after) {
        return Err(stale("Planned was put in another order since. Order it as you want it now."));
    }
    let mut order = still(before);
    order.extend(now.iter().filter(|id| !before.contains(id)));
    reorder(c, &order);
    Ok(())
}

pub(super) fn reorder(c: &mut Change<'_>, ids: &[u32]) {
    for (i, id) in ids.iter().enumerate() {
        if let Some(t) = c.state.tasks.get_mut(id)
            && t.card.order != i as u32 + 1
        {
            t.card.order = i as u32 + 1;
            c.tasks.insert(*id);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Links

fn inverse(kind: LinkKind) -> LinkKind {
    match kind {
        LinkKind::Parent => LinkKind::Child,
        LinkKind::Child => LinkKind::Parent,
        LinkKind::DependsOn => LinkKind::Blocks,
        LinkKind::Blocks => LinkKind::DependsOn,
        LinkKind::Duplicate => LinkKind::Duplicate,
        LinkKind::Related | LinkKind::DiscoveredDuring | LinkKind::RegressionOf | LinkKind::PlannedIn => {
            LinkKind::Related
        }
    }
}

/// Whether following `kind` from `from` leads to `to`.
fn leads_to(state: &State, from: u32, kind: LinkKind, to: u32) -> bool {
    let mut open = vec![from];
    let mut seen = BTreeSet::new();
    while let Some(id) = open.pop() {
        if id == to {
            return true;
        }
        if !seen.insert(id) {
            continue;
        }
        if let Some(t) = state.tasks.get(&id) {
            open.extend(t.links.iter().filter(|l| l.kind == kind && !l.removed).filter_map(|l| l.task));
        }
    }
    false
}

/// Links two tasks in both directions under one id.
pub(super) fn connect(
    c: &mut Change<'_>,
    task: u32,
    kind: LinkKind,
    to: u32,
    message: Option<&str>,
    note: Option<String>,
    by: &str,
) -> IdeResult<String> {
    if task == to {
        return Err(IdeError::invalid("A task can't be linked to itself"));
    }
    let title = get(c.state, to)?.card.title.clone();
    let record = get(c.state, task)?;
    if let Some(same) = record.links.iter().find(|l| l.kind == kind && l.task == Some(to) && !l.removed) {
        return Ok(same.id.clone());
    }
    let own_title = record.card.title.clone();
    if matches!(kind, LinkKind::DependsOn | LinkKind::Blocks | LinkKind::Parent | LinkKind::Child)
        && leads_to(c.state, to, kind, task)
    {
        let word = if matches!(kind, LinkKind::DependsOn | LinkKind::Blocks) { "wait for" } else { "belong to" };
        return Err(IdeError::invalid(format!("#{task} and #{to} would {word} each other")));
    }
    let id = talk::new_id();
    let at_ms = c.now_ms;
    let mut put = |owner: u32, kind: LinkKind, other: u32, title: String| {
        if let Some(t) = c.state.tasks.get_mut(&owner) {
            t.links.push(TaskLink {
                id: id.clone(),
                kind,
                task: Some(other),
                title,
                message: message.map(Into::into),
                by: by.into(),
                at_ms,
                note: note.clone(),
                removed: false,
            });
            if kind == LinkKind::DependsOn && !t.card.after.contains(&other) {
                t.card.after.push(other);
            }
        }
        c.tasks.insert(owner);
    };
    put(task, kind, to, title);
    put(to, inverse(kind), task, own_title);
    Ok(id)
}

fn disconnect(c: &mut Change<'_>, link: &str) {
    for t in c.state.tasks.values_mut() {
        for l in t.links.iter_mut().filter(|l| l.id == link && !l.removed) {
            l.removed = true;
            if l.kind == LinkKind::DependsOn {
                t.card.after.retain(|a| Some(*a) != l.task);
            }
            c.tasks.insert(t.card.id);
        }
    }
}

/// Makes `after` exactly what the task waits for.
fn depend(c: &mut Change<'_>, id: u32, after: &[u32]) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let old: Vec<(String, Option<u32>)> = get(c.state, id)?
        .links
        .iter()
        .filter(|l| l.kind == LinkKind::DependsOn && !l.removed)
        .map(|l| (l.id.clone(), l.task))
        .collect();
    for (link, to) in old {
        if !to.is_some_and(|t| after.contains(&t)) {
            disconnect(c, &link);
        }
    }
    let by = c.author();
    for to in after {
        connect(c, id, LinkKind::DependsOn, *to, None, None, &by)?;
    }
    let task = get_mut(c.state, id)?;
    task.card.after.retain(|a| after.contains(a));
    Ok(())
}

pub(super) fn link(
    c: &mut Change<'_>,
    task: u32,
    kind: LinkKind,
    to: u32,
    message: Option<String>,
    note: Option<String>,
) -> IdeResult<()> {
    if let Some(id) = &message
        && c.state.message(id).is_none()
    {
        return Err(IdeError::not_found("The message it comes from is gone"));
    }
    match kind {
        LinkKind::DependsOn => parts::not_divided(get(c.state, task)?)?,
        LinkKind::Blocks => parts::not_divided(get(c.state, to)?)?,
        _ => {}
    }
    let by = c.author();
    let id = connect(c, task, kind, to, message.as_deref(), note, &by)?;
    c.task = Some(task);
    c.made = Some(id);
    Ok(())
}

pub(super) fn unlink(c: &mut Change<'_>, task: u32, link: &str) -> IdeResult<()> {
    if !get(c.state, task)?.links.iter().any(|l| l.id == link) {
        return Err(IdeError::not_found("There is no such link"));
    }
    disconnect(c, link);
    c.task = Some(task);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Starting

/// Why a planned task can't start whoever is free; `None` when it is ready.
pub(super) fn waits(state: &State, task: &TaskRecord) -> Option<(HoldReason, String)> {
    if let Some(waits) = repositories::unplaced(state, task) {
        return Some(waits);
    }
    let undone: Vec<&TaskRecord> = task
        .card
        .after
        .iter()
        .filter_map(|id| state.tasks.get(id))
        .filter(|t| t.card.state != TaskState::Done)
        .collect();
    if let Some(first) = undone.first() {
        let text = match undone.len() {
            _ if task.card.part_of.is_some() => {
                let names: Vec<String> = undone.iter().map(|t| super::outside::called(t)).collect();
                format!("Waits for {}.", listed(&names))
            }
            1 if first.card.state == TaskState::Planned => format!("After #{}.", first.card.id),
            1 => format!("Once #{} is done.", first.card.id),
            _ => format!("After {}.", listed(&undone.iter().map(|t| format!("#{}", t.card.id)).collect::<Vec<_>>())),
        };
        return Some((HoldReason::Dependency, text));
    }
    if let Some(waits) = repository_waits(state, task) {
        return Some(waits);
    }
    if let Some(d) = state.waiting().find(|d| d.blocks.contains(&task.card.id) || d.task == Some(task.card.id)) {
        return Some((HoldReason::Decision, format!("Waits for your answer: {}", d.question)));
    }
    if commits::change_comes(state, task) {
        return Some((HoldReason::Dependency, "Its change is being moved here.".into()));
    }
    if task.work_steps.checks && task.checks.is_empty() {
        return Some((HoldReason::Blocked, "Its checks are not written yet.".into()));
    }
    let at_work = |t: &&TaskRecord| {
        matches!(t.card.state, TaskState::Building | TaskState::Testing)
            && t.card.id != task.card.id
            && !t.is_aside()
            && !t.is_mirror()
            && t.repository() == task.repository()
    };
    // A pattern that starts with a wildcard names a kind of file, not a place.
    let place = |p: &&String| !p.trim_start_matches("./").starts_with('*');
    let shared = state.tasks.values().filter(at_work).find(|t| {
        t.may_touch.iter().filter(place).any(|a| task.may_touch.iter().filter(place).any(|b| policy::overlap(a, b)))
    });
    shared.map(|t| (HoldReason::Dependency, format!("After #{}, which changes the same files.", t.card.id)))
}

/// Why nobody may work in the repository of a task yet.
fn repository_waits(state: &State, task: &TaskRecord) -> Option<(HoldReason, String)> {
    let id = task.repository()?;
    let name = state.repository_name(Some(id));
    match state.repository(Some(id)).map_or(RepositoryWork::Stopped, |r| r.work) {
        RepositoryWork::Works => None,
        RepositoryWork::Asked => Some((HoldReason::Repository, format!("Waits for your answer about {name}."))),
        RepositoryWork::Preparing => Some((HoldReason::Repository, format!("{name} is being prepared."))),
        RepositoryWork::Stopped | RepositoryWork::ReadOnly => {
            Some((HoldReason::Repository, format!("Work in {name} is stopped.")))
        }
    }
}

fn free_member(state: &State, role: Role, task: &TaskRecord) -> (Option<String>, Vec<String>) {
    let mut others = Vec::new();
    // Who tested it before knows what to look at again.
    let before = (role == Role::Tester)
        .then(|| {
            let mut said =
                state.messages.iter().rev().filter(|m| m.task == Some(task.card.id)).map(|m| m.author.as_str());
            said.find(|a| state.member(a).is_some_and(|m| m.role == role))
        })
        .flatten();
    let mut there: Vec<&Member> =
        state.members.iter().filter(|m| m.role == role && m.state != MemberState::Gone).collect();
    // Then whoever worked in the same repository last.
    let knows = |m: &Member| elsewhere(m.repository.as_deref()) == task.repository();
    there.sort_by_key(|m| (Some(m.name.as_str()) != before, !knows(m)));
    for m in there {
        match seat(state, m, Some(task)) {
            // Somebody a planned card is kept for takes that one first.
            Seat::Free if reserved_for(state, &m.name).is_none_or(|r| r == task.card.id) => {
                return (Some(m.name.clone()), others);
            }
            Seat::Free => others.push(format!("{} has something else next", m.label)),
            Seat::Taken(why) => others.push(why),
        }
    }
    (None, others)
}

/// The planned card that waits for this member by name.
fn reserved_for(state: &State, member: &str) -> Option<u32> {
    planned(state).into_iter().find(|id| {
        let t = &state.tasks[id];
        t.card.people.first().map(String::as_str) == Some(member) && waits(state, t).is_none()
    })
}

/// The tasks that take a place in Building.
fn building(state: &State) -> impl Iterator<Item = &TaskRecord> {
    state
        .tasks
        .values()
        .filter(|t| t.card.state == TaskState::Building && !is_held(t) && !t.is_aside() && !t.is_mirror())
        .filter(|t| !parts::is_parent(t))
        // The Committer has it, and it goes back to a Tester.
        .filter(|t| !commits::rebuilding(t))
}

/// Free places in Building on this machine, whichever factory took the others.
fn places_free(state: &State) -> usize {
    (state.limits.builders as usize).saturating_sub(building(state).count() + state.elsewhere.builders as usize)
}

/// Why the task finds no place in Building: the machine is full, or its repository is.
fn no_room(state: &State, task: &TaskRecord) -> Option<(HoldReason, String)> {
    if places_free(state) == 0 {
        let used = building(state).count() as u32 + state.elsewhere.builders;
        return Some(crate::line::all_at_work(Role::Builder, used, state.limits.builders));
    }
    let at = task.repository();
    let most = state.terms(at).builders;
    let there = building(state).filter(|t| t.repository() == at).count() as u32;
    (there >= most).then(|| {
        let text = format!("Waits for a Builder: {there} of {most} in {} are at work.", state.repository_name(at));
        (HoldReason::Capacity, text)
    })
}

/// Whether the task has a place in Building: in its repository and on this machine.
pub(crate) fn room_for(state: &State, task: &TaskRecord) -> bool {
    no_room(state, task).is_none()
}

/// Fills free places from Planned, in the Lead's order.
pub(super) fn refill(c: &mut Change<'_>) {
    for id in planned(c.state) {
        let task = &c.state.tasks[&id];
        if starts_held_for(c.state, task).is_some() || !room_for(c.state, task) || waits(c.state, task).is_some() {
            continue;
        }
        let member = match task.card.people.first().cloned() {
            Some(name) => match c.state.member(&name) {
                Some(m) if m.state != MemberState::Gone => match seat(c.state, m, Some(task)) {
                    Seat::Free => Some(name),
                    Seat::Taken(_) => None,
                },
                _ => free_member(c.state, Role::Builder, task).0,
            },
            None => free_member(c.state, Role::Builder, task).0,
        };
        let Some(member) = member else { continue };
        if review::needs_ticket(c.state, task) {
            // It is looked up or the Lead finds it; meanwhile the others go on.
            review::find_ticket(c, id);
            continue;
        }
        if limits::reserve(c, id).is_err() {
            continue;
        }
        start(c, id, &member);
    }
}

/// Planned → Building.
fn start(c: &mut Change<'_>, id: u32, member: &str) {
    let now = c.now_ms;
    lease(c, id, member);
    let Some(t) = c.state.tasks.get_mut(&id) else { return };
    let first = t.started_ms.is_none();
    t.started_ms.get_or_insert(now);
    t.checks_locked = true;
    t.card.hold = None;
    enter(t, TaskState::Building, now);
    if t.rounds.is_empty() {
        let asked = if t.goal.is_empty() { t.card.title.clone() } else { t.goal.clone() };
        t.rounds.push(new_round(1, now, vec![asked]));
    }
    let finds = t.finds;
    if first {
        learn::give(c, id);
    }
    let text = if first && finds {
        format!("@{member} Please find this out.")
    } else if first {
        format!("@{member} Please build this task.")
    } else {
        format!("@{member} Please go on with this task.")
    };
    let message = talk::say(c, Some(id), MessageKind::Handoff, "Factory", &text);
    talk::deliver(c, &message, member, Some(member), DeliveryState::Queued, None);
    begin(c, id, member);
}

fn new_round(number: u32, now: f64, asked: Vec<String>) -> Round {
    Round {
        number,
        asked_ms: now,
        ready_ms: None,
        asked,
        changed: Vec::new(),
        rechecked: Vec::new(),
        cost_usd: None,
        quick: false,
    }
}

/// Work that came back or waits in a member's hands goes on before anything new starts.
pub(super) fn continue_returned(c: &mut Change<'_>) {
    let mut waiting: Vec<(bool, f64, u32)> = c
        .state
        .tasks
        .values()
        .filter(|t| t.card.state == TaskState::Building && !is_held(t) && !t.is_mirror() && !parts::is_parent(t))
        .filter(|t| !(commits::rebuilding(t) && commits::at_it(c, t)))
        .filter(|t| t.holder().is_none_or(|h| c.state.member(h).is_none_or(|m| m.task != Some(t.card.id))))
        .map(|t| (t.card.priority != TaskPriority::High, t.card.since_ms, t.card.id))
        .collect();
    waiting.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.cmp(&b.2)));
    for (_, _, id) in waiting {
        let task = &c.state.tasks[&id];
        let holder = task.holder().map(str::to_owned);
        match holder.as_deref().and_then(|h| c.state.member(h)) {
            Some(m) if m.state != MemberState::Gone => {
                if m.task.is_none() && m.state != MemberState::NotAnswering {
                    let name = m.name.clone();
                    begin(c, id, &name);
                }
            }
            _ => {
                if let (Some(name), _) = free_member(c.state, Role::Builder, task) {
                    if let Some(gone) = holder {
                        release(c, id);
                        talk::inherit(c, Some(id), &gone, &name);
                    }
                    lease(c, id, &name);
                    begin(c, id, &name);
                }
            }
        }
    }
}

/// Whether the last candidate went back to be repaired, so that the next one is tested here again.
pub fn comes_again(t: &TaskRecord) -> bool {
    let open = !matches!(t.card.state, TaskState::Planned | TaskState::Done) && !t.is_aside();
    open && t.candidate().is_some_and(|k| k.state == CandidateState::Returned)
}

/// A candidate nobody tests yet.
pub(super) fn wants_tester(t: &TaskRecord) -> bool {
    t.card.state == TaskState::Testing
        && !t.is_mirror()
        && t.lease.is_none()
        && !is_held(t)
        && t.candidate().is_some_and(|k| k.state == CandidateState::Testing)
}

/// The open request for a Tester under the newest handover: message, delivery and whom it names.
fn tester_request(state: &State, task: u32) -> Option<(usize, usize, Option<String>)> {
    let (m, message) = state
        .messages
        .iter()
        .enumerate()
        .rev()
        .find(|(_, m)| m.task == Some(task) && m.kind == MessageKind::Handoff)?;
    message.deliveries.iter().enumerate().find_map(|(d, delivery)| {
        if delivery.state != DeliveryState::Queued {
            return None;
        }
        match talk::resolve(state, &delivery.to)? {
            Target::Role(Role::Tester) => Some((m, d, None)),
            Target::Member(name) if state.member(&name)?.role == Role::Tester => Some((m, d, Some(name))),
            _ => None,
        }
    })
}

/// Gives every waiting candidate to a free Tester who did not build it.
pub(super) fn seat_testers(c: &mut Change<'_>) {
    // Checks may have passed just as the Committer was done.
    let moved = c.state.tasks.values().filter(|t| !t.moves_wanted.is_empty() && !t.is_aside() && !commits::at_it(c, t));
    for id in moved.map(|t| t.card.id).collect::<Vec<_>>() {
        conclude_now(c, id);
    }
    parts::let_go(c);
    // What waits for a whole parent may start in this change.
    parts::settle(c);
    let mut waiting: Vec<(bool, f64, u32)> = c
        .state
        .tasks
        .values()
        .filter(|t| wants_tester(t))
        .map(|t| (t.card.priority != TaskPriority::High, t.card.since_ms, t.card.id))
        .collect();
    waiting.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.cmp(&b.2)));
    for (_, _, id) in waiting {
        let task = &c.state.tasks[&id];
        let full = testing_full(c.state, task);
        let request = tester_request(c.state, id);
        let named = request.as_ref().and_then(|(_, _, name)| name.clone());
        // An independent Tester that was asked by name is waited for; one that can't judge this
        // candidate is not.
        let named = named.filter(|n| policy::not_independent(c.state, task, n).is_none());
        let (member, reason) = match &named {
            _ if full => (None, Some("Every place in Testing is taken. The first one free takes it.".to_owned())),
            Some(name) => match c.state.member(name).map(|m| seat(c.state, m, Some(task))) {
                Some(Seat::Free) => (Some(name.clone()), None),
                Some(Seat::Taken(why)) => (None, Some(format!("{why}."))),
                None => (None, None),
            },
            None => {
                let (member, others) = free_member(c.state, Role::Tester, task);
                let reason = match &member {
                    Some(_) => (!others.is_empty()).then(|| format!("{}.", others.join(", "))),
                    None => Some(format!("{} The first one free takes it.", talk::everyone(&others, Role::Tester))),
                };
                (member, reason)
            }
        };
        if let Some((m, d, _)) = request {
            let delivery = &mut c.state.messages[m].deliveries[d];
            if delivery.member != member || delivery.reason != reason {
                delivery.member = member.clone();
                delivery.reason = reason;
                c.tasks.insert(id);
            }
        }
        if let Some(member) = member {
            lease(c, id, &member);
            begin(c, id, &member);
        }
    }
}

/// What the cards that don't move say, and which one is next.
pub(super) fn show_holds(c: &mut Change<'_>) {
    parts::settle(c);
    let now = c.now_ms;
    // With one repository and one factory the columns say it already.
    let shared = c.state.has_others() || c.state.elsewhere.builders > 0;
    let order = planned(c.state);
    let mut next = None;
    let mut holds: Vec<(u32, Option<(HoldReason, String)>)> = Vec::new();
    for id in &order {
        let task = &c.state.tasks[id];
        let hold = waits(c.state, task)
            .or_else(|| review::waits_for_ticket(c.state, task))
            .or_else(|| starts_held_for(c.state, task))
            .or_else(|| limits::fits(c.state, *id))
            .or_else(|| no_room(c.state, task).filter(|_| shared));
        if hold.is_none() && next.is_none() {
            next = Some(*id);
        }
        holds.push((*id, hold));
    }
    // Everything ready is held for one reason: the first of it still is what comes next.
    let next =
        next.or_else(|| holds.iter().find(|(id, _)| waits(c.state, &c.state.tasks[id]).is_none()).map(|(id, _)| *id));
    for t in c.state.tasks.values() {
        if commits::held_back(t) {
            holds.push((t.card.id, commits::waits_for(c.state, t)));
        } else if t.card.state != TaskState::Planned && !is_held(t) && !parts::is_parent(t) {
            let hold =
                wants_tester(t).then(|| (HoldReason::Capacity, "Built. Waits its turn to be tried out.".to_owned()));
            let hold =
                hold.or_else(|| parts::waits_to_land(c.state, t)).or_else(|| limits::waits_in_line(c.state, t.card.id));
            holds.push((t.card.id, hold));
        }
    }
    for (id, hold) in holds {
        let waited = hold
            .as_ref()
            .filter(|(reason, _)| matches!(reason, HoldReason::Memory | HoldReason::Disk | HoldReason::Spend));
        if let Some((_, text)) = waited.filter(|_| next == Some(id)) {
            limits::waited(c.state, now, Some(id), text);
        }
        let Some(t) = c.state.tasks.get_mut(&id) else { continue };
        let before = (t.card.hold.clone(), t.card.next);
        set_hold(t, now, hold);
        t.card.next = next == Some(id);
        if before != (t.card.hold.clone(), t.card.next) {
            c.tasks.insert(id);
        }
    }
    let places = places_free(c.state);
    limits::line_up(c.state, &order, places);
}

/// The numbers and names on every card.
pub(super) fn show_numbers(c: &mut Change<'_>) {
    let seen = c.state.seen_ms;
    let models: Vec<(String, Option<String>)> =
        c.state.members.iter().map(|m| (m.name.clone(), m.model_reason.as_ref().and(m.model.clone()))).collect();
    for t in c.state.tasks.values_mut() {
        let before = t.card.clone();
        let changed = commits::show_pushed(t);
        let sum = |state: CheckState| t.checks.iter().filter(|k| k.state == state).count() as u32;
        let (total, passed, failed) = (t.checks.len() as u32, sum(CheckState::Passed), sum(CheckState::Failed));
        t.card.checks_total = total;
        t.card.checks_passed = passed;
        t.card.checks_failed = failed;
        t.card.candidate = t.candidate().map(|k| k.letter.clone());
        if let Some(holder) = t.holder() {
            let model = models.iter().find(|(m, _)| m == holder).and_then(|(_, m)| m.clone());
            t.card.people = vec![holder.to_owned()];
            t.card.model = model;
        } else if t.card.state != TaskState::Planned && t.card.state != TaskState::Done {
            t.card.people = Vec::new();
            t.card.model = None;
        }
        if commits::with_committer(t) {
            t.card.people = vec![commits::NAME.into()];
            t.card.model = None;
        }
        if t.card.state != TaskState::Planned {
            t.card.next = false;
        }
        t.card.fresh = t.card.state == TaskState::Done && t.done_ms.is_some_and(|d| d > seen);
        if changed || t.card != before {
            c.tasks.insert(t.card.id);
        }
    }
}

pub(super) fn take(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let name = c.author();
    let task = get(c.state, id)?;
    c.task = Some(id);
    if task.holder() == Some(&name) {
        turn_to(c, &name, id);
        return Ok(());
    }
    if let Some(holder) = task.holder() {
        return Err(IdeError::new(ErrorKind::AlreadyExists, format!("{} already has #{id}.", c.state.label(holder))));
    }
    let member = c.state.member(&name).ok_or_else(|| denied("Only a member takes a task."))?;
    if let Seat::Taken(why) = seat(c.state, member, Some(task)) {
        return Err(IdeError::unavailable(format!("{why}.")));
    }
    let tester = member.role == Role::Tester;
    if is_held(task) {
        return Err(IdeError::unavailable(task.card.hold.as_ref().map(|h| h.text.clone()).unwrap_or_default()));
    }
    match task.card.state {
        TaskState::Testing if tester && wants_tester(task) => {
            if c.state.paused {
                return Err(IdeError::unavailable("The factory is paused."));
            }
            place_in_testing(c.state, task)?;
            if let Some((m, d, _)) = tester_request(c.state, id) {
                c.state.messages[m].deliveries[d].member = Some(name.clone());
                c.state.messages[m].deliveries[d].reason = None;
            }
            lease(c, id, &name);
            begin(c, id, &name);
            Ok(())
        }
        TaskState::Planned if !tester => {
            may_start(c.state, id, Some(&name))?;
            limits::reserve(c, id)?;
            start(c, id, &name);
            Ok(())
        }
        _ if tester => Err(IdeError::invalid(format!("#{id} has no candidate that waits for a Tester."))),
        _ => Err(IdeError::invalid(format!("#{id} is not planned."))),
    }
}

/// Whether every place in Testing is taken, on this machine or in the repository of the task.
fn testing_full(state: &State, task: &TaskRecord) -> bool {
    let busy = || state.tasks.values().filter(|t| t.card.state == TaskState::Testing && t.lease.is_some());
    let at = task.repository();
    let there = busy().filter(|t| t.repository() == at).count() as u32;
    busy().count() as u32 + state.elsewhere.testers >= state.limits.testers.max(1)
        || there >= state.terms(at).testers.max(1)
}

fn place_in_testing(state: &State, task: &TaskRecord) -> IdeResult<()> {
    if testing_full(state, task) {
        return Err(IdeError::unavailable("Every place in Testing is taken."));
    }
    Ok(())
}

/// Whether a planned task may start now, for somebody who asks for it by name.
fn may_start(state: &State, id: u32, member: Option<&str>) -> IdeResult<()> {
    let task = get(state, id)?;
    if let Some((_, why)) = waits(state, task).or_else(|| starts_held_for(state, task)) {
        return Err(IdeError::unavailable(why));
    }
    if let Some((_, why)) = no_room(state, task) {
        let shared = state.has_others() || state.elsewhere.builders > 0;
        return Err(IdeError::unavailable(if shared { why } else { "Every place in Building is taken.".into() }));
    }
    let kept_for = task.card.people.first().filter(|p| Some(p.as_str()) != member);
    if let Some(name) = kept_for.filter(|n| state.member(n).is_some_and(|m| m.state != MemberState::Gone)) {
        return Err(IdeError::unavailable(format!("#{id} is kept for {}.", state.label(name))));
    }
    Ok(())
}

pub(super) fn assign(c: &mut Change<'_>, id: u32, member: &str) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let name = match talk::resolve(c.state, member.trim().trim_start_matches('@')) {
        Some(Target::Member(name)) => name,
        Some(Target::Role(role)) => {
            let task = get(c.state, id)?;
            let (free, others) = free_member(c.state, role, task);
            free.ok_or_else(|| IdeError::unavailable(talk::everyone(&others, role)))?
        }
        None => return Err(IdeError::not_found(format!("Nobody is called {member}"))),
    };
    let role = c.state.member(&name).map(|m| m.role).unwrap_or(Role::Builder);
    let task = get(c.state, id)?;
    c.task = Some(id);
    let label = c.state.label(&name);
    // The factory asked the person only because nobody got it going: somebody else may.
    let task = if task.card.state == TaskState::NeedsYou
        && task.card.hold.as_ref().is_some_and(|h| h.reason == HoldReason::FailedRestarts)
    {
        decide::withdraw(c, id, |d| d.kind == DecisionKind::Stuck);
        go_back_to_work(c, id);
        get(c.state, id)?
    } else {
        task
    };
    if task.is_aside() {
        return Err(IdeError::invalid(format!("#{id} is set aside. Take it back first.")));
    }
    if commits::held_back(task) {
        return Err(IdeError::unavailable(format!("#{id} waits for the person's decision.")));
    }
    if commits::rebuilding(task) && commits::at_it(c, task) {
        return Err(IdeError::unavailable(format!("The Committer has #{id}. Then a Tester takes it.")));
    }
    if quick::writes_checks(task) {
        return Err(IdeError::unavailable(format!("Write the checks of #{id} first. It goes on by itself then.")));
    }
    match task.card.state {
        TaskState::Planned => {
            if matches!(role, Role::Lead | Role::Committer | Role::Tester | Role::Reviewer) {
                return Err(IdeError::invalid(format!("{label} does not build. Name a Builder.")));
            }
            let task = get_mut(c.state, id)?;
            task.card.people = vec![name];
            c.touch(id);
            c.next = Some(format!("#{id} is kept for {label} and starts when it can."));
            Ok(())
        }
        TaskState::Building => {
            if matches!(role, Role::Lead | Role::Committer | Role::Tester | Role::Reviewer) {
                return Err(IdeError::invalid(format!("{label} does not build. Name a Builder.")));
            }
            hand_to(c, id, &name)
        }
        TaskState::Testing => {
            if role != Role::Tester {
                return Err(IdeError::invalid(format!("{label} does not test. Name a Tester.")));
            }
            if let Some(why) = policy::not_independent(c.state, task, &name) {
                return Err(denied(format!("{why}, so someone else checks it.")));
            }
            if task.candidate().is_none_or(|k| k.state != CandidateState::Testing) {
                return Err(IdeError::invalid(format!("#{id} has no candidate to test.")));
            }
            if task.holder().is_none() {
                place_in_testing(c.state, task)?;
            }
            hand_to(c, id, &name)
        }
        TaskState::Review => {
            Err(IdeError::unavailable(format!("#{id} waits for its pull request. Comments on it start a new round.")))
        }
        TaskState::NeedsYou => Err(IdeError::unavailable(format!("#{id} waits for the person's decision."))),
        TaskState::Done => Err(IdeError::invalid(format!("#{id} is done. Say what to change to start a new round."))),
    }
}

/// Moves running work to somebody else, with its open requests and without its access.
fn hand_to(c: &mut Change<'_>, id: u32, name: &str) -> IdeResult<()> {
    let now = c.now_ms;
    let label = c.state.label(name);
    let task = get(c.state, id)?;
    if task.holder() == Some(name) && !is_held(task) {
        return Ok(());
    }
    let member = c.state.member(name).ok_or_else(|| IdeError::not_found(format!("Nobody is called {name}")))?;
    let same = task.holder() == Some(name);
    if !same && let Seat::Taken(why) = seat(c.state, member, Some(task)) {
        return Err(IdeError::unavailable(format!("{why}. Name somebody free, or wait.")));
    }
    let before = release(c, id);
    let earlier = before.clone().or_else(|| c.state.tasks[&id].candidate().map(|k| k.by.clone()));
    let task = get_mut(c.state, id)?;
    set_hold(task, now, None);
    lease(c, id, name);
    if let Some(before) = before.filter(|b| b != name) {
        talk::inherit(c, Some(id), &before, name);
    }
    let text = match earlier.filter(|e| e != name) {
        Some(from) => format!("#{id} moved from {} to {label}", c.state.label(&from)),
        None => format!("{label} goes on with #{id}"),
    };
    talk::say(c, Some(id), MessageKind::Change, "Factory", &text);
    if c.state.member(name).is_some_and(|m| m.task.is_none()) {
        begin(c, id, name);
    }
    if c.is_lead() {
        decide::did(c, Some(id), &text, "", None, None);
    }
    Ok(())
}

/// How often the Lead is asked about work that is stuck and doesn't come forward.
const HELP: u32 = 3;

pub(super) fn stuck(c: &mut Change<'_>, id: u32, reason: &str) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let reason = reason.trim();
    if reason.is_empty() {
        return Err(IdeError::invalid("Say what you are stuck on and what you tried"));
    }
    let task = get(c.state, id)?;
    c.task = Some(id);
    if matches!(task.card.state, TaskState::Done | TaskState::Planned) {
        return Err(IdeError::invalid(format!("Nobody works on #{id} now.")));
    }
    if task.is_aside() {
        return Err(IdeError::invalid(format!("#{id} is set aside. Take it back first.")));
    }
    if task.card.state == TaskState::NeedsYou || commits::held_back(task) {
        return Err(IdeError::unavailable(format!("#{id} waits for the person's decision.")));
    }
    let author = c.author();
    let now = c.now_ms;
    if task.quick.is_some() && task.holder() == Some(&author) {
        // Nobody else is on it, so it is the person's to say.
        hold_and_ask(c, id, reason.trim_end_matches('.'));
        c.next = Some("The person has been asked. End your turn.".into());
        return Ok(());
    }
    if c.is_lead() || matches!(c.actor, Actor::Host | Actor::Person) {
        // The Lead could not solve it either: one question to the person.
        release(c, id);
        let task = get_mut(c.state, id)?;
        enter(task, TaskState::NeedsYou, now);
        set_hold(task, now, Some((HoldReason::Blocked, reason.into())));
        decide::stuck(c, Some(id), reason);
        return Ok(());
    }
    if task.holder() != Some(&author) {
        return Err(denied(format!("You don't work on #{id}. Write in its conversation instead.")));
    }
    if task.card.hold.as_ref().is_some_and(|h| h.reason == HoldReason::Blocked && h.text == reason) {
        c.next = Some("The Lead has been asked. Its answer comes in this conversation.".into());
        return Ok(());
    }
    health::note(c.state, now, IncidentKind::Stuck, id, Some(&author), reason);
    let times = c.state.book.stuck.entry(id).or_default();
    *times += 1;
    if *times > HELP {
        // The Lead helped and nothing came of it: another round would only cost more.
        let why = format!("{} is stuck again after the Lead helped {HELP} times: {reason}", c.state.label(&author));
        hold_and_ask(c, id, why.trim_end_matches('.'));
        return Ok(());
    }
    set_hold(get_mut(c.state, id)?, now, Some((HoldReason::Blocked, reason.into())));
    let message = talk::say(c, Some(id), MessageKind::Question, &author, &format!("@Lead I am stuck: {reason}"));
    talk::wrote(c, &message);
    match talk::lead_name(c.state) {
        Some(lead) => {
            talk::send(c, &message, "Lead", Some(&lead), DeliveryState::Queued, None);
        }
        None => decide::stuck(c, Some(id), reason),
    }
    c.message = Some(message);
    c.next = Some("The Lead has been asked. Its answer comes in this conversation.".into());
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Aside and back

/// Sets a task aside. One that is worked on in its parts takes the open ones with it.
pub(super) fn set_aside(c: &mut Change<'_>, id: u32, reason: &str) -> IdeResult<()> {
    let task = get(c.state, id)?;
    if task.is_aside() && task.card.state != TaskState::Done {
        c.task = Some(id);
        if !super::start::is_left(c.state, task) {
            return Ok(());
        }
        // Until now it only waited to be chosen.
        let since = task.card.hold.as_ref().map_or(0.0, |h| h.since_ms);
        for one in parts::went_with(c.state, id, since).into_iter().chain([id]) {
            bring_back(c, one);
        }
    }
    let open = parts::open_parts(c.state, id);
    let with = format!("With {}.", super::outside::called(get(c.state, id)?));
    for part in open {
        put_aside(c, part, &with)?;
    }
    let text = put_aside(c, id, reason)?;
    if c.is_lead() {
        decide::did(c, Some(id), &format!("Set #{id} aside"), &text, None, Some(Undo::Aside { task: id }));
    }
    Ok(())
}

/// Returns why, as its card says it.
pub(super) fn put_aside(c: &mut Change<'_>, id: u32, reason: &str) -> IdeResult<String> {
    let task = get(c.state, id)?;
    c.task = Some(id);
    if task.card.state == TaskState::Done {
        return Err(IdeError::invalid(format!("#{id} is done. Go back to an earlier version instead.")));
    }
    // It would take the question away with it.
    if c.is_lead() && c.state.waiting().any(|d| d.task == Some(id)) {
        return Err(IdeError::invalid(format!(
            "The person has an open question about #{id}. It holds up nothing else, and the work goes on by itself when \
             they answer. Leave it."
        )));
    }
    stop_merge(c, id)?;
    keep_in(c, id);
    release(c, id);
    let now = c.now_ms;
    let text = if reason.trim().is_empty() { "Set aside.".to_owned() } else { reason.trim().to_owned() };
    let task = get_mut(c.state, id)?;
    task.held = task.card.hold.take().filter(|_| task.card.state == TaskState::NeedsYou);
    set_hold(task, now, Some((HoldReason::SetAside, text.clone())));
    if get(c.state, id)?.trial {
        // Without it the goal is not being closed any more.
        c.state.book.closing = None;
    }
    close_requests(c, id, "The task was set aside");
    decide::withdraw(c, id, |_| true);
    limits::settle(c, id, false);
    super::team::usual_model_again(c, id);
    talk::say(
        c,
        Some(id),
        MessageKind::Notice,
        "Factory",
        &(if reason.trim().is_empty() { "Set aside".to_owned() } else { format!("Set aside · {text}") }),
    );
    c.touch(id);
    Ok(text)
}

/// Requests nobody works on any more.
pub(super) fn close_requests(c: &mut Change<'_>, id: u32, why: &str) {
    let now = c.now_ms;
    for d in c.state.messages.iter_mut().filter(|m| m.task == Some(id)).flat_map(|m| &mut m.deliveries) {
        if d.state == DeliveryState::Queued {
            d.state = DeliveryState::NotDelivered;
            d.reason = Some(why.into());
            d.at_ms = now;
        }
    }
}

/// Takes back a task that was set aside, or tries a held one again.
pub(super) fn take_back(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let task = get(c.state, id)?;
    c.task = Some(id);
    if task.is_closed_on_word() {
        return Err(IdeError::invalid(format!("#{id} is done. Reopen it when the person asks.")));
    }
    if quick::is_dropped(task) {
        return Err(IdeError::invalid(format!("#{id} was dropped. Undo that instead.")));
    }
    if !task.is_aside() && !is_held(task) {
        return Ok(());
    }
    if commits::held_back(task) {
        return Err(IdeError::unavailable(format!("#{id} waits for the person's decision.")));
    }
    let reason = task.card.hold.as_ref().map(|h| h.text.clone()).unwrap_or_default();
    let (aside, review) = (task.is_aside(), task.is_review());
    let since = task.card.hold.as_ref().map(|h| h.since_ms).filter(|_| aside);
    let with = since.map(|s| parts::went_with(c.state, id, s)).unwrap_or_default();
    let parent = task.card.part_of.filter(|p| aside && c.state.tasks.get(p).is_some_and(TaskRecord::is_aside));
    if aside && !review {
        goal::taken_back(c);
        bring_back(c, id);
    } else {
        decide::withdraw(c, id, |d| d.kind == DecisionKind::Stuck);
    }
    go_back_to_work(c, id);
    talk::say(c, Some(id), MessageKind::Notice, "Factory", "Taken back");
    for other in with.into_iter().chain(parent) {
        // Its parts come back with it, and a part brings its parent back without the others.
        bring_back(c, other);
        go_back_to_work(c, other);
        talk::say(c, Some(other), MessageKind::Notice, "Factory", "Taken back");
    }
    if c.is_lead() && aside {
        decide::did(c, Some(id), &format!("Took #{id} back"), "", None, Some(Undo::TakenBack { task: id, reason }));
    }
    if c.is_person() && aside {
        super::start::chosen(c, id);
    }
    Ok(())
}

/// A task that was set aside asks again what it asked then.
pub(super) fn bring_back(c: &mut Change<'_>, id: u32) {
    let Some(t) = c.state.tasks.get_mut(&id) else { return };
    let held = t.held.take();
    let Some(aside) = std::mem::replace(&mut t.card.hold, held) else { return };
    decide::ask_what_waited(c, id, aside.since_ms);
}

/// The person wants to see checks of the newest candidate run once more. What is being put right
/// or already is part of the product has nothing to run again.
pub(super) fn run_checks(c: &mut Change<'_>, id: u32, which: &[String]) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let task = get(c.state, id)?;
    c.task = Some(id);
    let candidate =
        task.candidate().ok_or_else(|| IdeError::invalid(format!("Nothing is built for #{id} yet.")))?.clone();
    if let Some(unknown) = which.iter().find(|w| !task.checks.iter().any(|k| k.id == **w)) {
        return Err(IdeError::not_found(format!("#{id} has no check {unknown}")));
    }
    if task.checks.is_empty() {
        return Err(IdeError::invalid(format!("#{id} has no checks to run.")));
    }
    if task.is_aside() {
        return Err(IdeError::invalid(format!("#{id} is set aside. Take it back first.")));
    }
    let asks = |state: &State| state.waiting().any(|d| d.task == Some(id) && d.kind == DecisionKind::Result);
    match (task.card.state, candidate.state) {
        (TaskState::Testing, CandidateState::Testing | CandidateState::Passed) => {}
        (TaskState::NeedsYou, CandidateState::Passed) if asks(c.state) => {}
        (TaskState::NeedsYou | TaskState::Review, _) => {
            return Err(IdeError::invalid(format!("#{id} waits for an answer first.")));
        }
        (_, CandidateState::Returned) => {
            return Err(IdeError::invalid(format!(
                "Candidate {} came back and is being put right. The next one is checked again.",
                candidate.letter
            )));
        }
        _ => return Err(IdeError::invalid(format!("#{id} is not being tested now."))),
    }
    stop_merge(c, id)?;
    decide::withdraw(c, id, |d| d.kind == DecisionKind::Result);

    let (now, by) = (c.now_ms, c.author());
    let task = get_mut(c.state, id)?;
    let mut again = Vec::new();
    for check in task.checks.iter_mut().filter(|k| which.is_empty() || which.contains(&k.id)) {
        check.state = CheckState::NotRun;
        check.note = None;
        check.expected = None;
        check.cause = None;
        check.by = None;
        check.at_ms = None;
        check.candidate = Some(candidate.letter.clone());
        check.proof.clear();
        again.push(format!("- {}", check.text));
    }
    if let Some(k) = task.candidates.last_mut() {
        k.state = CandidateState::Testing;
    }
    task.card.hold = None;
    enter(task, TaskState::Testing, now);
    let holder = task.holder().map(str::to_owned);
    c.state.book.no_fault.remove(&id);

    let text = format!("@Tester Please run this again on candidate {}:\n{}", candidate.letter, again.join("\n"));
    let earlier = tester_request(c.state, id).map(|(m, _, _)| c.state.messages[m].id.clone());
    let message = talk::say(c, Some(id), MessageKind::Handoff, &by, &text);
    match holder {
        Some(holder) => {
            talk::send(c, &message, &holder, Some(&holder), DeliveryState::Queued, None);
        }
        None => {
            // One request for a Tester is enough.
            if let Some(earlier) = earlier {
                close_message(c, &earlier);
            }
            talk::deliver(c, &message, "Tester", None, DeliveryState::Queued, None);
        }
    }
    c.message = Some(message);
    c.touch(id);
    c.next = Some("A Tester runs them again.".into());
    Ok(())
}

/// Puts a task where its last candidate says it belongs, once nothing it asked waits any more.
pub(super) fn go_back_to_work(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    let asks = decide::holds(c.state, id);
    let Some(t) = c.state.tasks.get_mut(&id) else { return };
    if asks && t.card.state == TaskState::NeedsYou && !t.is_review() && !t.is_mirror() {
        return c.touch(id);
    }
    t.card.hold = None;
    t.failed_restarts = 0;
    if t.is_review() {
        return super::reviewing::taken_back(c, id);
    }
    // Jira says where its ticket stands, whatever the team did or didn't do with it.
    if t.is_mirror() {
        return c.touch(id);
    }
    let in_review =
        t.card.pull_request.as_ref().is_some_and(|p| {
            p.state == PullRequestState::Open && t.candidate().is_some_and(|k| k.letter == p.candidate)
        });
    match t.candidate().map(|k| k.state) {
        Some(CandidateState::Testing) => enter(t, TaskState::Testing, now),
        Some(CandidateState::Passed) if in_review => enter(t, TaskState::Review, now),
        Some(CandidateState::Passed) => {
            enter(t, TaskState::Testing, now);
            conclude(c, id);
        }
        _ if t.started_ms.is_none() => enter(t, TaskState::Planned, now),
        _ if t.card.state != TaskState::Planned && t.lease.is_none() => {
            // It had been started, so it goes on before anything new does.
            enter(t, TaskState::Building, now);
        }
        _ => {}
    }
    if let Some(t) = c.state.tasks.get_mut(&id)
        && t.lease.is_none()
        && quick::lacks_checks(t)
    {
        quick::wait_for_checks(t, now);
    }
    c.touch(id);
}

// ---------------------------------------------------------------------------------------------
// Candidates

/// `None` for the first problem with changing these files, else everything is in place.
fn outside(state: &State, id: u32, member: &str, files: &[crate::change::FileChange]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for path in files.iter().flat_map(|f| std::iter::once(&f.path).chain(&f.old_path)) {
        if let Access::Refused(why) = policy::may_write(state, member, id, path)
            && !out.contains(&why)
        {
            out.push(why);
        }
    }
    out
}

/// Whether a user of the product could notice a change of this file. Tests, notes and what the
/// tools keep are not the product.
fn is_product(path: &str) -> bool {
    let lower = path.to_lowercase();
    let mut parts = lower.split('/').peekable();
    let mut name = "";
    while let Some(part) = parts.next() {
        if parts.peek().is_none() {
            name = part;
        } else if part.starts_with('.')
            || matches!(part, "test" | "tests" | "__tests__" | "spec" | "specs" | "e2e" | "docs" | "doc" | "fixtures")
        {
            return false;
        }
    }
    let test = ["_test.", ".test.", ".spec.", "_spec.", ".play."].iter().any(|t| name.contains(t))
        || name.starts_with("test_") && name.ends_with(".py");
    !(test || name.starts_with('.') || name.ends_with(".md"))
}

/// The committed test of each check, as whoever built it says.
fn note_tests(checks: &mut [TaskCheck], tests: Vec<CheckTest>) -> IdeResult<()> {
    let said = |t: Option<String>| t.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty());
    for test in tests {
        let check = checks
            .iter_mut()
            .find(|k| k.id == test.check)
            .ok_or_else(|| IdeError::not_found(format!("The task has no check {}", test.check)))?;
        (check.test, check.untested) = match (said(test.test), said(test.why)) {
            (Some(path), _) => (Some(path), None),
            (None, Some(why)) => (None, Some(why)),
            (None, None) => {
                return Err(IdeError::invalid(format!(
                    "Name the test of check {}, or say why the project can't have one.",
                    test.check
                )));
            }
        };
    }
    Ok(())
}

pub(super) fn handover(
    c: &mut Change<'_>,
    id: u32,
    note: &str,
    tests: Vec<CheckTest>,
    person: Option<String>,
) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let author = c.author();
    let task = get(c.state, id)?;
    c.task = Some(id);
    match task.holder() {
        Some(holder) if holder == author => {}
        Some(holder) => {
            return Err(stale(format!(
                "{} holds #{id} now, so this result is not taken. Your work stays on its branch.",
                c.state.label(holder)
            )));
        }
        None => return Err(stale(format!("You no longer hold #{id}, so this result is not taken."))),
    }
    if task.card.state != TaskState::Building {
        return Err(IdeError::invalid(format!("#{id} is not being built now.")));
    }
    if commits::held_back(task) {
        return Err(IdeError::unavailable(format!("#{id} waits for the person's decision.")));
    }
    if on_other_branch(c, id) {
        // What was made is the question, no candidate.
        c.made = None;
        c.next = Some(
            "Nothing was handed over: the folder is on another branch than the task. The person is asked which one is \
             right. Leave the branch as it is and end your turn."
                .into(),
        );
        return Ok(());
    }
    let task = get(c.state, id)?;
    let facts = c.facts.take().ok_or_else(|| {
        IdeError::unavailable("The factory could not read this task's workspace, so there is no candidate to test.")
    })?;
    if !facts.uncommitted.is_empty() {
        let some: Vec<&String> = facts.uncommitted.iter().take(5).collect();
        return Err(IdeError::invalid(format!(
            "Commit your work first. In no commit yet: {}{}",
            listed(&some),
            if facts.uncommitted.len() > 5 { " and more" } else { "" }
        )));
    }
    let finds = task.finds;
    if finds {
        if !facts.files.is_empty() {
            return Err(IdeError::invalid(format!(
                "#{id} asks for an answer, not for a change, and nothing of it is merged. Take the commits back and say \
                 what you found in the note. If something should change, tell @Lead."
            )));
        }
        if note.trim().is_empty() {
            return Err(IdeError::invalid("Say what you found: the note is the result."));
        }
        if task.findings.as_deref() == Some(note.trim()) {
            return Err(IdeError::invalid("This is the same answer as before."));
        }
    } else if facts.files.is_empty() || facts.commit.is_empty() {
        return Err(IdeError::invalid(format!("Nothing is committed for #{id} yet.")));
    }
    if let Some(last) = task.candidate().filter(|k| !finds && k.commit == facts.commit) {
        return Err(IdeError::invalid(format!("This is still candidate {}. Commit a change first.", last.letter)));
    }
    // What the person took in themselves is part of it.
    let taken = |path: &str| commits::taken_in(task, path, &c.contents);
    let files: Vec<_> = facts.files.iter().filter(|f| !taken(&f.path)).cloned().collect();
    let refused = outside(c.state, id, &author, &files);
    if !refused.is_empty() {
        return Err(denied(format!(
            "The candidate changes files it may not: {}. Undo those changes, or ask for access first.",
            refused.join("; ")
        )));
    }

    let mut checks = task.checks.clone();
    note_tests(&mut checks, tests)?;

    let now = c.now_ms;
    access::record_use(c, id, &author, &facts.files);
    // Who was stuck and hands over found the way alone.
    unblock(c, id, &author);
    release(c, id);
    let task = get_mut(c.state, id)?;
    task.checks = checks;
    // A name would mean nothing to the person.
    task.news = person.map(|p| p.trim().replace('@', "")).filter(|p| !p.is_empty()).or(task.news.take());
    let (name, same_tree) = put_candidate(task, &author, &facts, note, now);
    if let Some(round) = task.rounds.last_mut()
        && !note.trim().is_empty()
    {
        round.changed.push(ChangeLine { what: talk::first_line(note), before: None, after: None });
    }
    if finds {
        task.findings = Some(note.trim().into());
    }
    task.conflict = None;
    let (tests, lacks_checks) = (task.work_steps.test, quick::lacks_checks(task));
    if lacks_checks {
        quick::wait_for_checks(task, now);
    }
    c.state.book.stuck.remove(&id);
    if !tests || lacks_checks {
        built(c, id, &author, note, &name);
        return Ok(());
    }

    // The request goes to the Tester it names, else to one of them.
    let names = talk::mentions(note);
    let is_tester = |n: &Mention| match talk::resolve(c.state, &n.name) {
        Some(Target::Role(role)) => role == Role::Tester,
        Some(Target::Member(m)) => c.state.member(&m).is_some_and(|m| m.role == Role::Tester),
        None => false,
    };
    let (testers, others): (Vec<Mention>, Vec<Mention>) = names.into_iter().partition(is_tester);
    let to = testers.first().map_or_else(|| "Tester".to_owned(), |t| t.name.clone());
    let text = match (testers.is_empty(), note.trim().is_empty()) {
        (true, true) => format!("@Tester Candidate {name} is ready."),
        (true, false) => format!("@Tester {}", note.trim()),
        (false, _) => note.trim().to_owned(),
    };
    let message = talk::say(c, Some(id), MessageKind::Handoff, &author, &text);
    if !note.trim().is_empty() {
        talk::wrote(c, &message);
    }
    talk::deliver(c, &message, &to, None, DeliveryState::Queued, None);
    talk::dispatch(c, &message, Some(id), &others);
    // It answers whatever had asked for this work.
    settle_requests(c, id, &author, &message);
    c.message = Some(message.clone());
    c.made = Some(name.clone());
    c.next = Some(format!("Candidate {name} goes to a Tester. If a check fails, it comes back to you here."));
    let task = get(c.state, id)?;
    if same_tree && !task.checks.is_empty() && task.checks.iter().all(|k| k.state == CheckState::Passed) {
        // Nobody has to look at the same files again.
        close_message(c, &message);
        passed(c, id)?;
    }
    Ok(())
}

/// The hand-over of a task that goes to no Tester, or to none before its checks are written.
fn built(c: &mut Change<'_>, id: u32, author: &str, note: &str, name: &str) {
    let text = if note.trim().is_empty() { format!("Candidate {name} is ready.") } else { note.trim().to_owned() };
    let message = talk::say(c, Some(id), MessageKind::Handoff, author, &text);
    if !note.trim().is_empty() {
        talk::wrote(c, &message);
    }
    settle_requests(c, id, author, &message);
    c.message = Some(message);
    c.made = Some(name.to_owned());
    let tests = c.state.tasks[&id].work_steps.test;
    if tests {
        c.next = Some(format!("Candidate {name} goes to a Tester once its checks are written."));
        return;
    }
    nobody_tests(c, id);
    c.next = Some(match c.state.tasks[&id].card.state {
        TaskState::NeedsYou => {
            "It is built. The person looks at it and decides whether to keep it. End your turn.".into()
        }
        TaskState::Done => "It is built. The task is done.".into(),
        _ => "It is built, and the factory goes on with it. End your turn.".into(),
    });
}

/// The newest candidate is as far as it gets before the person looks at it.
fn nobody_tests(c: &mut Change<'_>, id: u32) {
    if let Some(t) = c.state.tasks.get_mut(&id) {
        t.card.line.clear();
        if let Some(k) = t.candidates.last_mut() {
            k.state = CandidateState::Passed;
        }
    }
    quick::build_passed(c, id);
    conclude(c, id);
}

/// Puts what Git says about the work on the task as its newest candidate, for a Tester. Answers its
/// letter and whether its files are those of the last one.
fn put_candidate(task: &mut TaskRecord, by: &str, facts: &CandidateFacts, note: &str, now: f64) -> (String, bool) {
    let name = letter(task.candidates.len());
    // The same files are the same product: what was shown about them still holds.
    let last = task.candidate().map(|k| k.letter.clone());
    let same_tree =
        !facts.tree.is_empty() && last.as_ref().and_then(|l| task.trees.get(l)).is_some_and(|tree| *tree == facts.tree);
    if !facts.tree.is_empty() {
        task.trees.insert(name.clone(), facts.tree.clone());
    }
    task.visible |= facts.files.iter().any(|f| is_product(&f.path));
    for k in task.candidates.iter_mut().filter(|k| matches!(k.state, CandidateState::Testing | CandidateState::Passed))
    {
        k.state = CandidateState::Replaced;
    }
    let landed = task.landing.as_ref().map(|l| l.candidate.clone());
    for check in &mut task.checks {
        if same_tree && check.state == CheckState::Passed && check.candidate == last {
            check.candidate = Some(name.clone());
            continue;
        }
        // A pass on what is already in the product is kept in sight, so that a Tester can say
        // that this change does not touch it.
        let keep = check.state == CheckState::Passed && landed.is_some() && check.candidate == landed;
        check.state = CheckState::NotRun;
        check.note = None;
        check.expected = None;
        check.cause = None;
        if !keep {
            check.candidate = Some(name.clone());
            check.proof.clear();
            check.by = None;
            check.at_ms = None;
        }
    }
    let round = task.rounds.last().map_or(1, |r| r.number);
    task.candidates.push(Candidate {
        letter: name.clone(),
        round,
        commit: facts.commit.clone(),
        base: facts.base.clone(),
        branch: facts.branch.clone(),
        by: by.into(),
        at_ms: now,
        files: facts.files.len() as u32,
        added: facts.files.iter().map(|f| f.added).sum(),
        removed: facts.files.iter().map(|f| f.removed).sum(),
        state: CandidateState::Testing,
        note: (!note.trim().is_empty()).then(|| talk::first_line(note)),
    });
    task.card.candidate = Some(name.clone());
    if let Some(sheet) = &mut task.sheet {
        sheet.candidate = Some(name.clone());
    }
    task.card.line = commits::checks_run(task);
    enter(task, TaskState::Testing, now);
    (name, same_tree)
}

/// The newest candidate changes once more before anybody goes on with it: whoever tests it stops, and
/// what was asked about it is not asked any more. The Committer has the task meanwhile.
pub(super) fn take_apart(c: &mut Change<'_>, id: u32, line: String) -> IdeResult<()> {
    stop_merge(c, id)?;
    not_going_out(c, id)?;
    decide::withdraw(c, id, |d| matches!(d.kind, DecisionKind::Result | DecisionKind::PullRequest));
    if decide::holds(c.state, id) {
        return Err(IdeError::unavailable(format!("#{id} waits for your answer first.")));
    }
    release(c, id);
    stop_testing(c, id);
    let now = c.now_ms;
    let task = get_mut(c.state, id)?;
    if let Some(k) = task.candidates.last_mut() {
        k.state = CandidateState::Replaced;
    }
    if let Some(step) = &mut task.step {
        step.ended_ms.get_or_insert(now);
    }
    if !task.is_aside() {
        task.card.hold = None;
    }
    task.card.line = line;
    enter(task, TaskState::Building, now);
    c.touch(id);
    Ok(())
}

/// Takes back a pull request that has not begun to open and a push to it, or says that it is too late.
pub(super) fn not_going_out(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    keep_in(c, id);
    if c.pending(Some(id), |k| matches!(k, EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. })) {
        return Err(IdeError::unavailable(format!("#{id} is being pushed right now. Try again when it is done.")));
    }
    Ok(())
}

/// Requests to test a candidate that is not tested any more.
fn stop_testing(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    let tester = |d: &Delivery| match &d.member {
        Some(name) => c.state.member(name).is_some_and(|m| m.role == Role::Tester),
        None => matches!(talk::resolve(c.state, &d.to), Some(Target::Role(Role::Tester))),
    };
    let asked: BTreeSet<String> = c
        .state
        .messages
        .iter()
        .filter(|m| m.task == Some(id) && m.kind == MessageKind::Handoff)
        .flat_map(|m| &m.deliveries)
        .filter(|d| talk::is_open(d.state) && tester(d))
        .map(|d| d.id.clone())
        .collect();
    for d in c.state.messages.iter_mut().flat_map(|m| &mut m.deliveries).filter(|d| asked.contains(&d.id)) {
        d.state = DeliveryState::ForInformation;
        d.reason = None;
        d.at_ms = now;
    }
}

/// The Committer made other commits of the task: they are its next candidate. `more`: it is not done
/// with the task yet.
pub(super) fn recommitted(c: &mut Change<'_>, id: u32, facts: &CandidateFacts, more: bool) -> IdeResult<()> {
    let now = c.now_ms;
    let task = get_mut(c.state, id)?;
    let Some(by) = task.candidate().map(|k| k.by.clone()) else { return Ok(()) };
    let line = task.card.line.clone();
    let (name, _) = put_candidate(task, &by, facts, "", now);
    if more {
        if let Some(k) = task.candidates.last_mut() {
            k.state = CandidateState::Replaced;
        }
        task.card.line = line;
        enter(task, TaskState::Building, now);
        c.touch(id);
        return Ok(());
    }
    if !task.work_steps.test {
        nobody_tests(c, id);
        return Ok(());
    }
    if quick::lacks_checks(task) {
        quick::wait_for_checks(task, now);
        return Ok(());
    }
    ask_tester(c, id, commits::NAME, &format!("@Tester Candidate {name} is ready."));
    Ok(())
}

/// Nothing changes the candidate any more: it goes on where it was taken apart.
pub(super) fn put_together(c: &mut Change<'_>, id: u32) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id).filter(|t| commits::rebuilding(t)) else { return };
    let tests = task.work_steps.test;
    let passed = !tests || !task.checks.is_empty() && task.checks.iter().all(|k| k.state == CheckState::Passed);
    let line = if tests { commits::checks_run(task) } else { String::new() };
    let lacks_checks = quick::lacks_checks(task);
    let Some(k) = task.candidates.last_mut() else { return };
    k.state = if passed { CandidateState::Passed } else { CandidateState::Testing };
    let name = k.letter.clone();
    let open = |p: &PullRequest| p.state == PullRequestState::Open && p.candidate == name;
    if passed && task.card.pull_request.as_ref().is_some_and(open) {
        task.card.line = String::new();
        enter(task, TaskState::Review, now);
        return c.touch(id);
    }
    task.card.line = line;
    enter(task, TaskState::Testing, now);
    c.touch(id);
    if passed {
        conclude_now(c, id);
    } else if lacks_checks {
        go_back_to_work(c, id);
    } else {
        ask_tester(c, id, commits::NAME, &format!("@Tester Candidate {name} is ready."));
    }
}

pub(super) fn ask_tester(c: &mut Change<'_>, id: u32, by: &str, text: &str) {
    let message = talk::say(c, Some(id), MessageKind::Handoff, by, text);
    talk::deliver(c, &message, "Tester", None, DeliveryState::Queued, None);
}

/// Every check had passed while the Committer was still at it: now it goes on.
pub(super) fn conclude_now(c: &mut Change<'_>, id: u32) {
    let out = |k: &EffectKind| {
        matches!(k, EffectKind::Integrate { .. } | EffectKind::OpenPullRequest { .. } | EffectKind::PushUpdate { .. })
    };
    let waits = c.state.tasks.get(&id).is_some_and(|t| {
        t.card.state == TaskState::Testing
            && !t.is_aside()
            && t.candidate().is_some_and(|k| k.state == CandidateState::Passed)
    });
    if waits && !decide::holds(c.state, id) && !c.pending(Some(id), out) {
        conclude(c, id);
    }
}

/// The person let the result go on while the Committer is still at it: it goes on once that is done
/// ([`conclude_now`]).
pub(super) fn waits_for_commits(c: &mut Change<'_>, id: u32) -> bool {
    let now = c.now_ms;
    if !c.state.tasks.get(&id).is_some_and(|t| commits::at_it(c, t)) {
        return false;
    }
    if let Some(t) = c.state.tasks.get_mut(&id) {
        t.card.hold = None;
        enter(t, TaskState::Testing, now);
    }
    c.touch(id);
    true
}

/// Whoever builds the task goes on with what `message` says, or a free Builder does.
pub(super) fn go_on_with(c: &mut Change<'_>, id: u32, message: &str, reason: &str) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id) else { return };
    task.card.hold = None;
    if let Some(step) = &mut task.step {
        step.ended_ms.get_or_insert(now);
    }
    if let Some(lease) = &mut task.lease {
        lease.until_ms = now + LEASE_MS;
    }
    match task.holder().map(str::to_owned) {
        Some(holder) => {
            talk::send(c, message, &holder, Some(&holder), DeliveryState::Queued, None);
        }
        None => return_to_builder(c, id, message, reason.into()),
    }
    c.touch(id);
}

/// Goes on in Building with what `message` says, after a question that stopped it there.
pub(super) fn build_on(c: &mut Change<'_>, id: u32, message: &str) {
    let now = c.now_ms;
    let Some(task) = c.state.tasks.get_mut(&id) else { return };
    task.card.hold = None;
    task.card.line.clear();
    enter(task, TaskState::Building, now);
    c.touch(id);
    return_to_builder(c, id, message, "The person has answered.".into());
}

/// Nobody has to act on this message any more.
fn close_message(c: &mut Change<'_>, message: &str) {
    let now = c.now_ms;
    for d in c.state.message_mut(message).into_iter().flat_map(|m| &mut m.deliveries).filter(|d| talk::is_open(d.state))
    {
        d.state = DeliveryState::ForInformation;
        d.reason = None;
        d.at_ms = now;
    }
}

/// Every check of the newest candidate passed.
fn passed(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    // The attempts count until it has landed: one that passes alone and fails when it is merged
    // is no way forward either.
    let task = get_mut(c.state, id)?;
    if let Some(k) = task.candidates.last_mut() {
        k.state = CandidateState::Passed;
    }
    conclude(c, id);
    c.next = Some(match get(c.state, id)?.card.state {
        TaskState::NeedsYou => "Every check passed. The person decides whether to keep it.".into(),
        TaskState::Done => "Every check passed. The task is done.".into(),
        _ => "Every check passed. The factory merges it.".into(),
    });
    Ok(())
}

/// The work a member was asked for on a task is in: its open requests from the factory, a
/// Tester or a new round are answered by `reply`.
fn settle_requests(c: &mut Change<'_>, id: u32, member: &str, reply: &str) {
    let now = c.now_ms;
    let kinds = [MessageKind::Handoff, MessageKind::Result, MessageKind::Round];
    for m in c.state.messages.iter_mut().filter(|m| m.task == Some(id) && m.id != reply && kinds.contains(&m.kind)) {
        for d in &mut m.deliveries {
            if d.member.as_deref() == Some(member) && talk::is_open(d.state) {
                d.state = DeliveryState::Answered;
                d.answer = Some(reply.into());
                d.at_ms = now;
            }
        }
    }
}

pub(super) fn report(
    c: &mut Change<'_>,
    id: u32,
    candidate: &str,
    results: Vec<CheckResult>,
    note: &str,
    defects: Vec<NewDefect>,
) -> IdeResult<()> {
    let author = c.author();
    let task = get(c.state, id)?;
    c.task = Some(id);
    let current = task.candidate().ok_or_else(|| IdeError::invalid(format!("#{id} has no candidate yet.")))?.clone();
    if current.letter != candidate {
        return Err(stale(format!(
            "Candidate {candidate} of #{id} is replaced by {}. Nothing was recorded; test {} instead.",
            current.letter, current.letter
        )));
    }
    if let Some(why) = policy::not_independent(c.state, task, &author) {
        return Err(denied(format!("{why}, so someone else checks it.")));
    }
    if task.card.state != TaskState::Testing || current.state != CandidateState::Testing {
        return Err(stale(format!("Candidate {candidate} of #{id} is not being tested any more.")));
    }
    if task.holder() != Some(&author) {
        let who = task.holder().map_or_else(|| "Nobody".into(), |h| c.state.label(h));
        return Err(stale(format!("{who} tests #{id} now, so this result is not taken.")));
    }
    if results.is_empty() {
        return Err(IdeError::invalid("A report names the checks and how each ended"));
    }

    // What was shown about the same files under another letter still counts.
    let tree = task.trees.get(candidate);
    let same = |k: &&Candidate| tree.is_some() && task.trees.get(&k.letter) == tree;
    let since = task.candidates.iter().filter(same).map(|k| k.at_ms).fold(current.at_ms, f64::min);

    // Everything is looked at before anything is recorded.
    let landed = task.landing.as_ref().map(|l| l.candidate.clone());
    let mut taken: Vec<(usize, CheckResult, bool)> = Vec::new();
    for mut result in results {
        let at = task
            .checks
            .iter()
            .position(|k| k.id == result.check)
            .ok_or_else(|| IdeError::not_found(format!("#{id} has no check {}", result.check)))?;
        if taken.iter().any(|(i, _, _)| *i == at) {
            return Err(IdeError::invalid(format!("Check {} is reported twice", result.check)));
        }
        let text = &task.checks[at].text;
        let said = |t: Option<String>| t.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty());
        result.note = said(result.note);
        // This computer or the way of testing failed, so nothing is known about the product.
        let unknown = match result.cause {
            Some(FailureCause::Environment) => true,
            Some(FailureCause::Proof) => task.trial,
            _ => false,
        };
        if result.state == CheckState::Failed && unknown {
            result.state = CheckState::NoRunner;
        }
        // Only a failure differs from what was expected.
        result.expected = said(result.expected).filter(|_| result.state == CheckState::Failed);
        result.proof = talk::known_proof(c, result.proof)?;
        for p in &result.proof {
            if c.proof.get(&p.digest).is_some_and(|k| k.at_ms < since) {
                return Err(IdeError::invalid(format!(
                    "“{}” was recorded before candidate {candidate} existed. Run the check on this candidate.",
                    p.title
                )));
            }
        }
        let mut carried = false;
        let line = crate::design::line(c.state, id, &result.check);
        match result.state {
            // The comparison is the recorded run of a design.
            CheckState::Passed if line == Some(Some(0)) => {
                result.note.get_or_insert_with(|| crate::design::MATCHES.into());
            }
            CheckState::Passed if line == Some(None) => {
                return Err(IdeError::invalid(format!(
                    "“{text}” can't pass before it was held beside its design. Call design_compare first."
                )));
            }
            CheckState::Passed if line.is_some() => {
                let open = line.flatten().unwrap_or_default();
                let differ = if open == 1 { "one thing differs".to_owned() } else { format!("{open} things differ") };
                return Err(IdeError::invalid(format!(
                    "“{text}” can't pass: {differ} from its design. Report it failed, or the person says it looks right."
                )));
            }
            // Whether an answer holds is judged, not run, and so is what using the product was like; then
            // the judgement is what is recorded.
            CheckState::Passed if result.proof.is_empty() && task.finds && result.note.is_some() => {}
            CheckState::Passed if result.proof.is_empty() && task.finds => {
                return Err(IdeError::invalid(format!("Say in the note how you know that “{text}” holds.")));
            }
            CheckState::Passed if result.proof.is_empty() => {
                return Err(IdeError::invalid(format!(
                    "“{text}” can't pass without a recorded run. Attach what the factory recorded."
                )));
            }
            CheckState::Failed | CheckState::NoRunner if result.note.is_none() => {
                return Err(IdeError::invalid(format!("Say what went wrong with “{text}”.")));
            }
            CheckState::NotRun if result.note.is_none() => {
                return Err(IdeError::invalid(format!("Say why “{text}” was not run.")));
            }
            CheckState::NotRun => {
                let check = &task.checks[at];
                carried = landed.is_some() && check.candidate == landed && !check.proof.is_empty();
            }
            _ => {}
        }
        taken.push((at, result, carried));
    }

    let judges = task.finds;
    let now = c.now_ms;
    // One cause stops many checks at once: it is noted once.
    let not_run = taken.iter().filter(|(_, r, _)| r.state == CheckState::NoRunner);
    for cause in not_run.filter_map(|(_, r, _)| r.note.as_deref()).collect::<BTreeSet<_>>() {
        health::note(c.state, c.now_ms, IncidentKind::Environment, id, Some(&author), cause);
    }
    let mut elsewhere = Vec::new();
    for d in defects {
        if d.here && !judges {
            // Its own work shows it: one more thing this task has to put right.
            let what = d.what.trim().to_owned();
            if what.is_empty() {
                return Err(IdeError::invalid("Say what a user of the product would run into"));
            }
            let task = get_mut(c.state, id)?;
            let mut all: Vec<String> = task.checks.iter().map(|k| k.text.clone()).collect();
            let text =
                d.expected.clone().map(|e| e.trim().to_owned()).filter(|e| !e.is_empty()).unwrap_or(what.clone());
            all.push(text.clone());
            let kept = std::mem::take(&mut task.checks);
            task.checks = new_checks(&kept, &all);
            if let Some(check) = task.checks.iter_mut().find(|k| k.text == text) {
                check.state = CheckState::Failed;
                check.note = Some(what);
                check.candidate = Some(candidate.into());
                check.by = Some(author.clone());
                check.at_ms = Some(now);
                task.only_test_wrong.remove(&check.id);
            }
        } else {
            let made = goal::defect(c, d.line.as_deref(), &d.what, d.expected.clone(), id)?;
            if d.line.is_some() {
                elsewhere.push(format!("- {made}: {}", d.what.trim()));
            }
        }
    }
    // The trial brings all of them up at its end.
    if !elsewhere.is_empty() && !get(c.state, id)?.trial {
        let text = format!(
            "Testing #{id} showed something wrong outside it, against the goal:\n{}\nThe goal stays open until it is \
             repaired. Add a task with `fixes` unless one that is planned already covers it.",
            elsewhere.join("\n")
        );
        talk::tell_lead(c, Some(id), &text);
    }

    let mut unchecked = BTreeSet::new();
    let mut proof: Vec<Proof> = Vec::new();
    let task = get_mut(c.state, id)?;
    let mut rechecked = Vec::new();
    let mut quick = false;
    for (at, result, carried) in taken {
        let check = &mut task.checks[at];
        if carried {
            // It passed on what is in the product and the Tester says this change can't affect it.
            check.state = CheckState::Passed;
            check.note = result.note;
            quick = true;
            continue;
        }
        if result.state == CheckState::NotRun {
            unchecked.insert(at);
        } else if result.state != CheckState::Running {
            rechecked.push(check.text.clone());
        }
        // Kept with the task: its checks may be reported one by one.
        if result.state == CheckState::Failed && result.cause == Some(FailureCause::Proof) {
            task.only_test_wrong.insert(check.id.clone());
        } else {
            task.only_test_wrong.remove(&check.id);
        }
        check.state = result.state;
        check.note = result.note;
        check.expected = result.expected;
        check.cause = result.cause.filter(|_| result.state != CheckState::Passed);
        check.by = Some(author.clone());
        check.at_ms = Some(now);
        check.candidate = Some(candidate.into());
        for p in &result.proof {
            if !proof.iter().any(|o| o.digest == p.digest && o.moment_ms == p.moment_ms) {
                proof.push(p.clone());
            }
        }
        check.proof = result.proof;
    }
    if let Some(round) = task.rounds.last_mut() {
        round.quick |= quick;
        for text in rechecked {
            if !round.rechecked.contains(&text) {
                round.rechecked.push(text);
            }
        }
    }
    let running = task
        .checks
        .iter()
        .enumerate()
        .any(|(i, k)| k.state == CheckState::Running || k.state == CheckState::NotRun && !unchecked.contains(&i));
    c.touch(id);
    if running {
        if !note.trim().is_empty() {
            let message = say_result(c, id, &author, note, proof);
            talk::wrote(c, &message);
            c.message = Some(message);
        }
        c.next = Some("Recorded. Report the other checks when they have run.".into());
        return Ok(());
    }

    let task = get(c.state, id)?;
    let failed: Vec<String> =
        task.checks.iter().filter(|k| k.state == CheckState::Failed).map(|k| k.text.clone()).collect();
    let no_runner: Vec<String> =
        task.checks.iter().filter(|k| k.state == CheckState::NoRunner).map(|k| k.text.clone()).collect();
    let skipped = task.checks.iter().filter(|k| k.state == CheckState::NotRun).count();
    let total = task.checks.len();
    let passed = task.checks.iter().filter(|k| k.state == CheckState::Passed).count();
    let words = if note.trim().is_empty() {
        format!("{} of {} passed.", number_word(passed, true), number_word(total, false))
    } else {
        note.trim().to_owned()
    };
    let message = say_result(c, id, &author, &words, proof);
    if !note.trim().is_empty() {
        talk::wrote(c, &message);
    }
    settle_requests(c, id, &author, &message);
    c.message = Some(message.clone());
    let task = get(c.state, id)?;
    let product = task.checks.iter().any(|k| k.state == CheckState::Failed && !task.only_test_wrong.contains(&k.id));
    let blocked = !no_runner.is_empty() || skipped > 0;
    // A test that has to be put right comes back with the rest anyway.
    if (task.trial || failed.is_empty()) && blocked && try_once_more(c, id, &author, &message) {
        c.next = Some("A Tester tries what could not be tried once more. Nothing went back to the Builder.".into());
    } else if get(c.state, id)?.trial {
        release(c, id);
        let now = c.now_ms;
        let task = get_mut(c.state, id)?;
        if let Some(k) = task.candidates.last_mut() {
            k.state = if failed.is_empty() { CandidateState::Integrated } else { CandidateState::Returned };
            k.note = (!failed.is_empty()).then(|| listed(&failed));
        }
        enter(task, TaskState::Testing, now);
        task.findings = Some(words.clone());
        let people = people_of(c.state, id);
        finished(c, id, people);
        goal::tried(c, id)?;
        c.next = Some("Recorded. The factory goes on with what you found.".into());
    } else if !failed.is_empty() && !product && no_fault(c, id) {
        release(c, id);
        let what = listed(&failed);
        back_without_fault(c, id, &message, &format!("{TEST_ONLY}{what}"), format!("Only the test is wrong: {what}."));
        c.next = Some("The Builder puts the test right. It does not count as a failed attempt.".into());
    } else if !failed.is_empty() {
        release(c, id);
        send_back(c, id, &message, &failed);
        c.next = Some("Sent back with what failed. The next candidate comes to a Tester again.".into());
    } else if !no_runner.is_empty() || skipped > 0 {
        release(c, id);
        let now = c.now_ms;
        let text = if no_runner.is_empty() {
            format!("{} not checked yet.", count(skipped, "check is", "checks are"))
        } else {
            let why = get(c.state, id)?
                .checks
                .iter()
                .find(|k| k.state == CheckState::NoRunner)
                .and_then(|k| k.note.clone())
                .unwrap_or_default();
            format!("{} can't run here: {why}", count(no_runner.len(), "check", "checks"))
        };
        set_hold(get_mut(c.state, id)?, now, Some((HoldReason::MissingRunner, text.clone())));
        talk::tell_lead(
            c,
            Some(id),
            &format!(
                "{} Give it to a Tester again with board_lead takeBack once it can run, or say how else to prove it. Ask the \
                 person only if the check itself has to change.",
                ended(&text)
            ),
        );
        c.next = Some("The card stays in Testing. The Lead has been told.".into());
    } else {
        release(c, id);
        self::passed(c, id)?;
    }
    Ok(())
}

fn ended(text: &str) -> String {
    format!("{}.", text.trim().trim_end_matches('.'))
}

fn say_result(c: &mut Change<'_>, id: u32, author: &str, text: &str, proof: Vec<Proof>) -> String {
    let message = talk::say(c, Some(id), MessageKind::Result, author, text);
    if let Some(m) = c.state.message_mut(&message) {
        m.proof = proof;
    }
    let names: Vec<Mention> = talk::mentions(text)
        .into_iter()
        // Whoever built it is asked by the return itself.
        .filter(|n| match talk::resolve(c.state, &n.name) {
            Some(Target::Member(m)) => c.state.tasks[&id].candidate().is_none_or(|k| k.by != m),
            Some(Target::Role(role)) => role != Role::Builder,
            None => false,
        })
        .collect();
    talk::dispatch(c, &message, Some(id), &names);
    message
}

/// Whether the task may go round once more for something that was not its product's fault.
fn no_fault(c: &mut Change<'_>, id: u32) -> bool {
    let times = c.state.book.no_fault.entry(id).or_default();
    *times += 1;
    *times <= NO_FAULT
}

/// Something about this computer or the way of testing stood in the way: a Tester tries again, and
/// nobody else is bothered. `false` when that was done often enough.
fn try_once_more(c: &mut Change<'_>, id: u32, tester: &str, message: &str) -> bool {
    if !no_fault(c, id) {
        return false;
    }
    release(c, id);
    let Some(t) = c.state.tasks.get_mut(&id) else { return false };
    let mut open = Vec::new();
    // What failed in the trial stays failed; elsewhere one candidate has one result.
    let again = |k: &&mut TaskCheck| k.state != CheckState::Passed && !(t.trial && k.state == CheckState::Failed);
    for k in t.checks.iter_mut().filter(again) {
        k.state = CheckState::NotRun;
        open.push(format!("- {}{}", k.text, k.note.as_ref().map(|n| format!(" ({n})")).unwrap_or_default()));
    }
    let text = format!(
        "@Tester These could not be tried. Find another way to try them, from a clean start:\n{}",
        open.join("\n")
    );
    let request = talk::say(c, Some(id), MessageKind::Handoff, "Factory", &text);
    if let Some(m) = c.state.message_mut(&request) {
        m.reply_to = Some(message.into());
    }
    // Who knows the task by now goes on with it.
    let to = c.state.member(tester).filter(|m| m.state != MemberState::Gone).map(|m| m.name.clone());
    talk::deliver(c, &request, to.as_deref().unwrap_or("Tester"), None, DeliveryState::Queued, None);
    c.touch(id);
    true
}

/// Back to the Builder although its product did nothing wrong: no attempt counts and nothing is
/// learned from it.
fn back_without_fault(c: &mut Change<'_>, id: u32, message: &str, note: &str, reason: String) {
    let now = c.now_ms;
    let Some(t) = c.state.tasks.get_mut(&id) else { return };
    if let Some(k) = t.candidates.last_mut() {
        k.state = CandidateState::Returned;
        k.note = Some(note.into());
    }
    t.card.line = reason.clone();
    enter(t, TaskState::Building, now);
    c.touch(id);
    return_to_builder(c, id, message, reason);
}

/// Whether a candidate came back for something that was not its product's fault.
pub(crate) fn faultless(note: &str) -> bool {
    note == ASKED || note.starts_with(TEST_ONLY) || note.starts_with(REJOIN)
}

/// The factory's own look at the whole product: straight to a Tester, one check for each line of
/// the goal.
pub(super) fn try_whole(c: &mut Change<'_>, version: u32, commit: String, lines: &[String]) {
    let now = c.now_ms;
    let id = c.state.next_task.max(c.state.tasks.keys().max().map_or(1, |m| m + 1));
    c.state.next_task = id + 1;
    let again = c.state.tasks.values().any(|t| t.trial);
    let title = if again { "Try again what was repaired" } else { "Try the whole product" };
    let mut task = TaskRecord::new(id, &format!("{title} · Version {version}"), now);
    task.goal = format!("Use Version {version} from the start, as the person would, and see whether each line holds.");
    task.card.order = c.state.tasks.values().map(|t| t.card.order).max().unwrap_or(0) + 1;
    task.card.size = TaskSize::Medium;
    task.checks = new_checks(&[], lines);
    task.checks_locked = true;
    task.finds = true;
    task.trial = true;
    task.started_ms = Some(now);
    task.rounds.push(new_round(1, now, vec![task.goal.clone()]));
    task.candidates.push(Candidate {
        letter: "A".into(),
        round: 1,
        commit: commit.clone(),
        base: commit,
        branch: c.state.delegation.branch.clone(),
        by: "Factory".into(),
        at_ms: now,
        files: 0,
        added: 0,
        removed: 0,
        state: CandidateState::Testing,
        note: None,
    });
    enter(&mut task, TaskState::Testing, now);
    c.state.tasks.insert(id, task);
    // Room is a matter of building; what is spent is counted all the same.
    let _ = limits::reserve(c, id);
    let text = format!("@Tester Please try the whole product as it is at Version {version}.");
    let message = talk::say(c, Some(id), MessageKind::Handoff, "Factory", &text);
    talk::deliver(c, &message, "Tester", None, DeliveryState::Queued, None);
    c.touch(id);
}

/// Back to Building with the names of what failed. The second time in a row the Lead looks first.
fn send_back(c: &mut Change<'_>, id: u32, message: &str, failed: &[String]) {
    let now = c.now_ms;
    let Some(t) = c.state.tasks.get_mut(&id) else { return };
    t.card.returns += 1;
    t.attempts += 1;
    let attempts = t.attempts;
    let what = listed(failed);
    if let Some(k) = t.candidates.last_mut() {
        k.state = CandidateState::Returned;
        k.note = Some(what.clone());
    }
    t.card.line = format!("Putting right what went wrong: {what}");
    enter(t, TaskState::Building, now);
    c.touch(id);
    learn::came_back(c, id);
    let again = MAX_TRIES + 1;
    if attempts >= again {
        // The Lead changed the approach once and it failed again.
        let why = format!("I tried it {} times and it still goes wrong: {what}", number_word(attempts as usize, false));
        let Some(t) = c.state.tasks.get_mut(&id) else { return };
        enter(t, TaskState::NeedsYou, now);
        set_hold(t, now, Some((HoldReason::Blocked, why.clone())));
        decide::stuck(c, Some(id), &why);
        return;
    }
    if attempts == 2 {
        let why = "Two tries did not work. Looking for another way.";
        if let Some(lead) = talk::lead_name(c.state) {
            if let Some(t) = c.state.tasks.get_mut(&id) {
                set_hold(t, now, Some((HoldReason::Blocked, why.into())));
            }
            let text = format!(
                "@Lead Two attempts at #{id} failed, the last one on: {what}. Read what \
                 failed with board_proof. Answer this message with a different way to do it and the work goes on with that, \
                 or give it to somebody else with board_assign."
            );
            let notice = talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
            talk::send(c, &notice, "Lead", Some(&lead), DeliveryState::Queued, None);
            return;
        }
    }
    return_to_builder(c, id, message, format!("Failed: {what}."));
}

/// Work goes back to whoever built it, or to a free Builder when they are gone.
fn return_to_builder(c: &mut Change<'_>, id: u32, message: &str, text: String) {
    if decide::holds(c.state, id) {
        // It goes on with this once the person has answered.
        talk::deliver(c, message, "Builder", None, DeliveryState::Queued, Some(text));
        return wait_for_person(c, id);
    }
    let Some(task) = c.state.tasks.get(&id) else { return };
    let last = || task.quick.as_ref().and_then(|_| last_builder(c.state, id));
    let by = task.candidate().map(|k| k.by.clone()).or_else(last);
    let builder = by.as_deref().and_then(|b| match talk::resolve(c.state, b)? {
        Target::Member(name) => Some(name),
        Target::Role(_) => None,
    });
    let builder = builder
        .filter(|b| c.state.member(b).is_some_and(|m| m.state != MemberState::NotAnswering))
        .or_else(|| free_member(c.state, Role::Builder, task).0);
    let Some(builder) = builder else {
        // `continue_returned` gives it to the first Builder that is free.
        talk::deliver(c, message, "Builder", None, DeliveryState::Queued, Some(text));
        return;
    };
    lease(c, id, &builder);
    let busy = c.state.member(&builder).and_then(|m| m.task).filter(|t| *t != id);
    let reason = match busy {
        Some(other) => format!("{text} {} finishes a step on #{other} first.", c.state.label(&builder)),
        None => text,
    };
    let delivery = talk::deliver(c, message, &builder, Some(&builder), DeliveryState::Queued, Some(reason));
    if busy.is_some() {
        talk::wake(c, &builder, &delivery);
    } else if !c.state.paused {
        begin(c, id, &builder);
    }
}

/// Who was asked to build it last, where nothing was handed over yet.
fn last_builder(state: &State, id: u32) -> Option<String> {
    let builds = |name: &&String| state.member(name).is_some_and(|m| m.role == Role::Builder);
    let asked = state.messages.iter().rev().filter(|m| m.task == Some(id)).flat_map(|m| &m.deliveries);
    asked.filter_map(|d| d.member.as_ref()).find(builds).cloned()
}

/// Every check passed: the person judges what no check can, everything else lands.
fn conclude(c: &mut Change<'_>, id: u32) {
    let Some(t) = c.state.tasks.get(&id) else { return };
    if commits::at_it(c, t) {
        // It goes on with the commits as they are then ([`conclude_now`]).
        return;
    }
    let Some(candidate) = t.candidate().cloned() else { return };
    if on_other_branch(c, id) {
        return;
    }
    let Some(t) = c.state.tasks.get(&id) else { return };
    if review::goes_out(c.state, t) {
        review::conclude(c, id, &candidate.letter);
        return;
    }
    let kept = decide::kept(c.state, id, &candidate.letter);
    if !kept && goal::asks_first(c.state, t) {
        let now = c.now_ms;
        if let Some(t) = c.state.tasks.get_mut(&id) {
            enter(t, TaskState::NeedsYou, now);
        }
        decide::result(c, id, &candidate.letter);
        c.touch(id);
        return;
    }
    integrate(c, id, &candidate.letter);
}

fn integrate(c: &mut Change<'_>, id: u32, candidate: &str) {
    let now = c.now_ms;
    if c.state.tasks.get(&id).is_some_and(|t| t.finds) {
        // There is nothing to merge: the answer is the result.
        if let Some(k) = c.state.tasks.get_mut(&id).and_then(|t| t.candidates.last_mut()) {
            k.state = CandidateState::Integrated;
        }
        let people = people_of(c.state, id);
        finished(c, id, people);
        return;
    }
    if on_other_branch(c, id) {
        return;
    }
    let waits = c.state.tasks.get(&id).is_some_and(|t| parts::held_back(c.state, t).is_some());
    if let Some(t) = c.state.tasks.get_mut(&id) {
        enter(t, TaskState::Testing, now);
    }
    if waits {
        // It goes on once the others are as far ([`parts::let_go`]).
        return c.touch(id);
    }
    if !c.pending(Some(id), |k| matches!(k, EffectKind::Integrate { candidate: other } if other == candidate)) {
        c.effect(Some(id), EffectKind::Integrate { candidate: candidate.into() });
    }
    c.touch(id);
}

pub(super) fn land(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let task = get(c.state, id)?;
    c.task = Some(id);
    if review::goes_out(c.state, task) {
        return Err(denied(format!(
            "In this project work lands through its pull request. #{id} gets one when the person agrees."
        )));
    }
    if task.is_closed_on_word() {
        return Err(IdeError::invalid(format!("#{id} is done. Reopen it when the person asks.")));
    }
    let passed = task.candidate().filter(|k| k.state == CandidateState::Passed).map(|k| k.letter.clone());
    let Some(candidate) = passed else {
        return Err(IdeError::invalid(format!("#{id} has no candidate that passed every check.")));
    };
    if task.is_aside() {
        return Err(IdeError::invalid(format!("#{id} is set aside.")));
    }
    if commits::at_it(c, task) {
        return Err(IdeError::unavailable(format!("The Committer has #{id} right now. Try again when it is done.")));
    }
    if let Some((_, why)) = parts::held_back(c.state, task) {
        return Err(IdeError::unavailable(why));
    }
    // A file that could go either way stays out until they answer, and holds nothing up.
    let waits = c.state.waiting().any(|d| d.task == Some(id) && !(commits::is_question(d) && d.blocks.is_empty()));
    let judged = decide::kept(c.state, id, &candidate);
    if waits || goal::asks_first(c.state, task) && !judged {
        return Err(denied(format!("#{id} waits for the person's answer. Nobody else can keep it.")));
    }
    if let Some(t) = c.state.tasks.get_mut(&id) {
        t.card.hold = None;
    }
    integrate(c, id, &candidate);
    Ok(())
}

/// The person chose to keep a result.
pub(super) fn keep(c: &mut Change<'_>, id: u32, candidate: &str) -> IdeResult<()> {
    let task = get(c.state, id)?;
    if task.candidate().is_none_or(|k| k.letter != candidate || k.state != CandidateState::Passed) {
        return Err(stale(format!("Candidate {candidate} of #{id} is not the newest one any more.")));
    }
    // Something else it asked still waits; it lands after that.
    if !decide::holds(c.state, id) && !waits_for_commits(c, id) {
        integrate(c, id, candidate);
    }
    Ok(())
}

/// What a merge says about the tests themselves: they passed, and there may be less of them.
fn after_landing(before: Option<u32>, landing: &Landing) -> String {
    let mut out = Vec::new();
    match (before, landing.suite_total) {
        (Some(old), Some(new)) if new < old => out.push(format!(
            "{new} tests ran after this, and {old} before it. If tests were not meant to go, add a task that brings them back."
        )),
        (Some(old), None) => out.push(format!(
            "No tests were counted after this, and {old} before it. Look at what happened to the project's tests."
        )),
        _ => {}
    }
    for line in &landing.unsteady {
        out.push(format!(
            "`{line}` failed and then passed on the same result. A test that can't be relied on hides real faults: consider \
             a task that makes it steady."
        ));
    }
    for Unchecked { what, why } in &landing.unchecked {
        let why = why.trim_end_matches('.');
        out.push(format!(
            "“{what}” was not checked after the merge, so nothing says that it still holds: {why}. Have it checked another \
             way, or add a task that makes it possible."
        ));
    }
    out.join("\n")
}

pub(super) fn landed(c: &mut Change<'_>, id: u32, candidate: &str, mut landing: Landing) -> IdeResult<()> {
    let task = get(c.state, id)?;
    let known = |v: &Version| v.task == Some(id) && v.commit == landing.commit;
    if task.landing.as_ref().is_some_and(|l| l.commit == landing.commit) || c.state.versions.iter().any(known) {
        return Ok(());
    }
    // The branch has moved, whatever happened to the card meanwhile: the version is recorded.
    let after = task.card.after.clone();
    let title = task.card.title.clone();
    let repository = task.card.repository.clone();
    let people = people_of(c.state, id);
    let number = version_number(c.state, &landing.commit);
    let task = get(c.state, id)?;
    landing.version = number;
    landing.candidate = candidate.into();
    let newest = task.candidate().is_some_and(|k| k.letter == candidate);
    let needs: Vec<u32> = c
        .state
        .versions
        .iter()
        .filter(|v| v.repository == repository && v.task.is_some_and(|t| after.contains(&t) || t == id))
        .map(|v| v.number)
        .collect();
    for v in &mut c.state.versions {
        if needs.contains(&v.number) && !v.needed_by.contains(&number) {
            v.needed_by.push(number);
        }
    }
    add_version(
        c.state,
        Version {
            number,
            task: Some(id),
            title,
            commit: landing.commit.clone(),
            at_ms: landing.at_ms,
            current: true,
            playable: landing.recovery_kept,
            restores: None,
            needed_by: Vec::new(),
            repository: repository.clone(),
        },
    );
    let branch = landing.branch.clone();
    let there = c.state.tasks.values().filter(|t| t.card.repository == repository);
    let before = there.filter_map(|t| t.landing.as_ref()).max_by_key(|l| l.version);
    let before = before.and_then(|l| l.suite_total);
    let landed = landing.clone();
    let task = get_mut(c.state, id)?;
    if let Some(k) = task.candidates.iter_mut().find(|k| k.letter == candidate) {
        k.state = CandidateState::Integrated;
    }
    task.landing = Some(landing);
    task.card.version = Some(number);
    let text = match &task.card.pull_request {
        Some(pr) => format!("Merged into {branch} by pull request {} · Version {number}", pr.id),
        None => format!("Integrated on {branch} · Version {number}"),
    };
    talk::say(c, Some(id), MessageKind::Landed, "Factory", &text);
    // A pull request is merged elsewhere, where nobody here counts the tests.
    let elsewhere = get(c.state, id)?.card.pull_request.is_some();
    let news = if elsewhere { String::new() } else { after_landing(before, &landed) };
    if !news.is_empty() && get(c.state, id)?.quick.is_some() {
        // Not worth waking it for.
        let message = talk::say(c, Some(id), MessageKind::Notice, "Factory", &news);
        if let Some(lead) = talk::lead_name(c.state) {
            talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
        }
    } else if !news.is_empty() {
        talk::tell_lead(c, Some(id), &news);
    }
    goal::landed(c, id);
    if !newest {
        // A new round had begun while it was merged; that one goes on.
        return Ok(());
    }
    // An accepted answer closes its thread.
    for m in c.state.messages.iter_mut().filter(|m| m.task == Some(id)) {
        if let Some(pin) = &mut m.pin {
            pin.state = PinState::Resolved;
            pin.version.get_or_insert(number);
        }
    }
    finished(c, id, people);
    // After a pull request the cleanup does that ([`super::review::seen`]).
    if !elsewhere {
        c.effect(Some(id), EffectKind::ForgetBranch);
    }
    let task = get(c.state, id)?;
    let news = match &task.news {
        Some(news) => format!("{news} That is Version {number}."),
        None => format!("“{}” is done and part of the product now. That is Version {number}.", task.card.title),
    };
    talk::news(c, Some(id), &format!("Version {number}"), &news);
    Ok(())
}

/// Everyone who built or tested a task.
pub(super) fn people_of(state: &State, id: u32) -> Vec<String> {
    let mut people: Vec<String> = Vec::new();
    let built = state.tasks.get(&id).into_iter().flat_map(|t| t.candidates.iter().map(|k| k.by.clone()));
    for name in built.chain(testers_of(state, id)) {
        if !people.contains(&name) {
            people.push(name);
        }
    }
    people
}

/// The work on a task is over and its result stands.
fn finished(c: &mut Change<'_>, id: u32, people: Vec<String>) {
    let now = c.now_ms;
    release(c, id);
    limits::settle(c, id, true);
    learn::from_returns(c, id);
    goal::repaired(c, id);
    c.state.book.trouble.remove(&id);
    c.state.book.stuck.remove(&id);
    c.state.book.no_fault.remove(&id);
    let Some(task) = c.state.tasks.get_mut(&id) else { return };
    enter(task, TaskState::Done, now);
    task.attempts = 0;
    task.done_ms = Some(now);
    // What was closed on the person's word and then landed after all is proven now.
    task.card.closed = None;
    task.closed_from = None;
    task.card.hold = None;
    task.card.people = people;
    task.card.line = String::new();
    task.conflict = None;
    if let Some(quick) = &mut task.quick {
        quick.suite = None;
    }
    commits::over(task);
    let before: f64 = task.rounds.iter().rev().skip(1).filter_map(|r| r.cost_usd).sum();
    let spent = task.card.cost_usd;
    if let Some(round) = task.rounds.last_mut() {
        round.ready_ms = Some(now);
        round.cost_usd = spent.map(|s| (s - before).max(0.0));
    }
    close_requests(c, id, "The task is done");
    super::team::usual_model_again(c, id);
    access::end_task(c, id);
    // Whether to publish what is done is still theirs to say.
    decide::withdraw(c, id, |d| d.kind != DecisionKind::Publish);
    c.touch(id);
    goal::look_back(c, false);
}

fn testers_of(state: &State, id: u32) -> Vec<String> {
    state
        .messages
        .iter()
        .filter(|m| m.task == Some(id) && m.kind == MessageKind::Result)
        .filter(|m| state.member(&m.author).is_some_and(|m| m.role == Role::Tester))
        .map(|m| m.author.clone())
        .collect()
}

/// The merged result failed its checks, or could not be made: nothing landed. `conflict`: the files
/// that something else changed meanwhile.
pub(super) fn rejected(
    c: &mut Change<'_>,
    id: u32,
    candidate: &str,
    reason: &str,
    proof: Vec<Proof>,
    conflict: Option<Vec<String>>,
    failure: quick::Failure,
) -> IdeResult<()> {
    let task = get(c.state, id)?;
    let current = task.candidate().is_some_and(|k| k.letter == candidate && k.state == CandidateState::Passed);
    if !current || task.is_aside() {
        return Ok(());
    }
    let text = if conflict.is_some() {
        format!("It works, and something that landed meanwhile has to be joined with it: {reason}")
    } else if reason.starts_with(HOLDS_SECRET) {
        reason.to_owned()
    } else {
        format!("It worked alone and failed together with the rest of the product: {reason}")
    };
    let message = talk::say(c, Some(id), MessageKind::Result, "Factory", &text);
    let lines = proof.first().cloned();
    if let Some(m) = c.state.message_mut(&message) {
        m.proof.clone_from(&proof);
    }
    let reason = reason.trim().trim_end_matches('.').to_owned();
    if let Some(quick) = &mut get_mut(c.state, id)?.quick {
        quick.suite = None;
        if conflict.is_none() {
            return quick::not_landed(c, id, candidate, &reason, proof, failure);
        }
    }
    let Some(files) = conflict else {
        send_back(c, id, &message, &[reason]);
        return Ok(());
    };
    let (branch, at_ms) = (c.state.branch_of(get(c.state, id)?), c.now_ms);
    get_mut(c.state, id)?.conflict = Some(MergeConflict { branch, files, at_ms, proof: lines, with_person: false });
    let note = format!("{REJOIN}{reason}");
    if no_fault(c, id) {
        back_without_fault(c, id, &message, &note, JOINING.into());
        return Ok(());
    }
    // The Builder brought them together before and the branch moved on again.
    give_back(c, id, note);
    ask_to_merge(c, id);
    Ok(())
}

fn give_back(c: &mut Change<'_>, id: u32, note: String) {
    if let Some(k) = c.state.tasks.get_mut(&id).and_then(|t| t.candidates.last_mut()) {
        k.state = CandidateState::Returned;
        k.note = Some(note);
    }
}

/// The task's line while its Builder joins it with the branch.
const JOINING: &str = "Bringing it together with what landed.";

fn ask_to_merge(c: &mut Change<'_>, id: u32) {
    wait_for_person(c, id);
    if let Some(conflict) = c.state.tasks.get_mut(&id).and_then(|t| t.conflict.as_mut()) {
        conflict.with_person = true;
        let conflict = conflict.clone();
        decide::merge(c, id, &conflict);
    }
}

/// The person brings the task together with its branch: the Builder stops and waits for them.
pub(super) fn take_merge(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let task = get(c.state, id)?;
    c.task = Some(id);
    let Some(conflict) = &task.conflict else {
        return Err(IdeError::invalid(format!("#{id} has nothing to merge by hand.")));
    };
    if !conflict.with_person {
        if task.is_aside() || task.card.state != TaskState::Building {
            return Err(IdeError::invalid(format!("#{id} is not being built now.")));
        }
        ask_to_merge(c, id);
    }
    decide::merge_opened(c, id);
    Ok(())
}

/// Who brings a task together with its branch, and which of the lines both changed stay.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Merge {
    ByPerson,
    ByBuilder,
    KeepBranch,
    KeepTask,
}

/// The person answered who merges. Either way the Builder has it next: what comes out of a merge is
/// checked again like any other work.
pub(super) fn merge_answered(c: &mut Change<'_>, id: u32, how: Merge, note: Option<&str>) -> IdeResult<()> {
    let now = c.now_ms;
    let merged = how == Merge::ByPerson;
    c.state.book.no_fault.remove(&id);
    let task = get_mut(c.state, id)?;
    let Some(conflict) = task.conflict.as_mut() else {
        go_back_to_work(c, id);
        return Ok(());
    };
    conflict.with_person = false;
    let (branch, files) = (conflict.branch.clone(), listed(&conflict.files));
    task.card.hold = None;
    task.card.line = if merged { "Checking what you merged.".into() } else { JOINING.into() };
    enter(task, TaskState::Building, now);
    let place = if files.is_empty() { String::new() } else { format!(" The lines are in {files}.") };
    let mut text = if merged {
        format!(
            "@Builder The person brought {branch} and #{id} together in its worktree. Commit what is not committed yet, see \
             that both still do what they should, and hand it over again.{place}"
        )
    } else {
        format!(
            "@Builder {branch} changed the same lines as #{id}. Merge {branch} into your branch, solve it there and hand \
             it over again.{place}"
        )
    };
    match how {
        Merge::KeepBranch => text.push_str(&format!(" Where both changed the same lines, keep what {branch} has.")),
        Merge::KeepTask => text.push_str(&format!(" Where both changed the same lines, keep what #{id} has.")),
        Merge::ByPerson | Merge::ByBuilder => {}
    }
    if let Some(note) = note {
        text.push_str(&format!("\nThe person says: {note}"));
    }
    let message = talk::say(c, Some(id), MessageKind::Notice, "Factory", &text);
    return_to_builder(c, id, &message, if merged { "Merged by the person.".into() } else { JOINING.into() });
    c.touch(id);
    Ok(())
}

/// The pull request can't be merged as it is: the Builder joins it with the target, in a round of
/// its own. When that was the last round already, the person is asked.
pub(super) fn review_conflicts(c: &mut Change<'_>, id: u32, target: &str, number: u32) -> IdeResult<()> {
    let asked = format!("Bring it together with {target}");
    let at_ms = c.now_ms;
    let conflict = MergeConflict { branch: target.into(), files: Vec::new(), at_ms, proof: None, with_person: false };
    if get(c.state, id)?.rounds.last().is_some_and(|r| r.asked == [asked.as_str()]) {
        get_mut(c.state, id)?.conflict = Some(conflict);
        give_back(c, id, format!("{REJOIN}{target} changed the same lines"));
        ask_to_merge(c, id);
        return Ok(());
    }
    let text = format!(
        "{target} changed the same lines as pull request {number}. Merge {target} into your branch, solve it there and hand \
         it over again."
    );
    next_round(c, id, vec![asked], &text)?;
    get_mut(c.state, id)?.conflict = Some(conflict);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Rounds, pins, criteria

/// Starts the next round of a task that has something to look at. Returns the message that asks
/// for it.
pub(super) fn next_round(c: &mut Change<'_>, id: u32, asked: Vec<String>, text: &str) -> IdeResult<String> {
    parts::not_divided(get(c.state, id)?)?;
    let now = c.now_ms;
    // One that is being merged lands as its own version; the round goes on from there.
    let _ = stop_merge(c, id);
    if get(c.state, id)?.is_aside() {
        bring_back(c, id);
    }
    decide::withdraw(c, id, |d| {
        matches!(d.kind, DecisionKind::Result | DecisionKind::Stuck | DecisionKind::PullRequest)
    });
    // The next hand-over is sorted anew, and what is still open is asked again then.
    commits::withdraw(c, id);
    let task = get(c.state, id)?;
    let building = task.card.state == TaskState::Building;
    let holder = task.holder().map(str::to_owned);
    if !building {
        release(c, id);
    }
    let by = c.author();
    let task = get_mut(c.state, id)?;
    let number = task.rounds.last().map_or(0, |r| r.number) + 1;
    task.rounds.push(new_round(number, now, asked));
    if let Some(k) = task.candidates.last_mut()
        && matches!(k.state, CandidateState::Testing | CandidateState::Passed)
    {
        k.state = CandidateState::Returned;
        k.note = Some(ASKED.into());
    }
    task.done_ms = None;
    task.card.closed = None;
    task.closed_from = None;
    task.attempts = 0;
    task.card.cost_usd = None;
    task.card.hold = None;
    task.conflict = None;
    task.card.line = talk::first_line(text);
    if let Some(quick) = &mut task.quick {
        (quick.build_tries, quick.suite) = (0, None);
    }
    enter(task, TaskState::Building, now);
    c.state.book.stuck.remove(&id);
    c.state.book.no_fault.remove(&id);
    let message = talk::say(c, Some(id), MessageKind::Round, &by, text);
    if building && let Some(holder) = holder {
        talk::send(c, &message, &holder, Some(&holder), DeliveryState::Queued, None);
    } else {
        return_to_builder(c, id, &message, format!("Round {number}."));
    }
    c.touch(id);
    Ok(message)
}

pub(super) fn send_pins(c: &mut Change<'_>, id: u32, pins: Vec<PinDraft>) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let task = get(c.state, id)?;
    c.task = Some(id);
    if task.candidates.is_empty() {
        return Err(IdeError::invalid(format!("#{id} has nothing to look at yet. Write in its conversation instead.")));
    }
    if task.is_aside() {
        return Err(IdeError::invalid(format!("#{id} is set aside. Take it back first.")));
    }
    let pins: Vec<PinDraft> = pins.into_iter().filter(|p| !p.text.trim().is_empty()).collect();
    if pins.is_empty() {
        return Err(IdeError::invalid("The comments are empty"));
    }
    if pins.iter().any(|p| !(0.0..=1.0).contains(&p.pin.x) || !(0.0..=1.0).contains(&p.pin.y)) {
        return Err(IdeError::invalid("A comment is placed outside the picture"));
    }
    let author = c.author();
    let asked: Vec<String> = pins.iter().map(|p| p.text.trim().to_owned()).collect();
    let text = match asked.as_slice() {
        [one] => one.clone(),
        many => format!("{} on the running result.", count(many.len(), "comment", "comments")),
    };
    let message = next_round(c, id, asked, &text)?;
    for draft in pins {
        let pin = talk::say(c, Some(id), MessageKind::Text, &author, &draft.text);
        if let Some(m) = c.state.message_mut(&pin) {
            m.reply_to = Some(message.clone());
            m.pin = Some(Pin { state: PinState::Open, ..draft.pin });
        }
    }
    c.message = Some(message);
    Ok(())
}

/// "Ask for Changes" on a result: the words start the next round.
pub(super) fn ask_changes(c: &mut Change<'_>, id: u32, words: &str) -> IdeResult<()> {
    ask_changes_after(c, id, words, "")
}

/// [`ask_changes`], with what had failed for whoever goes on with it.
pub(super) fn ask_changes_after(c: &mut Change<'_>, id: u32, words: &str, failure: &str) -> IdeResult<()> {
    let words = words.trim();
    if words.is_empty() {
        return Err(IdeError::invalid("Say what to change"));
    }
    c.message = Some(next_round(c, id, vec![words.into()], &format!("{words}{failure}"))?);
    Ok(())
}

pub(super) fn resolve_pin(c: &mut Change<'_>, message: &str) -> IdeResult<()> {
    let m = c.state.message_mut(message).ok_or_else(|| IdeError::not_found("There is no such comment"))?;
    let pin = m.pin.as_mut().ok_or_else(|| IdeError::invalid("This message is not placed on the result"))?;
    pin.state = PinState::Resolved;
    c.task = m.task;
    c.message = Some(message.into());
    let task = m.task;
    if let Some(task) = task {
        c.touch(task);
    }
    Ok(())
}

pub(super) fn add_criterion(c: &mut Change<'_>, id: u32, text: &str, message: Option<String>) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let text = text.trim();
    if text.is_empty() {
        return Err(IdeError::invalid("The check is empty"));
    }
    if let Some(m) = &message
        && c.state.message(m).is_none()
    {
        return Err(IdeError::not_found("The comment it comes from is gone"));
    }
    c.task = Some(id);
    let task = get_mut(c.state, id)?;
    if let Some(same) = task.checks.iter().find(|k| k.text.eq_ignore_ascii_case(text)) {
        c.made = Some(same.id.clone());
        return Ok(());
    }
    let mut all: Vec<String> = task.checks.iter().map(|k| k.text.clone()).collect();
    all.push(text.into());
    let mut checks = new_checks(&task.checks, &all);
    if let Some(new) = checks.last_mut() {
        new.from_comment = message.is_some();
        c.made = Some(new.id.clone());
    }
    task.checks = checks;
    let (locked, holder) = (task.checks_locked, task.holder().map(str::to_owned));
    if task.card.state != TaskState::Done {
        checks_changed(c, id)?;
    }
    c.touch(id);
    if c.is_lead() && locked {
        // More to prove is never a way around a check, so the Lead may ask for it at any time.
        let what = format!("Added a check to #{id}: {text}");
        decide::did(c, Some(id), &what, "", None, None);
        let said = c.state.messages.last().map(|m| m.id.clone());
        if let (Some(message), Some(holder)) = (said, holder) {
            talk::send(c, &message, &holder, Some(&holder), DeliveryState::ForInformation, None);
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Hand edits, workspaces, versions

pub(super) fn assign_edit(c: &mut Change<'_>, edit: &str, to: Option<u32>) -> IdeResult<()> {
    let at =
        c.state.edits.iter().position(|e| e.id == edit).ok_or_else(|| IdeError::not_found("There is no such edit"))?;
    let e = c.state.edits[at].clone();
    let what = format!(
        "{} by hand, +{} −{}: {}",
        count(e.files.len(), "file", "files"),
        e.added,
        e.removed,
        e.files.join(", ")
    );
    let id = match to {
        Some(id) => {
            parts::not_divided(get(c.state, id)?)?;
            if e.task == Some(id) {
                return Ok(());
            }
            id
        }
        // Filed nowhere: a task of its own.
        None => {
            let now = c.now_ms;
            let id = c.state.next_task.max(c.state.tasks.keys().max().map_or(1, |m| m + 1));
            c.state.next_task = id + 1;
            let title = match e.files.as_slice() {
                [one] => format!("Edits to {one}"),
                files => format!("Edits to {}", digits(files.len(), "file", "files")),
            };
            let mut task = TaskRecord::new(id, &title, now);
            task.goal = "Review and keep the changes made by hand.".into();
            task.may_touch = e.files.clone();
            task.card.order = c.state.tasks.values().map(|t| t.card.order).max().unwrap_or(0) + 1;
            quick::follow(c.state, &mut task);
            c.state.tasks.insert(id, task);
            c.made = Some(id.to_string());
            id
        }
    };
    if let Some(old) = e.task.filter(|t| *t != id) {
        talk::say(c, Some(old), MessageKind::ManualEdit, "Factory", &format!("Moved to #{id} · {what}"));
    }
    c.state.edits[at].task = Some(id);
    let message = talk::say(c, Some(id), MessageKind::ManualEdit, "You", &what);
    c.message = Some(message);
    c.task = Some(id);
    Ok(())
}

/// Files changed by hand, found by the host. Edits in a task's own workspace belong to it.
pub fn manual_edit(c: &mut Change<'_>, mut edit: ManualEdit) {
    if c.state.edits.iter().any(|e| e.id == edit.id) {
        return;
    }
    let owner = c
        .state
        .tasks
        .values()
        .find(|t| t.workspace.path.as_ref() == Some(&edit.worktree) && t.card.state != TaskState::Done)
        .map(|t| t.card.id);
    edit.task = edit.task.or(owner);
    if edit.task.is_none() {
        let fits = |t: &&TaskRecord| {
            !t.may_touch.is_empty() && edit.files.iter().all(|f| t.may_touch.iter().any(|p| policy::covers(p, f)))
        };
        edit.suggestion =
            c.state.tasks.values().filter(|t| t.card.state != TaskState::Done).find(fits).map(|t| t.card.id);
    }
    if let Some(task) = edit.task {
        let files = count(edit.files.len(), "file", "files");
        let text = format!("{files} by hand, +{} −{}: {}", edit.added, edit.removed, edit.files.join(", "));
        talk::say(c, Some(task), MessageKind::ManualEdit, "You", &text);
    }
    c.state.edits.push(edit);
}

pub(super) fn recreate(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    parts::not_divided(get(c.state, id)?)?;
    let task = get(c.state, id)?;
    c.task = Some(id);
    if task.candidates.is_empty() && task.landing.is_none() && task.workspace.branch.is_none() {
        return Err(IdeError::invalid(format!("#{id} never had a workspace.")));
    }
    if task.workspace.state == WorkspaceState::Ready {
        return Ok(());
    }
    if !c.pending(Some(id), |k| *k == EffectKind::RecreateWorkspace) {
        if !c.is_person() {
            let branch = task.workspace.branch.clone().unwrap_or_default();
            health::note(c.state, c.now_ms, IncidentKind::Recreated, id, None, &branch);
        }
        c.effect(Some(id), EffectKind::RecreateWorkspace);
    }
    c.touch(id);
    Ok(())
}

/// The number of a version of `commit`: the host may have claimed it already while it kept the
/// commit, else the next one. Taken in the change that stores the record, so two never meet.
pub fn claim_version(c: &mut Change<'_>, commit: &str) -> u32 {
    if let Some(v) = c.state.versions.iter().find(|v| v.commit == commit) {
        return v.number;
    }
    if let Some((number, _)) = c.state.book.claimed.iter().find(|(_, k)| *k == commit) {
        return *number;
    }
    let number = c.state.next_version();
    c.state.book.claimed.insert(number, commit.to_owned());
    number
}

fn version_number(state: &mut State, commit: &str) -> u32 {
    let claimed = state.book.claimed.iter().find(|(_, k)| *k == commit).map(|(n, _)| *n);
    match claimed {
        Some(number) => {
            state.book.claimed.remove(&number);
            number
        }
        None => state.next_version(),
    }
}

/// Records a version in its place by number; the highest one of its repository is the current one
/// there.
fn add_version(state: &mut State, version: Version) {
    let at = version.repository.clone();
    state.versions.push(version);
    state.versions.sort_by_key(|v| v.number);
    let last = state.versions.iter().filter(|v| v.repository == at).map(|v| v.number).max();
    for v in state.versions.iter_mut().filter(|v| v.repository == at) {
        v.current = Some(v.number) == last;
    }
}

pub(super) fn restore(c: &mut Change<'_>, version: u32) -> IdeResult<()> {
    let v = c
        .state
        .versions
        .iter()
        .find(|v| v.number == version)
        .ok_or_else(|| IdeError::not_found(format!("There is no Version {version}")))?;
    if review::by_pull_request(c.state, v.repository.as_deref()) {
        return Err(IdeError::unavailable(format!(
            "In pull request mode Version {version} comes back through a revert pull request. Revert it in Azure \
             DevOps; the factory sees the merge like any other."
        )));
    }
    if v.current {
        return Err(IdeError::invalid(format!("Version {version} is the current one.")));
    }
    super::branch::may_restore(c.state, v)?;
    if c.pending(None, |k| matches!(k, EffectKind::RestoreVersion { .. })) {
        return Err(IdeError::unavailable("Going back to a version is already under way."));
    }
    c.effect(None, EffectKind::RestoreVersion { version });
    c.next = Some("It becomes a new version. Nothing is lost.".into());
    Ok(())
}

pub(super) fn restored(c: &mut Change<'_>, version: u32, commit: String) -> IdeResult<()> {
    if c.state.versions.iter().any(|v| v.restores == Some(version) && v.commit == commit) {
        return Ok(());
    }
    let number = version_number(c.state, &commit);
    let at_ms = c.now_ms;
    let from = c.state.versions.iter().find(|v| v.number == version);
    let playable = from.is_some_and(|v| v.playable);
    let repository = from.and_then(|v| v.repository.clone());
    add_version(
        c.state,
        Version {
            number,
            task: None,
            title: format!("Back to Version {version}"),
            commit,
            at_ms,
            current: true,
            playable,
            restores: Some(version),
            needed_by: Vec::new(),
            repository,
        },
    );
    // What was tried is not what is there now.
    c.state.book.tried.clear();
    goal::goes_further(c);
    talk::say(
        c,
        None,
        MessageKind::Landed,
        "Factory",
        &format!("Version {number} · the product as it was at Version {version}. The versions between them are kept."),
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn candidates_are_lettered_like_columns() {
        assert_eq!([0, 25, 26, 27, 702].map(letter), ["A", "Z", "AA", "AB", "AAA"]);
    }

    #[test]
    fn checks_keep_their_id_and_result_when_the_text_stays() {
        let old = new_checks(&[], &["One".into(), " ".into(), "Two".into(), "One".into()]);
        assert_eq!(old.iter().map(|k| k.id.as_str()).collect::<Vec<_>>(), ["c1", "c2"]);
        let new = new_checks(&old, &["Two".into(), "Three".into()]);
        assert_eq!(new.iter().map(|k| k.id.as_str()).collect::<Vec<_>>(), ["c2", "c3"]);
    }
}
