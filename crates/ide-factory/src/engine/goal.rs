//! From a plan to its outcome: the Lead is asked for more work when the board has run dry. When it
//! says that everything is there, the factory has the whole product tried line by line, what a user
//! would run into keeps the goal open, and the person tries it before it is closed.

use super::view::{count, listed};
use super::{decide, on_word, parts, talk, work};
use crate::change::Change;
use crate::model::*;
use crate::policy::denied;
use crate::retro;
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::{IdeError, IdeResult, IpcPath};
use serde::{Deserialize, Serialize};

const MINUTE: f64 = 60_000.0;
/// A board where nothing moves is brought up again after this.
const STILL_MS: f64 = 30.0 * MINUTE;
/// Times it is brought up before the person hears of it.
const ASKED_AGAIN: u32 = 2;
/// Finished work between two looks back.
const LOOK_BACK: usize = 10;

/// When the Lead was last asked for more work, and about which board.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Fed {
    /// Revision of the plan and finished tasks then: the same board is not brought up twice.
    pub plan: u32,
    pub done: usize,
    pub at_ms: f64,
    /// Times this same board was brought up again.
    pub again: u32,
    pub message: Option<String>,
}

/// There is more to do, so the goal is not being closed any more: the Lead closes it again.
pub(super) fn goes_further(c: &mut Change<'_>) {
    c.state.book.closing = None;
    c.state.book.fed = None;
    decide::withdraw_goal(c);
}

/// The person made a quick task, a wish of its own: the Lead is not asked again about the board it knows. A
/// goal that was being closed is closed anew, because the product changes.
pub(super) fn wished(c: &mut Change<'_>) {
    let asked = c.state.waiting().any(|d| d.task.is_none() && d.id.starts_with("goal-"));
    if asked || c.state.book.closing.is_some() {
        goes_further(c);
    }
}

/// A task that was set aside is taken back. Set aside once more, it leaves the board the Lead was already
/// asked about, so only the question to the person is asked anew.
pub(super) fn taken_back(c: &mut Change<'_>) {
    let fed = c.state.book.fed.take();
    goes_further(c);
    let now = c.now_ms;
    c.state.book.fed = fed.map(|f| Fed { again: f.again.min(ASKED_AGAIN), at_ms: now, ..f });
}

/// What the Lead says delivers the goal, kept while the factory tries it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Closing {
    pub items: Vec<GoalItem>,
    pub note: String,
    /// Lines nobody could try here, and why: the person looks at them.
    pub unjudged: Vec<String>,
    pub at_ms: f64,
}

/// While the finished product is tried, only what is wrong with it or what the person asks for is
/// more work. Everything else that comes to mind is theirs to choose afterwards.
pub(super) fn may_add(c: &Change<'_>, fixes: bool) -> IdeResult<()> {
    let Some(closing) = c.state.book.closing.as_ref().filter(|_| c.is_lead() && !fixes) else { return Ok(()) };
    if c.state.messages.iter().rev().any(|m| m.author == "You" && m.at_ms >= closing.at_ms) {
        return Ok(());
    }
    Err(denied(
        "Every line of the goal is built and the factory is trying the product now. A task is added only to repair a \
         defect (`fixes`) or when the person asks for more. Leave anything else out: what is worth knowing is told to the person \
         with the result."
            .to_owned(),
    ))
}

/// A ticket the person keeps says nothing about the team's goal, and a parent only what its parts say.
fn teams(t: &TaskRecord) -> bool {
    !t.is_mirror() && !parts::is_parent(t)
}

/// A quick task the person made is a wish of its own: one that lands does not make the Lead plan more.
fn done(state: &State) -> usize {
    let counts =
        |t: &&TaskRecord| t.card.state == TaskState::Done && teams(t) && t.quick.as_ref().is_none_or(|q| !q.by_person);
    state.tasks.values().filter(counts).count()
}

fn ahead(state: &State) -> usize {
    state.tasks.values().filter(|t| t.card.state == TaskState::Planned && !t.is_aside() && teams(t)).count()
}

fn at_work(state: &State) -> bool {
    let open =
        |t: &TaskRecord| !matches!(t.card.state, TaskState::Planned | TaskState::Done) && !t.is_aside() && teams(t);
    state.tasks.values().any(open)
}

