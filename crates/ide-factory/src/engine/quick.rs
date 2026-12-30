//! A quick task: one Builder, no checks, and the person looks at the result before it lands.

use super::{Undo, decide, limits, start, talk, team, work};
use crate::change::Change;
use crate::model::*;
use crate::policy;
use crate::state::{Dropped, EffectKind, Quick, State, TaskRecord};
use ide_core::{IdeError, IdeResult};

/// The hold of a task the person wants tested properly, until the Lead has written its checks.
const WRITING: &str = "Writing its checks from what is built";
/// Failed builds before the person is asked.
const BUILD_TRIES: u32 = 2;
/// The card is told of the tokens in steps of this.
const SHOWN: f64 = 1000.0;
/// Begins every question only a quick task asks.
const QUESTION: &str = "quick-";
const BUILD: &str = "quick-build-";
const CAP: &str = "quick-cap-";
const SUITE: &str = "quick-suite-";

/// Whether it is one of the questions a quick task asks by itself. They hold up nothing else.
pub fn asks(state: &State, d: &Decision) -> bool {
    let quick = || d.task.and_then(|t| state.tasks.get(&t)).is_some_and(|t| t.quick.is_some());
    is_question(d) || d.id.starts_with("result-") && quick()
}

pub(super) fn is_question(d: &Decision) -> bool {
    d.id.starts_with(QUESTION)
}

pub(crate) fn is_dropped(task: &TaskRecord) -> bool {
    task.quick.as_ref().is_some_and(|q| q.dropped.is_some())
}

// ---------------------------------------------------------------------------------------------
// The steps of a task

/// Gives a task its steps. One without checks loses what was drafted for it.
pub(super) fn take_steps(task: &mut TaskRecord, steps: WorkSteps) {
    task.work_steps = steps;
    if !steps.checks {
        task.checks.clear();
        // Nobody adds some by the way either.
        task.checks_locked = true;
    }
    task.quick = steps.is_quick().then(Quick::default);
}

/// Gives a task that has not started the steps of the project's workflow.
pub(super) fn follow(state: &State, task: &mut TaskRecord) {
    let steps = policy::steps_for(state, task.repository(), None).unwrap_or_default();
    take_steps(task, steps);
}

/// A task that is not begun and goes out by pull request after all takes all steps. So does one that is
/// divided, in the same change: its parts are full tasks, and [`super::parts::split`] asks for their checks.
pub(super) fn settle(c: &mut Change<'_>) {
    let changes = |t: &&TaskRecord| {
        let by_pull_request = || {
            t.card.state == TaskState::Planned
                && t.started_ms.is_none()
                && super::by_pull_request(c.state, t.repository())
        };
        t.work_steps != WorkSteps::default() && !t.is_mirror() && (super::parts::is_parent(t) || by_pull_request())
    };
    let changes: Vec<u32> = c.state.tasks.values().filter(changes).map(|t| t.card.id).collect();
    for id in changes {
        let Some(task) = c.state.tasks.get_mut(&id) else { continue };
        task.checks_locked &= task.work_steps.checks || super::parts::is_parent(task);
        take_steps(task, WorkSteps::default());
        c.touch(id);
        start::ask_for_checks(c, id);
    }
}

// ---------------------------------------------------------------------------------------------
// What the card shows

/// "150k tokens".
pub(crate) fn tokens(n: f64) -> String {
    let thousands = (n / 1000.0).round();
    if thousands >= 1000.0 {
        let millions = (thousands / 100.0).round() / 10.0;
        return format!("{millions}M tokens");
    }
    format!("{thousands}k tokens")
}

fn cap(state: &State, quick: &Quick) -> f64 {
    state.limits.quick_tokens + quick.granted
}

pub(super) fn card(state: &State, task: &TaskRecord) -> Option<QuickCard> {
    task.quick.as_ref().map(|q| QuickCard {
        tokens: q.tokens,
        cap: cap(state, q),
        worked_ms: worked_ms(task),
        suite: q.suite,
    })
}