/// The plan is approved and not delivered yet, and somebody is there to go on with it. Where the person
/// chooses the tasks, nobody is.
fn unfinished(state: &State) -> bool {
    !state.paused
        && state.book.person_chooses.is_none()
        && state.plan.approved_ms.is_some()
        && state.plan.met.is_none()
        && !state.plan.outcome.trim().is_empty()
        && state.members.iter().any(|m| m.role == Role::Lead && !unavailable(m.state))
}

/// Whether a result waits for the person before it lands. What only they can judge is asked on the
/// way only when nothing follows: with a goal ahead they get the whole product to try, and the
/// team goes on until then. What nobody tested always waits.
pub(super) fn asks_first(state: &State, task: &TaskRecord) -> bool {
    let plan = &state.plan;
    let ahead = plan.approved_ms.is_some() && plan.met.is_none() && !plan.outcome.trim().is_empty();
    !task.work_steps.test || !state.delegation.auto_land || !task.person_judges.is_empty() && !ahead
}

/// What the finished tasks left for the person to judge, once each.
fn to_judge(state: &State) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for task in state.tasks.values().filter(|t| t.card.state == TaskState::Done && !t.judged) {
        let asked = task.candidate().is_some_and(|k| decide::kept(state, task.card.id, &k.letter));
        for what in task.person_judges.iter().filter(|_| !asked) {
            if !out.iter().any(|o| same(o, what)) {
                out.push(what.clone());
            }
        }
    }
    out
}

/// Whether the team still has a goal to go for, also while its board is empty.
pub fn goes_on(state: &State) -> bool {
    !state.paused
        && state.book.person_chooses.is_none()
        && state.plan.approved_ms.is_some()
        && state.plan.met.is_none()
        && !state.plan.outcome.trim().is_empty()
        && !state.book.fed.as_ref().is_some_and(|fed| fed.again > ASKED_AGAIN)
}

fn unavailable(state: MemberState) -> bool {
    matches!(state, MemberState::Gone | MemberState::NotAnswering)
}

/// The Lead has just been told about the board as it is.
pub(super) fn told(c: &mut Change<'_>) {
    c.state.book.fed =
        Some(Fed { plan: c.state.plan.revision, done: done(c.state), at_ms: c.now_ms, again: 0, message: None });
}

/// The request before is still on its way, so another one would only pile up.
fn on_its_way(state: &State, fed: &Fed, now: f64) -> bool {
    let open = |d: &Delivery| match d.state {
        DeliveryState::Queued => true,
        DeliveryState::PickedUp => now - d.at_ms < STILL_MS,
        _ => false,
    };
    fed.message.as_deref().and_then(|id| state.message(id)).is_some_and(|m| m.deliveries.iter().any(open))
}

/// Asks the Lead for the next tasks when nothing is planned and nothing is at work. Once for each
/// finished task or change of the plan, so an answer of "nothing more now" holds until then.
pub(super) fn feed(c: &mut Change<'_>) {
    if !unfinished(c.state)
        || c.state.book.closing.is_some()
        || ahead(c.state) > 0
        || at_work(c.state)
        || c.state.waiting().next().is_some()
    {
        return;
    }
    let (plan, finished) = (c.state.plan.revision, done(c.state));
    let known = c.state.book.fed.clone().unwrap_or_default();
    if c.state.book.fed.is_some() && (known.plan, known.done) == (plan, finished)
        || on_its_way(c.state, &known, c.now_ms)
    {
        return;
    }
    ask(c, "Nothing is planned or being built", 0);
}

fn ask(c: &mut Change<'_>, why: &str, again: u32) {
    let (plan, finished) = (c.state.plan.revision, done(c.state));
    let mut text = format!("{why} and {}.", count(finished, "task is done", "tasks are done").to_lowercase());
    text.push_str(" The person wants:\n");
    for line in lines(c.state) {
        text.push_str(&format!("- {line}\n"));
    }
    text.push_str(&known_defects(c.state));
    text.push_str(
        "\nAdd only what one of these lines still lacks, with board_propose. If nothing is lacking, close the goal with \
         board_lead finishGoal: the factory then has the whole product tried by itself. Add no task for that.",
    );
    let all: Vec<u32> = c.state.tasks.keys().copied().collect();
    for unproven in on_word::among(c.state, &all) {
        text.push_str(&format!(
            "\nfinishGoal takes these as they are, and the person hears that nothing proves them: {unproven}."
        ));
    }
    text.push_str("\nThis is asked once. If you can do neither, say why in one sentence: the person is then asked.");
    let message = talk::tell_lead(c, None, &text);
    c.state.book.fed = Some(Fed { plan, done: finished, at_ms: c.now_ms, again, message: Some(message) });
}

/// Nothing is planned, nothing is built and nobody was asked anything: without this the factory
/// would stand still in silence. The Lead is asked again only while it has not answered. Once it has,
/// the same board gets the same answer, and the person is asked instead.
pub(super) fn still(c: &mut Change<'_>) {
    if !unfinished(c.state) || ahead(c.state) > 0 || at_work(c.state) || c.state.waiting().next().is_some() {
        return;
    }
    let Some(fed) = c.state.book.fed.clone() else { return };
    if c.now_ms - fed.at_ms < STILL_MS || on_its_way(c.state, &fed, c.now_ms) || fed.again > ASKED_AGAIN {
        return;
    }
    let answered = |m: &&Message| m.deliveries.iter().any(|d| d.state == DeliveryState::Answered);
    let answered = fed.message.as_deref().and_then(|id| c.state.message(id)).filter(answered).map(|m| m.id.clone());
    if answered.is_none() && fed.again < ASKED_AGAIN {
        ask(c, "Nothing is planned or being built, the goal is not met", fed.again + 1);
        return;
    }
    c.state.book.fed = Some(Fed { again: ASKED_AGAIN + 1, at_ms: c.now_ms, ..fed });
    let reply = |m: &&Message| answered.is_some() && m.reply_to == answered && m.author != "You";
    let said = c.state.messages.iter().rfind(reply).map(|m| m.text.clone());
    decide::goal_stands_still(c, said.as_deref(), &known_defects(c.state));
}

/// The person closes a goal the Lead did not: with what is done, whatever it proves.
pub(super) fn close_as_it_is(c: &mut Change<'_>) {
    let delivers = |line: &str| {
        let is = |t: &&TaskRecord| t.card.state == TaskState::Done && !t.is_mirror() && same(&t.card.title, line);
        let is: Vec<u32> = c.state.tasks.values().filter(is).map(|t| t.card.id).collect();
        parts::spread(c.state, &is)
    };
    let items = lines(c.state).into_iter().map(|text| GoalItem { tasks: delivers(&text), text, note: None }).collect();
    let note = "You closed it as it is.".into();
    c.state.book.closing = Some(Closing { items, note, unjudged: Vec::new(), at_ms: c.now_ms });
}

/// Why a task proves nothing about the goal; `None` when it does.
fn unproven(task: &TaskRecord) -> Option<String> {
    let id = task.card.id;
    if task.card.state != TaskState::Done {
        return Some(format!("#{id} is not done"));
    }
    // The person's word is enough for them; the question that closes the goal says what rests on it.
    if task.is_closed_on_word() {
        return None;
    }
    // The person looked at it and kept it.
    if !task.work_steps.test {
        return None;
    }
    if task.checks.is_empty() || task.checks.iter().any(|k| k.state != CheckState::Passed) {
        return Some(format!("nothing recorded shows that #{id} was checked"));
    }
    None
}

// ---------------------------------------------------------------------------------------------
// Lines and defects

/// What the person wants, one line each.
pub fn lines(state: &State) -> Vec<String> {
    let scope: Vec<String> =
        state.plan.in_scope.iter().map(|l| l.trim().to_owned()).filter(|l| !l.is_empty()).collect();
    if scope.is_empty() { vec![state.plan.outcome.trim().to_owned()] } else { scope }
}

fn same(a: &str, b: &str) -> bool {
    a.trim().eq_ignore_ascii_case(b.trim())
}