/// The turns of its Builder until it came to its present state.
fn worked_ms(task: &TaskRecord) -> f64 {
    let turns = || task.uses.iter().filter(|s| s.role == Role::Builder).flat_map(|s| &s.turns);
    let last = turns().map(|t| t.started_ms).fold(0.0, f64::max);
    let until = task.card.since_ms;
    // The end of a turn is not known when the app was closed in it, or when it has just handed over.
    let known = turns().filter(|t| t.ended_ms.is_some() || t.started_ms >= last);
    known.map(|t| (t.ended_ms.unwrap_or(until).min(until) - t.started_ms).max(0.0)).sum()
}

/// The line under its title where it differs from that of any other task.
pub(super) fn line(state: &State, task: &TaskRecord) -> Option<String> {
    let quick = task.quick.as_ref()?;
    match task.card.state {
        TaskState::NeedsYou => {
            let asked = state.waiting().find(|d| d.task == Some(task.card.id))?;
            asks(state, asked).then(|| if is_question(asked) { task.card.line.clone() } else { String::new() })
        }
        TaskState::Testing if !state.book.trouble.contains_key(&task.card.id) => {
            let all = "Running the whole suite";
            Some(match quick.suite {
                Some(SuiteProgress { done, total: Some(total) }) => format!("{all}: {done} of {total}"),
                Some(SuiteProgress { done, total: None }) => format!("{all}: {done} so far"),
                None => all.into(),
            })
        }
        _ => None,
    }
}

// ---------------------------------------------------------------------------------------------
// What the host found out

/// The tokens so far. Asks at the cap. Called by the host with every look and at each end of a turn.
pub fn used(c: &mut Change<'_>, task: u32, tokens: f64) {
    let limit = c.state.limits.quick_tokens;
    let Some(t) = c.state.tasks.get_mut(&task) else { return };
    let aside = t.is_aside();
    let building = t.card.state == TaskState::Building && !aside;
    let Some(quick) = &mut t.quick else { return };
    let before = quick.tokens;
    quick.tokens = before.max(tokens);
    let full = quick.tokens >= limit + quick.granted;
    if (before / SHOWN).floor() != (quick.tokens / SHOWN).floor() {
        c.touch(task);
    }
    if building && full {
        ask_at_cap(c, task);
    }
}

/// A build that failed at the hand-over. `true`: the person is asked now.
pub fn build_failed(c: &mut Change<'_>, task: u32, fault: Fault, proof: Proof) -> IdeResult<bool> {
    let t = work::get_mut(c.state, task)?;
    if t.card.state != TaskState::Building || t.is_aside() {
        return Ok(false);
    }
    let Some(quick) = &mut t.quick else { return Ok(false) };
    quick.build_tries += 1;
    let again = quick.build_tries < BUILD_TRIES;
    c.touch(task);
    if again {
        return Ok(false);
    }
    stop(c, task);
    let mut d = decide::blank(DecisionKind::Stuck, Some(task), "It does not build. Try again?".into());
    d.id = numbered(c.state, BUILD, task);
    d.fault = told(Some(fault));
    d.proof = vec![proof];
    d.options = vec![
        decide::option(decide::RETRY, "Try Again", "One more try, with the error in front of it.", true),
        changes(false),
        drop_it(),
    ];
    ask(c, task, d, format!("The build fails after {BUILD_TRIES} tries"));
    Ok(true)
}

pub fn build_passed(c: &mut Change<'_>, task: u32) {
    if let Some(quick) = c.state.tasks.get_mut(&task).and_then(|t| t.quick.as_mut()) {
        quick.build_tries = 0;
    }
}

/// How far the whole suite is while the task is being kept.
pub fn suite_at(c: &mut Change<'_>, task: u32, progress: Option<SuiteProgress>) {
    let Some(t) = c.state.tasks.get_mut(&task) else { return };
    let kept = t.card.state == TaskState::Testing;
    let Some(quick) = &mut t.quick else { return };
    let progress = progress.filter(|_| kept);
    if quick.suite != progress {
        quick.suite = progress;
        c.touch(task);
    }
}