/// The line of the goal somebody means: its words or its number.
fn line_of(state: &State, given: &str) -> IdeResult<String> {
    let lines = lines(state);
    let number = given.trim().trim_end_matches('.').parse::<usize>().ok();
    let found = number.and_then(|n| lines.get(n.checked_sub(1)?)).or_else(|| lines.iter().find(|l| same(l, given)));
    found.cloned().ok_or_else(|| {
        let known: Vec<String> = lines.iter().enumerate().map(|(i, l)| format!("{}. {l}", i + 1)).collect();
        IdeError::invalid(format!("The goal has no line “{given}”. It has: {}", known.join(" ")))
    })
}

/// Defects that keep the goal open.
pub fn open_defects(state: &State) -> impl Iterator<Item = &GoalDefect> {
    state.plan.defects.iter().filter(|d| d.state == DefectState::Open && d.line.is_some())
}

/// "- d3 against “I can …”: what" for each open one.
fn known_defects(state: &State) -> String {
    let mut out = String::new();
    for d in open_defects(state) {
        let line = d.line.as_deref().unwrap_or_default();
        let fix = d.fix.map(|t| format!(" #{t} repairs it.")).unwrap_or_default();
        out.push_str(&format!("- {} against “{line}”: {}{fix}\n", d.id, d.what));
    }
    if out.is_empty() { out } else { format!("Found by using the product and still open:\n{out}") }
}

/// Writes down what somebody using the product would run into. The same finding is kept once.
pub(super) fn defect(
    c: &mut Change<'_>,
    line: Option<&str>,
    what: &str,
    expected: Option<String>,
    task: u32,
) -> IdeResult<String> {
    let what = what.trim();
    if what.is_empty() {
        return Err(IdeError::invalid("Say what a user of the product would run into"));
    }
    let line = line.map(str::trim).filter(|l| !l.is_empty()).map(|l| line_of(c.state, l)).transpose()?;
    let known = &c.state.plan.defects;
    if let Some(known) = known.iter().find(|d| d.state == DefectState::Open && d.line == line && same(&d.what, what)) {
        return Ok(known.id.clone());
    }
    let id = format!("d{}", known.len() + 1);
    let by = c.author();
    if let Some(line) = &line {
        // It passed once and does not hold any more.
        c.state.book.tried.remove(line);
    }
    c.state.plan.defects.push(GoalDefect {
        id: id.clone(),
        line,
        what: what.into(),
        expected,
        task: Some(task),
        by,
        at_ms: c.now_ms,
        state: DefectState::Open,
        fix: None,
        note: None,
    });
    Ok(id)
}

/// `task` was added to repair these.
pub(super) fn repairs(c: &mut Change<'_>, task: u32, defects: &[String]) -> IdeResult<()> {
    for id in defects.iter().map(|d| d.trim()).filter(|d| !d.is_empty()) {
        let found = c.state.plan.defects.iter_mut().find(|d| d.id.eq_ignore_ascii_case(id));
        let found = found.ok_or_else(|| IdeError::not_found(format!("There is no defect {id}")))?;
        if found.state != DefectState::Open {
            return Err(IdeError::invalid(format!("{} is not open any more.", found.id)));
        }
        found.fix = Some(task);
    }
    Ok(())
}

/// The person lets a defect be.
pub(super) fn waive(c: &mut Change<'_>, defect: &str, note: Option<String>) -> IdeResult<()> {
    let found = c.state.plan.defects.iter_mut().find(|d| d.id == defect);
    let found = found.ok_or_else(|| IdeError::not_found("There is no such defect"))?;
    if found.state != DefectState::Open {
        return Ok(());
    }
    found.state = DefectState::Waived;
    found.note = note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
    let (what, line, task) = (found.what.clone(), found.line.clone(), found.task);
    let as_a_whole = task.and_then(|t| c.state.tasks.get(&t)).is_some_and(|t| t.trial);
    if let Some(line) = line.filter(|_| as_a_whole) {
        // Tried, and good enough for the person.
        let version = c.state.current_version(None).map_or(0, |v| v.number);
        c.state.book.tried.insert(line, version);
    }
    let message = talk::say(c, None, MessageKind::Change, "You", &format!("This is fine as it is: {what}"));
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    c.message = Some(message);
    // It may have been the last thing in the way.
    c.state.book.fed = None;
    Ok(())
}

/// A task is done: what it was added to repair is repaired.
pub(super) fn repaired(c: &mut Change<'_>, task: u32) {
    for d in c.state.plan.defects.iter_mut().filter(|d| d.fix == Some(task) && d.state == DefectState::Open) {
        d.state = DefectState::Fixed;
    }
}

/// A version landed. What a user sees has changed, so what was tried before says little about it; a
/// repair only opens the lines it is about.
pub(super) fn landed(c: &mut Change<'_>, task: u32) {
    if !c.state.tasks.get(&task).is_some_and(|t| t.visible) {
        return;
    }
    let repairs: Vec<String> =
        c.state.plan.defects.iter().filter(|d| d.fix == Some(task)).filter_map(|d| d.line.clone()).collect();
    if repairs.is_empty() {
        c.state.book.tried.clear();
    }
    for line in repairs {
        c.state.book.tried.remove(&line);
    }
    decide::withdraw_goal(c);
}

// ---------------------------------------------------------------------------------------------
// Closing

/// The Lead closes the goal. Its word is not enough: every line needs finished, checked work, no
/// defect may be open against one, the product as it is now is tried as a whole, and the person
/// has the last word.
pub(super) fn finish(c: &mut Change<'_>, items: Vec<GoalItem>, note: &str) -> IdeResult<()> {
    if c.state.plan.met.is_some() {
        return Ok(());
    }
    if c.state.plan.approved_ms.is_none() {
        return Err(IdeError::invalid("There is no approved plan to finish."));
    }
    // A parent is as far as its parts; one without any left still waits for somebody.
    let by_its_parts = |t: &TaskRecord| parts::counted(c.state, t).next().is_some();
    let open = |t: &&TaskRecord| t.card.state != TaskState::Done && !t.is_aside() && !t.is_mirror() && !by_its_parts(t);
    let open: Vec<&TaskRecord> = c.state.tasks.values().filter(open).collect();
    if open.iter().any(|t| t.trial) {
        c.next = Some("The factory is trying the whole product. You hear how it went.".into());
        return Ok(());
    }
    if !open.is_empty() {
        let open: Vec<String> = open.iter().map(|t| format!("#{}", t.card.id)).collect();
        return Err(denied(format!(
            "{} still open. Finish them, or set aside what the goal does not need.",
            are(&open)
        )));
    }
    // A line may be named by its number.
    let items: Vec<GoalItem> =
        items.into_iter().map(|i| GoalItem { text: line_of(c.state, &i.text).unwrap_or(i.text), ..i }).collect();
    // What proves a parent are its parts.
    let items: Vec<GoalItem> =
        items.into_iter().map(|i| GoalItem { tasks: parts::spread(c.state, &i.tasks), ..i }).collect();
    let scope = &c.state.plan.in_scope;
    let missing: Vec<&String> = scope.iter().filter(|line| !items.iter().any(|i| same(&i.text, line))).collect();
    if !missing.is_empty() {
        return Err(denied(format!("Say which tasks deliver this part of the plan: {}.", listed(&missing))));
    }
    if items.is_empty() {
        return Err(IdeError::invalid("Name what was delivered, each with the tasks that prove it."));
    }
    let mut wrong = Vec::new();
    for item in &items {
        if item.tasks.is_empty() {
            wrong.push(format!("“{}” names no task", item.text));
        }
        for id in &item.tasks {
            match c.state.tasks.get(id) {
                None => wrong.push(format!("there is no task #{id}")),
                Some(task) => wrong.extend(unproven(task)),
            }
        }
    }
    wrong.dedup();
    if !wrong.is_empty() {
        return Err(denied(format!("The goal is not proven yet: {}.", wrong.join("; "))));
    }
    if open_defects(c.state).next().is_some() {
        return Err(denied(format!(
            "The goal stays open. {}Add a task for each with `fixes`. Only the person can let one be.",
            known_defects(c.state)
        )));
    }
    c.state.book.closing = Some(Closing { items, note: note.trim().into(), unjudged: Vec::new(), at_ms: c.now_ms });
    // The Lead goes on with it after all, so nobody has to say what is next.
    decide::withdraw_goal(c);
    close(c);
    Ok(())
}