/// Why the merged result did not land, as far as the host could tell.
pub(super) struct Failure {
    pub fault: Option<Fault>,
    /// How many tests failed, of how many.
    pub failed: Option<(u32, u32)>,
}

/// One that names no place and says nothing is none.
fn told(fault: Option<Fault>) -> Option<Fault> {
    fault.filter(|f| f.file.is_some() || f.text.is_some())
}

/// The merged result failed: nothing landed, and the person says how it goes on. Nobody else is asked.
pub(super) fn not_landed(
    c: &mut Change<'_>,
    task: u32,
    candidate: &str,
    reason: &str,
    proof: Vec<Proof>,
    failure: Failure,
) -> IdeResult<()> {
    // An answered "Keep" would land the same candidate later, without asking.
    decide::take_keep_back(c, task, candidate);
    work::wait_for_person(c, task);
    let t = work::get_mut(c.state, task)?;
    if let Some(k) = t.candidates.last_mut() {
        k.state = CandidateState::Returned;
        k.note = Some(reason.into());
    }
    if let Some(quick) = &mut t.quick {
        quick.suite = None;
    }
    let repository = t.repository().map(str::to_owned);
    let branch = c.state.terms(repository.as_deref()).branch;
    let (question, line) = match failure.failed {
        Some((failed, all)) => {
            let fail = if failed == 1 { "fails" } else { "fail" };
            let tests = if failed == 1 { "test" } else { "tests" };
            (
                format!("{failed} of {all} tests {fail} with it in {branch}. What now?"),
                format!("{failed} {tests} {fail} with it in {branch}. Nothing landed."),
            )
        }
        None => (
            format!("It could not land in {branch}. What now?"),
            format!("It could not land in {branch}. Nothing landed."),
        ),
    };
    let mut d = decide::blank(DecisionKind::Stuck, Some(task), question);
    d.id = format!("{SUITE}{task}-{candidate}");
    let fault = told(failure.fault);
    d.why = Some(match &fault {
        Some(_) => "Nothing has landed.".into(),
        None => format!("Nothing has landed. {reason}."),
    });
    d.fault = fault;
    d.proof = proof;
    d.options = vec![changes(true), test_it(), drop_it()];
    ask(c, task, d, line);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The questions

fn changes(failed: bool) -> DecisionOption {
    let detail =
        if failed { "The same Builder goes on, with the failure in front of it." } else { "The same Builder goes on." };
    // After a failed suite nothing else is recommended.
    decide::option(decide::CHANGES, "Ask for Changes", detail, failed)
}

fn test_it() -> DecisionOption {
    decide::option(decide::TEST, "Test It Properly", "It becomes a full task: checks, then a Tester.", false)
}

fn drop_it() -> DecisionOption {
    decide::option(decide::DROP, "Drop", "Its branch and folder go. You can undo it.", false)
}

/// The answers to "Keep it?".
pub(super) fn result_options(branch: &str) -> Vec<DecisionOption> {
    let keep = format!("The whole suite runs once, then it lands in {branch}.");
    vec![decide::option(decide::KEEP, "Keep", &keep, true), changes(false), test_it(), drop_it()]
}

fn numbered(state: &State, kind: &str, task: u32) -> String {
    let start = format!("{kind}{task}-");
    let n = state.decisions.iter().filter(|d| d.id.starts_with(&start)).count() + 1;
    format!("{start}{n}")
}

fn ask(c: &mut Change<'_>, task: u32, mut d: Decision, line: String) {
    d.blocks = c.state.tasks.values().filter(|o| o.card.after.contains(&task)).map(|o| o.card.id).collect();
    if let Some(t) = c.state.tasks.get_mut(&task) {
        t.card.line = line;
    }
    decide::ask_anew(c, d);
}

/// Its Builder stops where it is. What is built so far stays.
fn stop(c: &mut Change<'_>, task: u32) {
    if let Some(member) = c.state.tasks.get(&task).and_then(|t| t.holder()).map(str::to_owned) {
        c.effect(Some(task), EffectKind::EndTurn { member });
    }
    work::wait_for_person(c, task);
}

fn ask_at_cap(c: &mut Change<'_>, task: u32) {
    let Some(quick) = c.state.tasks.get(&task).and_then(|t| t.quick.clone()) else { return };
    let (about, more) = (tokens(cap(c.state, &quick)), tokens(c.state.limits.quick_tokens));
    stop(c, task);
    let mut d = decide::blank(DecisionKind::Stuck, Some(task), format!("It has used about {about}. Go on?"));
    d.id = numbered(c.state, CAP, task);
    d.why = Some("The Builder stopped there. What is built so far is kept.".into());
    let more = format!("About {} more, then it asks again.", more.trim_end_matches(" tokens"));
    d.options = vec![decide::option(decide::GO_ON, "Go On", &more, true), test_it(), drop_it()];
    ask(c, task, d, format!("Stopped at about {about}"));
}

/// Carries out the person's answer to one of [`is_question`]. The Lead hears nothing of it.
pub(super) fn answered(
    c: &mut Change<'_>,
    d: &Decision,
    task: u32,
    option: &str,
    note: Option<&str>,
    message: &str,
) -> IdeResult<()> {
    let limit = c.state.limits.quick_tokens;
    let quick = work::get_mut(c.state, task)?.quick.as_mut();
    let quick = quick.ok_or_else(|| IdeError::invalid("This question no longer needs an answer."))?;
    if d.id.starts_with(CAP) && !matches!(option, decide::TEST | decide::DROP) {
        quick.granted += limit;
        // Where the last turn went far past it, or the limit is lower now, it would ask again at once.
        if limit + quick.granted <= quick.tokens {
            quick.granted = quick.tokens;
        }
    }
    match option {
        decide::TEST => test_properly(c, task),
        decide::DROP => drop_task(c, task, &d.id),
        decide::GO_ON => {
            work::build_on(c, task, message);
            Ok(())
        }
        decide::RETRY => {
            quick.build_tries = BUILD_TRIES - 1;
            let text = format!("It does not build. One more try.{}", said(d.fault.as_ref()));
            let error = talk::say(c, Some(task), MessageKind::Notice, "Factory", &text);
            if let Some(m) = c.state.message_mut(&error) {
                m.proof.clone_from(&d.proof);
            }
            work::build_on(c, task, &error);
            Ok(())
        }
        _ => {
            let words = note.unwrap_or_default();
            let mut failure = said(d.fault.as_ref());
            if d.id.starts_with(SUITE) {
                let why = work::get(c.state, task)?.candidate().and_then(|k| k.note.clone()).unwrap_or_default();
                failure = format!("\n\nMerged with the rest of the product it failed: {why}.{failure}");
            }
            work::ask_changes_after(c, task, words, &failure)?;
            if let Some(m) = c.message.clone().and_then(|id| c.state.message_mut(&id)) {
                m.proof.clone_from(&d.proof);
            }
            Ok(())
        }
    }
}

/// Where it failed, for whoever puts it right.
fn said(fault: Option<&Fault>) -> String {
    let Some(fault) = fault else { return String::new() };
    let place = fault.file.as_ref().map(|file| match fault.line {
        Some(line) => format!("`{file}` line {}", line + 1),
        None => format!("`{file}`"),
    });
    match (place, fault.text.clone()) {
        (Some(place), Some(text)) => format!("\n\n{place}: {text}"),
        (Some(one), None) | (None, Some(one)) => format!("\n\n{one}"),
        (None, None) => String::new(),
    }
}

// ---------------------------------------------------------------------------------------------
// Test It Properly

/// Whether it can't go on before the Lead has written the checks of what is built already.
pub(super) fn writes_checks(task: &TaskRecord) -> bool {
    task.card.hold.as_ref().is_some_and(|h| h.reason == HoldReason::Blocked && h.text == WRITING)
}

/// Whether it was begun as a quick task and nobody has written its checks yet.
pub(super) fn lacks_checks(task: &TaskRecord) -> bool {
    task.work_steps.checks
        && task.checks.is_empty()
        && !task.checks_locked
        && task.started_ms.is_some()
        && !task.is_mirror()
}

pub(super) fn wait_for_checks(task: &mut TaskRecord, now: f64) {
    work::set_hold(task, now, Some((HoldReason::Blocked, WRITING.into())));
}

/// A quick task becomes a full one. What is built stays, and its checks are written from that.
pub(super) fn test_properly(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    work::stop_merge(c, task)?;
    decide::withdraw(c, task, |d| matches!(d.kind, DecisionKind::Result | DecisionKind::Stuck));
    work::release(c, task);
    let now = c.now_ms;
    let t = work::get_mut(c.state, task)?;
    take_steps(t, WorkSteps::default());
    t.checks_locked = false;
    t.card.line.clear();
    let built = t.candidates.last_mut().filter(|k| k.state == CandidateState::Passed);
    let state = if let Some(k) = built {
        k.state = CandidateState::Testing;
        TaskState::Testing
    } else {
        TaskState::Building
    };
    work::enter(t, state, now);
    wait_for_checks(t, now);
    c.touch(task);
    start::ask_for_checks(c, task);
    Ok(())
}

/// The first checks are there: they hold from now on, and a Tester goes through them or the Builder goes on.
pub(super) fn checks_written(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    let t = work::get_mut(c.state, task)?;
    t.checks_locked = true;
    let waited = writes_checks(t);
    if waited {
        t.card.hold = None;
    }
    let letter = t.candidate().filter(|k| k.state == CandidateState::Testing).map(|k| k.letter.clone());
    for check in &mut t.checks {
        check.candidate.clone_from(&letter);
    }
    let tests = waited && t.card.state == TaskState::Testing;
    c.state.book.reminded.remove(&task);
    c.touch(task);
    if let Some(letter) = letter.filter(|_| tests) {
        work::ask_tester(c, task, "Factory", &format!("@Tester Candidate {letter} is ready."));
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Drop and Undo

/// Takes a quick task off the board at once. That it is dropped is said when the host is done.
pub(super) fn drop_task(c: &mut Change<'_>, task: u32, question: &str) -> IdeResult<()> {
    work::stop_merge(c, task)?;
    work::release(c, task);
    let now = c.now_ms;
    let t = work::get_mut(c.state, task)?;
    let branch = t.workspace.branch.clone();
    let quick = t.quick.as_mut().ok_or_else(|| IdeError::invalid(format!("#{task} is no quick task.")))?;
    quick.dropped = Some(Dropped { at_ms: now, question: question.into(), branch, tip: None, saved: None });
    quick.suite = None;
    t.held = None;
    work::set_hold(t, now, Some((HoldReason::SetAside, "Dropped.".into())));
    work::close_requests(c, task, "The task was dropped");
    decide::withdraw(c, task, |_| true);
    limits::settle(c, task, false);
    team::usual_model_again(c, task);
    if !c.pending(Some(task), |k| *k == EffectKind::DropWork) {
        c.effect(Some(task), EffectKind::DropWork);
    }
    c.touch(task);
    Ok(())
}

/// Its branch and its folder are gone, and what was in them is kept.
pub(super) fn dropped(c: &mut Change<'_>, task: u32, tip: Option<String>, saved: Option<String>) -> IdeResult<()> {
    let known = |u: &Undo| matches!(u, Undo::Dropped { task: t } if *t == task);
    if c.state.book.undo.values().any(known) {
        return Ok(());
    }
    let t = work::get_mut(c.state, task)?;
    let title = t.card.title.clone();
    let Some(of) = t.quick.as_mut().and_then(|q| q.dropped.as_mut()) else { return Ok(()) };
    let undo = tip.is_some().then_some(Undo::Dropped { task });
    (of.tip, of.saved) = (tip, saved);
    t.workspace =
        Workspace { state: WorkspaceState::None, path: None, branch: None, note: None, running: None, on: None };
    let what = format!("Dropped #{task} “{title}”");
    let id = decide::did_by(c, "You", Some(task), Some(task), &what, "", None, undo);
    // The person did it: the Lead has nothing to explain.
    c.state.book.unexplained.remove(&id);
    c.touch(task);
    Ok(())
}

/// Nothing was changed: the task is back with the question it had.
pub(super) fn not_dropped(c: &mut Change<'_>, task: u32, why: &str) {
    if !c.state.tasks.get(&task).is_some_and(is_dropped) {
        return;
    }
    back_on_board(c, task);
    notify(c, task, "is not dropped", why);
}

/// Takes a Drop back: the host makes its branch and its folder again.
pub(super) fn bring_back(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    let dropped = work::get(c.state, task)?.quick.as_ref().and_then(|q| q.dropped.as_ref());
    if dropped.is_none_or(|d| d.tip.is_none()) {
        return Err(IdeError::unavailable(format!("What was built for #{task} is not kept any more.")));
    }
    if !c.pending(Some(task), |k| *k == EffectKind::BringWorkBack) {
        c.effect(Some(task), EffectKind::BringWorkBack);
    }
    Ok(())
}

pub(super) fn is_back(c: &mut Change<'_>, task: u32, workspace: Workspace) -> IdeResult<()> {
    let t = work::get_mut(c.state, task)?;
    if is_dropped(t) {
        t.workspace = workspace;
        back_on_board(c, task);
    }
    Ok(())
}

/// It stays dropped, and Undo can be pressed again.
pub(super) fn not_back(c: &mut Change<'_>, task: u32, why: &str) {
    let dropped = c.state.tasks.get(&task).and_then(|t| t.quick.as_ref()?.dropped.as_ref());
    let Some(kept) = dropped.map(|d| d.tip.is_some()) else { return };
    let change = c
        .state
        .changes
        .iter_mut()
        .rev()
        .find(|ch| ch.task == Some(task) && ch.undone && ch.what.starts_with("Dropped "));
    if let Some(change) = change.filter(|_| kept) {
        change.undone = false;
        c.state.book.undo.insert(change.id.clone(), Undo::Dropped { task });
    }
    c.touch(task);
    notify(c, task, "could not be brought back", why);
}

/// The cleanup took what a Drop had kept.
pub fn forgotten(c: &mut Change<'_>, tasks: &[u32]) {
    for task in tasks {
        if let Some(d) = c.state.tasks.get_mut(task).and_then(|t| t.quick.as_mut()?.dropped.as_mut()) {
            (d.tip, d.saved) = (None, None);
            c.touch(*task);
        }
    }
    let of_them = |u: &Undo| matches!(u, Undo::Dropped { task } if tasks.contains(task));
    c.state.book.undo.retain(|id, undo| {
        let gone = of_them(undo);
        if let Some(change) = c.state.changes.iter_mut().find(|ch| gone && ch.id == *id) {
            change.undoable = false;
        }
        !gone
    });
}

fn back_on_board(c: &mut Change<'_>, task: u32) {
    let Some(t) = c.state.tasks.get_mut(&task) else { return };
    let Some(dropped) = t.quick.as_mut().and_then(|q| q.dropped.take()) else { return };
    let since = t.card.hold.take().map_or(dropped.at_ms, |h| h.since_ms);
    decide::ask_what_waited(c, task, since);
    if !decide::ask_again(c, &dropped.question) {
        work::go_back_to_work(c, task);
    }
    c.touch(task);
}

fn notify(c: &mut Change<'_>, task: u32, what: &str, why: &str) {
    let title = c.state.tasks.get(&task).map(|t| t.card.title.clone()).unwrap_or_default();
    let why = why.trim().trim_end_matches('.');
    let title = format!("{title} {what}.");
    talk::say(c, Some(task), MessageKind::Notice, "Factory", &format!("{title} {why}."));
    c.effect(None, EffectKind::Notify { title, text: format!("{why}."), decision: None, in_window: false });
}