/// Goes one step further towards the end: the lines nobody has tried yet are tried, then the person
/// gets the product to try.
fn close(c: &mut Change<'_>) {
    let current = c.state.current_version(None).map(|v| (v.number, v.commit.clone()));
    let Some((version, commit)) = current else {
        // Nothing was merged, so there is nothing to start: the answers themselves are the result.
        prepared(c, None, None);
        c.next = Some("The person is asked whether this is what they wanted.".into());
        return;
    };
    let untried: Vec<String> = lines(c.state).into_iter().filter(|l| !c.state.book.tried.contains_key(l)).collect();
    if !untried.is_empty() {
        work::try_whole(c, version, commit, &untried);
        c.next = Some(
            "The factory now has the whole product tried against each line of the goal. Whatever is wrong comes to you; \
             otherwise the person gets it to try. End your turn."
                .into(),
        );
        return;
    }
    if !c.pending(None, |k| matches!(k, EffectKind::PrepareTry { .. })) {
        c.effect(None, EffectKind::PrepareTry { version });
    }
    c.next = Some("It was tried as a whole and holds. The person gets it to try. End your turn.".into());
}

/// The whole product was tried: what failed is a defect against its line.
pub(super) fn tried(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    let checks = work::get(c.state, task)?.checks.clone();
    let version = c.state.current_version(None).map_or(0, |v| v.number);
    let mut unjudged = Vec::new();
    // The person may have changed the plan meanwhile.
    let wanted = lines(c.state);
    for k in checks.iter().filter(|k| wanted.contains(&k.text)) {
        match k.state {
            CheckState::Failed => {
                let what = k.note.clone().unwrap_or_else(|| "It does not hold".into());
                defect(c, Some(&k.text), &what, k.expected.clone(), task)?;
            }
            CheckState::Passed => {
                c.state.book.tried.insert(k.text.clone(), version);
            }
            _ => {
                c.state.book.tried.insert(k.text.clone(), version);
                unjudged.push(format!("{} ({})", k.text, k.note.as_deref().unwrap_or("it could not be tried here")));
            }
        }
    }
    if let Some(closing) = &mut c.state.book.closing {
        closing.unjudged.retain(|u| !checks.iter().any(|k| u.starts_with(&k.text)));
        closing.unjudged.extend(unjudged);
    }
    if open_defects(c.state).next().is_some() {
        c.state.book.closing = None;
        let text = format!(
            "The whole product was tried at Version {version} in #{task} and is not there yet. {}\nAdd the fewest tasks that \
             repair this, each with `fixes`. Then close the goal again: only what was repaired is tried once more.",
            known_defects(c.state)
        );
        talk::tell_lead(c, None, &text);
        told(c);
    } else if c.state.book.closing.is_some() {
        close(c);
    }
    Ok(())
}

/// The product is there to be tried by the person, in `folder` when a copy could be made.
pub(super) fn prepared(c: &mut Change<'_>, version: Option<u32>, folder: Option<IpcPath>) {
    let current = c.state.current_version(None).map(|v| v.number);
    let Some(closing) = c.state.book.closing.clone() else { return };
    if c.state.plan.met.is_some() || current != version {
        return;
    }
    let extras: Vec<String> = c
        .state
        .plan
        .defects
        .iter()
        .filter(|d| d.state == DefectState::Open && d.line.is_none())
        .map(|d| d.what.clone())
        .collect();
    let judge = to_judge(c.state);
    decide::goal(c, version, folder, &closing, &judge, &extras);
}

/// The person tried it and it is what they wanted.
pub(super) fn keep(c: &mut Change<'_>) {
    let Some(closing) = c.state.book.closing.take() else { return };
    c.state.tasks.values_mut().filter(|t| t.card.state == TaskState::Done).for_each(|t| t.judged = true);
    let by = talk::lead_name(c.state).unwrap_or_else(|| "Lead".into());
    let outcome = c.state.plan.outcome.trim().to_owned();
    c.state.plan.met = Some(GoalMet {
        at_ms: c.now_ms,
        by: by.clone(),
        note: closing.note.clone(),
        version: c.state.current_version(None).map(|v| v.number),
        items: closing.items,
    });
    let text = match closing.note.as_str() {
        "" => format!("The goal is met: {outcome}"),
        note => format!("The goal is met: {outcome}\n{note}"),
    };
    talk::say(c, None, MessageKind::Notice, &by, &text);
    look_back(c, true);
}

fn are(tasks: &[String]) -> String {
    format!("{} {}", listed(tasks), if tasks.len() == 1 { "is" } else { "are" })
}

/// A look back at every tenth finished task and at the end.
pub(super) fn look_back(c: &mut Change<'_>, end: bool) {
    let from = looked_back(c.state);
    let since = c.state.tasks.values().filter(|t| t.done_ms.is_some_and(|d| d > from) && !parts::is_parent(t)).count();
    if since == 0 || since < LOOK_BACK && !end {
        return;
    }
    let Ok(mut retro) = retro::make(c.state, from, c.now_ms) else { return };
    retro.asked_by = "Factory".into();
    keep_look_back(c, retro);
}

/// The person looks back now: at the work since `from_ms`, or since the last time.
pub fn look_back_now(c: &mut Change<'_>, from_ms: Option<f64>) -> IdeResult<Retro> {
    let from = from_ms.unwrap_or_else(|| looked_back(c.state));
    let retro = retro::make(c.state, from, c.now_ms)?;
    keep_look_back(c, retro.clone());
    Ok(retro)
}

/// Until when the work was looked back at.
fn looked_back(state: &State) -> f64 {
    state.retros.iter().map(|r| r.to_ms).fold(0.0, f64::max)
}

/// What is proposed waits for the person in Health. The Lead knows of it and leaves it alone.
fn keep_look_back(c: &mut Change<'_>, retro: Retro) {
    let mut text = format!("A look back at {} proposes:\n", retro.title);
    for p in &retro.proposals {
        text.push_str(&format!("- {}: {}\n", p.title, p.why));
    }
    let proposes = !retro.proposals.is_empty();
    c.state.retros.push(retro);
    if proposes {
        text.push_str(
            "\nEach waits in Health for the person to approve or decline. Carry out none of it before they approve it.",
        );
        inform_lead(c, "Factory", &text);
    }
}

/// The person approves or declines what a look back proposes. Approving changes the setting at once,
/// and the Lead goes on with what is in effect now.
pub(super) fn answer_proposal(c: &mut Change<'_>, id: &str, approve: bool) -> IdeResult<()> {
    let find = |state: &State| state.retros.iter().flat_map(|r| &r.proposals).find(|p| p.id == id).cloned();
    let before = find(c.state).and_then(|p| p.approved);
    retro::apply(c, FactoryAction::AnswerProposal { proposal: id.to_owned(), approve })?;
    let Some(p) = find(c.state).filter(|p| p.approved != before) else { return Ok(()) };
    let text = match (approve, before) {
        (true, _) => format!("Approved: {}. {}", p.title, p.effect.unwrap_or_default()),
        (false, Some(true)) => format!("No longer in effect: {}", p.title),
        (false, _) => format!("Declined: {}", p.title),
    };
    inform_lead(c, "You", &text);
    Ok(())
}

/// The person takes their answer back: the proposal waits again, and what it changed is as it was.
pub(super) fn reopen_proposal(c: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let find = |state: &State| state.retros.iter().flat_map(|r| &r.proposals).find(|p| p.id == id).cloned();
    let before = find(c.state).and_then(|p| p.approved);
    retro::apply(c, FactoryAction::ReopenProposal { proposal: id.to_owned() })?;
    if let Some(p) = find(c.state).filter(|_| before.is_some()) {
        inform_lead(c, "You", &format!("The answer was taken back, and the proposal waits again: {}", p.title));
    }
    Ok(())
}

/// Something the Lead reads with its next turn and is not woken for.
fn inform_lead(c: &mut Change<'_>, by: &str, text: &str) {
    let message = talk::say(c, None, MessageKind::Notice, by, text);
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
}

/// Which part of the work the Lead is in: laying it out, building, or closing. Each needs other
/// knowledge, so its conversation begins anew with each.
pub fn phase(state: &State) -> &'static str {
    let begun = |t: &TaskRecord| t.card.state != TaskState::Planned;
    if state.book.closing.is_some() || state.plan.met.is_some() {
        "close"
    } else if state.versions.is_empty() && !state.tasks.values().any(begun) {
        "plan"
    } else {
        "build"
    }
}
