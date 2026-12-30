//! Questions for the person, their answers, and the record of what the Lead decided itself.

use super::view::listed;
use super::{
    Undo, access, brief, commits, heal, learn, moved, on_word, quick, repositories, review, talk, team, work, worked,
};
use crate::change::Change;
use crate::limits;
use crate::model::*;
use crate::policy::{self, denied};
use crate::state::{EffectKind, State};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use std::collections::BTreeSet;

pub(super) const KEEP: &str = "keep";
pub(super) const CHANGES: &str = "changes";
/// Of a quick task: it takes all steps from now on.
pub(super) const TEST: &str = "test";
/// Never the answer to Escape, which is [`STOP`].
pub(super) const DROP: &str = "drop";
pub(super) const GO_ON: &str = "goOn";
const STOP: &str = "stop";
const ALLOW: &str = "allow";
const DECLINE: &str = "decline";
pub(super) const RETRY: &str = "retry";
/// The person says it in their own words, whatever was offered. It never allows anything by itself.
const OWN: &str = "own";
/// The person brought a task together with its branch.
const MERGED: &str = "merged";
/// The lines both changed: what the branch has stays, or what the task has.
const TAKE_BRANCH: &str = "takeBranch";
const TAKE_TASK: &str = "takeTask";
pub(super) const OPEN: &str = "open";
/// Begins the id of the question which branch of a task is right.
const BRANCH: &str = "branch-";
/// The work goes on with what is checked out.
const OTHER: &str = "other";
/// Choosing it moves the project to its next stage.
const NEXT_STAGE: &str = "next-stage";

/// How long after a change the Lead's own words still belong to it.
const EXPLAIN_MS: f64 = 5.0 * 60_000.0;

pub(super) fn option(id: &str, label: &str, detail: &str, recommended: bool) -> DecisionOption {
    DecisionOption {
        id: id.into(),
        label: label.into(),
        detail: (!detail.is_empty()).then(|| detail.into()),
        recommended,
    }
}

pub(super) fn blank(kind: DecisionKind, task: Option<u32>, question: String) -> Decision {
    Decision {
        id: talk::new_id(),
        kind,
        task,
        question,
        recommendation: None,
        why: None,
        impact: Vec::new(),
        options: Vec::new(),
        proof: Vec::new(),
        diff: None,
        blocks: Vec::new(),
        by: "Factory".into(),
        asked_ms: 0.0,
        state: DecisionState::Waiting,
        answer: None,
        answered_ms: None,
        revision: 1,
        repository: None,
        fault: None,
    }
}

/// Puts a question to the person: once in its conversation, once as a notification.
pub(super) fn put(c: &mut Change<'_>, mut decision: Decision) -> String {
    decision.asked_ms = c.now_ms;
    let task = decision.task.and_then(|t| c.state.tasks.get(&t));
    decision.repository = decision.repository.or_else(|| task.and_then(|t| t.card.repository.clone()));
    if let Some(since) = task.filter(|t| t.is_aside()).and_then(|t| t.card.hold.as_ref()).map(|h| h.since_ms) {
        // Nobody is asked about what they put away ([`ask_what_waited`]).
        decision.state = DecisionState::Withdrawn;
        decision.answered_ms = Some(since);
        let id = decision.id.clone();
        c.state.decisions.push(decision);
        return id;
    }
    let id = bring_up(c, &decision);
    c.state.decisions.push(decision);
    c.made = Some(id.clone());
    id
}

/// Tells the person that a question waits for them.
fn bring_up(c: &mut Change<'_>, decision: &Decision) -> String {
    let id = decision.id.clone();
    c.effect(
        decision.task,
        EffectKind::Notify {
            title: "Needs you".into(),
            text: decision.question.clone(),
            decision: Some(id.clone()),
            in_window: true,
        },
    );
    let message = talk::say(c, decision.task, MessageKind::Decision, &decision.by.clone(), &decision.question);
    if let Some(m) = c.state.message_mut(&message) {
        m.decision = Some(id.clone());
    }
    id
}

/// Something the person should know and nobody can ask them to decide.
pub(super) fn tell_person(c: &mut Change<'_>, title: &str, text: &str) {
    talk::say(c, None, MessageKind::Notice, "Factory", text);
    c.effect(None, EffectKind::Notify { title: title.into(), text: text.into(), decision: None, in_window: false });
}

/// Whether an answer is something to read and not an option that says all.
pub(super) fn in_words(answer: &str) -> bool {
    matches!(answer, OWN | CHANGES)
}

const GOAL_STILL: &str = "goal-still";

fn goal_id(version: Option<u32>) -> String {
    format!("goal-{}", version.unwrap_or_default())
}

/// "Try it": the last question before the goal is closed.
pub(super) fn goal(
    c: &mut Change<'_>,
    version: Option<u32>,
    folder: Option<ide_core::IpcPath>,
    closing: &super::goal::Closing,
    judge: &[String],
    extras: &[String],
) {
    let question = match version {
        Some(_) => "It's ready to try. Is it what you wanted?",
        None => "Everything you asked for is answered. Is it what you wanted?",
    };
    let mut d = blank(DecisionKind::Result, None, question.into());
    // All of it in the message: the question itself is one line with two buttons.
    let mut why = match closing.note.as_str() {
        "" => "Every part of the goal was built, and I had the whole product tried from the start.".to_owned(),
        note => note.to_owned(),
    };
    match (version, folder) {
        // It runs in the app itself.
        (Some(version), _) if c.state.kind == "game" => {
            why.push_str(&format!("\n\nThis is Version {version}. You can play it in **Game**, beside the board."));
        }
        (Some(version), Some(folder)) => {
            why.push_str(&format!("\n\nThis is Version {version}. A copy you can start is in `{}`.", folder.display()));
        }
        (Some(version), None) => why.push_str(&format!("\n\nThis is Version {version}.")),
        _ => {}
    }
    let mut add = |title: &str, items: &[String]| {
        if !items.is_empty() {
            why.push_str(&format!("\n\n{title}\n"));
            items.iter().for_each(|i| why.push_str(&format!("\n- {i}")));
        }
    };
    let tasks: Vec<u32> = closing.items.iter().flat_map(|i| i.tasks.iter().copied()).collect();
    let told = on_word::among(c.state, &tasks);
    add("Nothing recorded proves these:", &told);
    add("Only you can judge these:", judge);
    add("I couldn't try these here, so please look at them yourself:", &closing.unjudged);
    add("I also noticed these. They are not part of what you asked for, so I left them:", extras);
    d.why = Some(why);
    d.options = vec![
        option(KEEP, "It's What I Wanted", "The goal is closed.", true),
        option(CHANGES, "Ask for Changes", "Tell me what should be different.", false),
    ];
    d.by = talk::lead_name(c.state).unwrap_or_else(|| "Factory".into());
    d.id = goal_id(version);
    put_anew(c, d);
}

/// Nothing happens for the goal and the Lead has nothing to add: the person closes it, or says what is
/// next. `said`: what the Lead answered.
pub(super) fn goal_stands_still(c: &mut Change<'_>, said: Option<&str>, defects: &str) {
    let question = "The board is empty, the goal is not met and the Lead added nothing. What now?";
    let mut d = blank(DecisionKind::Result, None, question.into());
    let mut why =
        "Nothing is planned or being built. The Lead was asked what is missing and is not asked again.".to_owned();
    if let Some(said) = said {
        why.push_str(&format!("\n\nThe Lead says: {said}"));
    }
    if !defects.is_empty() {
        why.push_str(&format!("\n\n{}", defects.trim_end()));
    }
    d.why = Some(why);
    d.options = vec![
        option(KEEP, "Close the Goal", "What is done is enough. It merges nothing.", false),
        option(CHANGES, "Say What Is Next", "The Lead makes tasks of it.", false),
    ];
    d.id = GOAL_STILL.into();
    put_anew(c, d);
}

/// Puts a question about the goal, in place of another one. It may have been asked and answered before.
fn put_anew(c: &mut Change<'_>, d: Decision) {
    withdraw_goal_but(c, &d.id);
    ask_anew(c, d);
}

/// Puts a question that keeps its id: one that was answered or withdrawn is asked again as it is now.
pub(super) fn ask_anew(c: &mut Change<'_>, mut d: Decision) {
    let Some(at) = c.state.decisions.iter().position(|k| k.id == d.id) else {
        put(c, d);
        return;
    };
    if c.state.decisions[at].state != DecisionState::Waiting {
        d.revision = c.state.decisions[at].revision + 1;
        d.asked_ms = c.now_ms;
        bring_up(c, &d);
        c.state.decisions[at] = d;
    }
}

/// The product has changed since the person was asked to try it.
pub(super) fn withdraw_goal(c: &mut Change<'_>) {
    withdraw_goal_but(c, "");
}

fn withdraw_goal_but(c: &mut Change<'_>, kept: &str) {
    let now = c.now_ms;
    let open = |d: &&mut Decision| d.id.starts_with("goal-") && d.task.is_none() && d.state == DecisionState::Waiting;
    for d in c.state.decisions.iter_mut().filter(open).filter(|d| d.id != kept) {
        d.state = DecisionState::Withdrawn;
        d.answered_ms = Some(now);
        d.revision += 1;
    }
}

/// What no test can tell, as one sentence.
fn only_you(judges: &[String]) -> String {
    let all = judges.iter().map(|j| j.trim().trim_end_matches('.')).collect::<Vec<_>>().join("; ");
    let end = if all.ends_with('?') { "" } else { "." };
    format!("Only you can judge this: {all}{end}")
}

fn result_id(task: u32, candidate: &str) -> String {
    format!("result-{task}-{candidate}")
}

pub(super) fn pull_request_id(task: u32, candidate: &str) -> String {
    format!("pr-{task}-{candidate}")
}

fn abandoned_id(task: u32, pull_request: u32) -> String {
    format!("abandoned-{task}-{pull_request}")
}

pub(super) fn grant_decision(grant: &str) -> String {
    format!("grant-{grant}")
}

/// Whether the person chose to keep this candidate.
pub(super) fn kept(state: &State, task: u32, candidate: &str) -> bool {
    let id = result_id(task, candidate);
    state
        .decisions
        .iter()
        .any(|d| d.id == id && d.state == DecisionState::Answered && d.answer.as_deref() == Some(KEEP))
}

/// What the person chose to keep did not land: they are asked again before anything else does.
pub(super) fn take_keep_back(c: &mut Change<'_>, task: u32, candidate: &str) {
    let (id, now) = (result_id(task, candidate), c.now_ms);
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == id && d.state == DecisionState::Answered) {
        d.state = DecisionState::Withdrawn;
        d.answer = None;
        d.answered_ms = Some(now);
        d.revision += 1;
    }
}

/// "Keep it?" for a candidate that passed every check.
pub(super) fn result(c: &mut Change<'_>, task: u32, candidate: &str) {
    let id = result_id(task, candidate);
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == id) {
        // Asked before and withdrawn, for instance while the task was set aside.
        if d.state != DecisionState::Waiting {
            d.state = DecisionState::Waiting;
            d.answer = None;
            d.answered_ms = None;
            d.asked_ms = c.now_ms;
            d.revision += 1;
        }
        return;
    }
    let Some(t) = c.state.tasks.get(&task) else { return };
    let judges = t.person_judges.clone();
    let checks = t.checks.len();
    let mut d = blank(DecisionKind::Result, Some(task), format!("{} is ready. Keep it?", t.card.title));
    let passed = match checks {
        1 => "Its check passed.".to_owned(),
        n => format!("All {n} checks passed."),
    };
    d.why = Some(if t.quick.is_some() {
        "One Builder built it. Nobody has tested it.".into()
    } else if !t.work_steps.test {
        let only = if judges.is_empty() { String::new() } else { format!(" {}", only_you(&judges)) };
        format!("Nobody has tested it.{only}")
    } else if judges.is_empty() {
        format!("{passed} You chose to see finished work before it lands.")
    } else {
        format!("{passed} {}", only_you(&judges))
    });
    d.recommendation = Some("Keep".into());
    d.proof = t.checks.iter().flat_map(|k| k.proof.clone()).fold(Vec::new(), |mut out: Vec<Proof>, p| {
        if !out.iter().any(|o| o.digest == p.digest) {
            out.push(p);
        }
        out
    });
    d.options = vec![
        option(KEEP, "Keep", "It lands as the next version.", true),
        option(CHANGES, "Ask for Changes", "Tell me what should be different.", false),
        option(STOP, "Stop", "Work ends. What was built is kept aside.", false),
    ];
    if t.quick.is_some() {
        d.options = quick::result_options(&c.state.terms(t.repository()).branch);
    }
    d.blocks = c.state.tasks.values().filter(|o| o.card.after.contains(&task)).map(|o| o.card.id).collect();
    d.id = id;
    put(c, d);
}

/// Asks again a question that was asked before and withdrawn; whether there was one.
pub(super) fn ask_again(c: &mut Change<'_>, id: &str) -> bool {
    let now = c.now_ms;
    let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == id) else { return false };
    if d.state != DecisionState::Waiting {
        d.state = DecisionState::Waiting;
        d.answer = None;
        d.answered_ms = None;
        d.asked_ms = now;
        d.revision += 1;
    }
    true
}

/// Whether the task can't go on before the person has answered something it asked.
pub(super) fn holds(state: &State, task: u32) -> bool {
    use DecisionKind as K;
    let needed = |d: &Decision| d.blocks.contains(&task) || matches!(d.kind, K::Stuck | K::Result | K::PullRequest);
    state.waiting().any(|d| d.task == Some(task) && needed(d))
}

/// Asks again what a task asked when it was set aside. Its result is asked about by itself.
pub(super) fn ask_what_waited(c: &mut Change<'_>, task: u32, since: f64) {
    let now = c.now_ms;
    for d in &mut c.state.decisions {
        let taken = d.state == DecisionState::Withdrawn && d.answered_ms == Some(since);
        let by_itself = matches!(
            d.kind,
            DecisionKind::Result | DecisionKind::PullRequest | DecisionKind::FirstWork | DecisionKind::Brief
        );
        if d.task != Some(task) || !taken || by_itself {
            continue;
        }
        // Access that ended with the task meanwhile is not asked for any more.
        let grant = d.id.strip_prefix("grant-").and_then(|id| c.state.grants.iter().find(|g| g.id == id));
        if grant.is_some_and(|g| g.state != GrantState::Escalated) {
            continue;
        }
        d.state = DecisionState::Waiting;
        d.answered_ms = None;
        d.asked_ms = now;
        d.revision += 1;
    }
}

/// The folder of a task is on another branch than its own: which one is right? `refused`: why it
/// could not be switched back. The same is asked once.
pub(super) fn branch(c: &mut Change<'_>, task: u32, on: &str, own: &str, refused: Option<&str>) {
    let Some(t) = c.state.tasks.get(&task) else { return };
    let question =
        format!("The folder of {} is on `{on}`, its branch is `{own}`. Which one is right?", super::outside::called(t));
    let mut d = blank(DecisionKind::Choice, Some(task), question);
    d.id = format!("{BRANCH}{}", d.id);
    d.why = Some(match refused {
        Some(why) => format!("It could not be switched back: {}.", why.trim().trim_end_matches('.')),
        None => "Nothing is committed until you have said it.".into(),
    });
    d.blocks = vec![task];
    d.options = vec![
        option(OWN, &format!("Switch it back to {own}"), "Not while the folder has uncommitted changes.", false),
        option(OTHER, &format!("Go on with {on}"), "It is the branch of this task from now on.", false),
    ];
    if c.state.waiting().any(|old| old.task == Some(task) && old.question == d.question && old.why == d.why) {
        return;
    }
    branch_is_right(c, task);
    put(c, d);
}

/// Whether the person has the question which branch is right.
pub(super) fn asks_branch(state: &State, task: u32) -> bool {
    state.waiting().any(|d| d.task == Some(task) && d.id.starts_with(BRANCH))
}

/// Nobody has to say any more which branch is right.
pub(super) fn branch_is_right(c: &mut Change<'_>, task: u32) {
    withdraw(c, task, |d| d.id.starts_with(BRANCH));
}

/// "Open its pull request?" for a candidate that passed every check.
pub(super) fn pull_request(c: &mut Change<'_>, task: u32, candidate: &str) {
    let id = pull_request_id(task, candidate);
    if ask_again(c, &id) {
        return;
    }
    let Some(t) = c.state.tasks.get(&task) else { return };
    let (title, _) = review::text(c.state, t);
    let branch = t.workspace.branch.clone().unwrap_or_else(|| "its branch".into());
    let target = review::target(c.state, t.repository()).unwrap_or_else(|| "the default branch".into());
    let passed = match t.checks.len() {
        1 => "Its check passed.".to_owned(),
        n => format!("All {n} checks passed."),
    };
    let mut d =
        blank(DecisionKind::PullRequest, Some(task), format!("{} is ready. Open its pull request?", t.card.title));
    d.why = Some(match t.person_judges.as_slice() {
        [] => format!("{passed} {branch} is pushed and a pull request opened into {target}."),
        judged => format!("{passed} {} {branch} is pushed into {target}.", only_you(judged)),
    });
    d.impact = vec![
        format!("Title: {title}"),
        match &t.ticket {
            Some(ticket) => format!("{} moves to review in Jira.", ticket.key),
            None => "No ticket is moved.".into(),
        },
        "Fixes for review comments are pushed to it without asking again.".into(),
        "It lands when the pull request is merged.".into(),
    ];
    d.recommendation = Some("Open the pull request".into());
    d.proof = t.checks.iter().flat_map(|k| k.proof.clone()).fold(Vec::new(), |mut out: Vec<Proof>, p| {
        if !out.iter().any(|o| o.digest == p.digest) {
            out.push(p);
        }
        out
    });
    d.options = vec![
        option(OPEN, "Open Pull Request", "The branch is pushed and the pull request opened.", true),
        option(CHANGES, "Ask for Changes", "Your words start a new round.", false),
        option(STOP, "Stop", "Work ends. What was built is kept aside.", false),
    ];
    d.blocks = c.state.tasks.values().filter(|o| o.card.after.contains(&task)).map(|o| o.card.id).collect();
    d.id = id;
    put(c, d);
}

/// Whether the person agreed to open the pull request of this candidate.
pub(super) fn opened(state: &State, task: u32, candidate: &str) -> bool {
    let id = pull_request_id(task, candidate);
    state
        .decisions
        .iter()
        .any(|d| d.id == id && d.state == DecisionState::Answered && d.answer.as_deref() == Some(OPEN))
}

/// The diff the host read for a waiting pull request question. Its revision grows: an answer
/// given before it came was given without it.
pub(super) fn described(c: &mut Change<'_>, task: u32, candidate: &str, diff: String) {
    let id = pull_request_id(task, candidate);
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == id && d.state == DecisionState::Waiting)
        && d.diff.as_deref() != Some(diff.as_str())
    {
        d.diff = Some(diff);
        d.revision += 1;
        c.touch(task);
    }
}

/// Whether the person wants a new pull request after this one was abandoned.
pub(super) fn opens_again(state: &State, task: u32, pull_request: u32) -> bool {
    let id = abandoned_id(task, pull_request);
    state
        .decisions
        .iter()
        .any(|d| d.id == id && d.state == DecisionState::Answered && d.answer.as_deref() == Some(OPEN))
}

/// The pull request was closed without merging.
pub(super) fn abandoned(c: &mut Change<'_>, task: u32, pull_request: u32) {
    let id = abandoned_id(task, pull_request);
    if ask_again(c, &id) {
        return;
    }
    let Some(t) = c.state.tasks.get(&task) else { return };
    let mut d = blank(
        DecisionKind::PullRequest,
        Some(task),
        format!("The pull request of “{}” was abandoned. What now?", t.card.title),
    );
    d.why = Some(format!("Pull request {pull_request} was closed without merging. The branch and its work are kept."));
    d.options = vec![
        option(OPEN, "Open It Again", "A new pull request from the same branch.", false),
        option(STOP, "Set Aside", "The rest goes on. Nothing is lost.", false),
    ];
    d.id = id;
    put(c, d);
}

/// Something could not be settled by the team: try again or leave it.
pub(super) fn stuck(c: &mut Change<'_>, task: Option<u32>, why: &str) {
    if c.state.waiting().any(|d| d.kind == DecisionKind::Stuck && d.task == task) {
        return;
    }
    let name = task.map_or_else(|| "any further".into(), |t| format!("any further with #{t}"));
    let mut d = blank(DecisionKind::Stuck, task, format!("I can't get {name} on my own. What should I do?"));
    d.why = Some(why.into());
    d.options = vec![
        option(RETRY, "Try Again", "From the last saved step.", false),
        option(STOP, "Set Aside", "The rest goes on. Nothing is lost.", false),
    ];
    if let Some(task) = task {
        d.blocks = c.state.tasks.values().filter(|o| o.card.after.contains(&task)).map(|o| o.card.id).collect();
    }
    put(c, d);
}

/// The task and what landed meanwhile changed the same lines, and one of them has to give way.
pub(super) fn merge(c: &mut Change<'_>, task: u32, conflict: &MergeConflict) {
    let Some(letter) = c.state.tasks.get(&task).and_then(|t| t.candidate()).map(|k| k.letter.clone()) else { return };
    let branch = &conflict.branch;
    let mut d = blank(
        DecisionKind::Stuck,
        Some(task),
        format!("{} changed the same lines. Which ones stay?", capitalized(branch)),
    );
    // One question for each time: an answered one stays on the record.
    d.id = format!("merge-{task}-{letter}-{}", c.now_ms as u64);
    d.why = Some(if conflict.files.is_empty() {
        format!("{branch} moved on while #{task} was built.")
    } else {
        format!("{branch} moved on while #{task} was built, and both changed {}.", listed(&conflict.files))
    });
    d.options = vec![
        option(OPEN, "Open the Merge", "You choose line by line, in the task's own files.", true),
        option(
            TAKE_BRANCH,
            &format!("Take {}", capitalized(branch)),
            &format!("The Builder keeps what {branch} has, wherever both changed the same lines."),
            false,
        ),
        option(
            TAKE_TASK,
            "Take the Task's",
            "The Builder keeps what the task has, wherever both changed the same lines.",
            false,
        ),
    ];
    d.proof = conflict.proof.iter().cloned().collect();
    d.blocks = c.state.tasks.values().filter(|o| o.card.after.contains(&task)).map(|o| o.card.id).collect();
    put(c, d);
}

/// The person has the merge open: the question waits on, for them to say that it is done.
pub(super) fn merge_opened(c: &mut Change<'_>, task: u32) {
    let asked = |d: &&mut Decision| {
        d.task == Some(task)
            && d.state == DecisionState::Waiting
            && d.id.starts_with("merge-")
            && d.options[0].id != MERGED
    };
    let Some(d) = c.state.decisions.iter_mut().find(asked) else { return };
    d.options = vec![
        option(MERGED, "I Merged It", "It is checked again before it lands.", true),
        option(OPEN, "Open the Merge", "You choose line by line, in the task's own files.", false),
        option("builder", "Let the Builder Do It", "It brings both together and hands it over again.", false),
    ];
    d.revision += 1;
}

/// "main" as a sentence or a button begins with it; "release/2.1" is a name and stays as it is.
fn capitalized(branch: &str) -> String {
    let mut letters = branch.chars();
    match letters.next() {
        Some(first) if branch.chars().all(char::is_alphabetic) => first.to_uppercase().chain(letters).collect(),
        _ => branch.to_owned(),
    }
}

/// A request for access that only the person may answer. The member goes on meanwhile.
pub(super) fn about_grant(c: &mut Change<'_>, g: &Grant, why: &str) {
    let mut d =
        blank(DecisionKind::Protected, Some(g.task), format!("May I {} {}?", g.action.to_lowercase(), g.target));
    d.id = grant_decision(&g.id);
    d.why = Some(format!("{} It reaches you because {why}.", g.why.trim()));
    d.impact = vec!["Only for this task.".into(), "Other work goes on while this waits.".into()];
    d.options = vec![
        option(ALLOW, &format!("Allow for #{} Only", g.task), "", false),
        option(DECLINE, "Decline", "The task goes on without it.", false),
    ];
    d.by = g.by.clone();
    put(c, d);
}

/// Questions about a task that lost their point. The one about its repository is for every task there:
/// see [`repositories::settle`].
pub(super) fn withdraw(c: &mut Change<'_>, task: u32, which: impl Fn(&Decision) -> bool) {
    let now = c.now_ms;
    for d in &mut c.state.decisions {
        let of_it = d.task == Some(task) && d.kind != DecisionKind::FirstWork;
        if of_it && d.state == DecisionState::Waiting && which(d) {
            d.state = DecisionState::Withdrawn;
            d.answered_ms = Some(now);
            d.revision += 1;
        }
    }
}

/// The Lead asks what only the person can settle.
pub(super) fn ask(c: &mut Change<'_>, new: NewDecision) -> IdeResult<()> {
    let question = new.question.trim().to_owned();
    if question.is_empty() {
        return Err(IdeError::invalid("The question is empty"));
    }
    match new.kind {
        DecisionKind::Choice => {
            return Err(denied(
                "This is yours to decide: inside the delegation the Lead chooses, records it and leaves an Undo. \
                 Only protected actions, limits, locked checks and results a person has to judge go to the person.",
            ));
        }
        DecisionKind::Result | DecisionKind::PullRequest => {
            return Err(denied("The factory asks this by itself once every check of the result has passed."));
        }
        DecisionKind::FirstWork => {
            return Err(denied(
                "The factory asks this by itself when a task would start there. Choose its repository.",
            ));
        }
        DecisionKind::Brief => {
            return Err(denied("The factory asks this by itself when the Architect has written the brief."));
        }
        DecisionKind::WrongRepository => {
            return Err(denied("Whoever builds the task says that it belongs elsewhere. The factory asks the person."));
        }
        DecisionKind::Ticket => {
            return Err(denied("Nobody links a ticket by hand. Find it, then use linkTicket or noTicket."));
        }
        _ => {}
    }
    for id in new.blocks.iter().chain(&new.task) {
        work::get(c.state, *id)?;
    }
    if let Some(same) = c.state.waiting().find(|d| d.question == question && d.task == new.task) {
        c.made = Some(same.id.clone());
        c.next = Some("This question already waits for the person.".into());
        return Ok(());
    }
    let mut ids = BTreeSet::new();
    if new.options.iter().any(|o| o.id.trim().is_empty() || o.label.trim().is_empty() || !ids.insert(&o.id)) {
        return Err(IdeError::invalid("Every option needs its own id and a label"));
    }
    let by = c.author();
    let mut d = blank(new.kind, new.task, question);
    d.by = by;
    d.recommendation = new.recommendation;
    d.why = new.why;
    d.impact = new.impact;
    d.diff = new.diff;
    d.blocks = new.blocks;
    d.options = if !new.options.is_empty() {
        new.options
    } else if new.kind == DecisionKind::Stuck {
        vec![option(RETRY, "Try Again", "", false), option(STOP, "Set Aside", "", false)]
    } else {
        vec![
            option(ALLOW, "Allow", "", false),
            option(CHANGES, "Ask for Changes", "Tell me what should be different.", false),
            option(DECLINE, "Decline", "", false),
        ]
    };
    if d.options.len() < 2 {
        return Err(IdeError::invalid("A question needs at least two options"));
    }
    if let Some(id) = new.task {
        let task = work::get(c.state, id)?;
        if task.is_aside() {
            return Err(IdeError::invalid(format!("#{id} is set aside. Take it back first.")));
        }
        if new.kind == DecisionKind::Stuck && matches!(task.card.state, TaskState::Done | TaskState::NeedsYou) {
            return Err(IdeError::invalid(format!("Nobody works on #{id} now.")));
        }
        let at_work = matches!(task.card.state, TaskState::Building | TaskState::Testing);
        // Work that does not need the answer goes on.
        let waits = task.card.state == TaskState::Planned
            || at_work && d.blocks.contains(&id)
            || new.kind == DecisionKind::Stuck;
        if waits && !task.is_mirror() {
            // What is on its way already comes to its end; the rest needs the answer.
            let _ = work::stop_merge(c, id);
            work::keep_in(c, id);
            work::wait_for_person(c, id);
        }
        c.task = Some(id);
    }
    let asked = put(c, d);
    let message = c.state.messages.iter().rfind(|m| m.decision.as_ref() == Some(&asked)).map(|m| m.id.clone());
    if let Some(message) = message {
        talk::wrote(c, &message);
    }
    c.next = Some("The person has been asked. Go on with everything that does not need the answer.".into());
    Ok(())
}

pub(super) fn decide(c: &mut Change<'_>, id: &str, revision: u32, chosen: &str, note: Option<String>) -> IdeResult<()> {
    let at = c
        .state
        .decisions
        .iter()
        .position(|d| d.id == id)
        .ok_or_else(|| IdeError::not_found("There is no such question"))?;
    let d = c.state.decisions[at].clone();
    c.task = d.task;
    if d.revision != revision {
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            format!(
                "This question has changed since you read it (revision {}, you have {revision}). Read it again.",
                d.revision
            ),
        ));
    }
    match d.state {
        DecisionState::Waiting => {}
        DecisionState::Answered => return Err(IdeError::invalid("This question already has its answer.")),
        DecisionState::Withdrawn => return Err(IdeError::invalid("This question no longer needs an answer.")),
    }
    let option = d.options.iter().find(|o| o.id == chosen).cloned();
    // A question may have an option of this name; with words it still is their own answer.
    let worded = note.as_ref().is_some_and(|n| !n.trim().is_empty());
    let own = chosen == OWN && c.is_person() && (option.is_none() || worded);
    let option = option.filter(|_| !own);
    if option.is_none() && !own {
        let ids: Vec<&String> = d.options.iter().map(|o| &o.id).collect();
        return Err(IdeError::invalid(format!("“{chosen}” is not one of the answers: {}", listed(&ids))));
    }
    if let Some(task) = d.task.filter(|_| chosen == OPEN && d.id.starts_with("merge-")) {
        // It decides nothing yet.
        return work::take_merge(c, task);
    }
    let note = note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
    if (chosen == CHANGES || own) && note.is_none() {
        return Err(IdeError::invalid(if own { "Say what you want instead" } else { "Say what to change" }));
    }
    if d.kind == DecisionKind::FirstWork {
        let before = c.state.book.unplaced.clone();
        repositories::decided(c, &d, chosen, note.as_deref())?;
        return d.repository.as_deref().map_or(Ok(()), |r| brief::refused(c, r, &before));
    }
    if d.kind == DecisionKind::Brief {
        return brief::decided(c, &d, chosen, note.as_deref());
    }
    let now = c.now_ms;
    let record = &mut c.state.decisions[at];
    record.state = DecisionState::Answered;
    record.answer = Some(chosen.into());
    record.answered_ms = Some(now);
    record.revision += 1;

    let text = match (&option, &note) {
        (Some(option), Some(note)) => format!("{}: {note}", option.label),
        (Some(option), None) => format!("{}.", option.label.trim_end_matches('.')),
        (None, note) => note.clone().unwrap_or_default(),
    };
    let message = talk::say(c, d.task, MessageKind::Decision, "You", &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.decision = Some(d.id.clone());
    }
    c.message = Some(message.clone());

    if let Some(task) = d.task.filter(|_| d.kind == DecisionKind::WrongRepository) {
        return moved::answered(c, task, chosen);
    }
    if commits::answered(c, &d, chosen)? {
        return Ok(());
    }
    if limits::answered(c, &d, chosen)? {
        return Ok(());
    }
    if let Some(task) = d.task.filter(|_| quick::is_question(&d)) {
        return quick::answered(c, &d, task, chosen, note.as_deref(), &message);
    }
    if let Some(task) = d.task.filter(|_| d.id.starts_with(BRANCH) && !own) {
        return work::branch_answered(c, task, chosen == OWN);
    }
    if let Some(grant) = d.id.strip_prefix("grant-") {
        return access::person_answered(c, grant, chosen == ALLOW, note.as_deref());
    }
    if d.task.is_none() && d.id.starts_with("goal-") {
        if chosen == KEEP {
            if d.id == GOAL_STILL {
                super::goal::close_as_it_is(c);
            }
            super::goal::keep(c);
            return Ok(());
        }
        // The words below go to the Lead, who turns them into work.
        c.state.book.closing = None;
        super::goal::told(c);
    }
    match (d.kind, d.task) {
        (DecisionKind::Result, Some(task)) if d.id.starts_with("result-") => {
            let candidate = d.id.rsplit('-').next().unwrap_or_default().to_owned();
            match chosen {
                KEEP => work::keep(c, task, &candidate)?,
                TEST => quick::test_properly(c, task)?,
                DROP => quick::drop_task(c, task, &d.id)?,
                CHANGES | OWN => work::ask_changes(c, task, note.as_deref().unwrap_or_default())?,
                _ => work::set_aside(c, task, "You stopped it. What was built is kept.")?,
            }
            return Ok(());
        }
        (DecisionKind::PullRequest, Some(task)) => {
            let candidate = d.id.rsplit('-').next().unwrap_or_default().to_owned();
            match chosen {
                // It goes out with the commits as they are then.
                OPEN if work::waits_for_commits(c, task) => {}
                OPEN if d.id.starts_with("abandoned-") => review::open_again(c, task)?,
                OPEN => review::open(c, task, &candidate)?,
                CHANGES => work::ask_changes(c, task, note.as_deref().unwrap_or_default())?,
                _ => work::set_aside(c, task, "You stopped it. What was built is kept.")?,
            }
            return Ok(());
        }
        (DecisionKind::Stuck, Some(task)) if d.id.starts_with("merge-") => {
            let how = match chosen {
                MERGED => work::Merge::ByPerson,
                TAKE_BRANCH => work::Merge::KeepBranch,
                TAKE_TASK => work::Merge::KeepTask,
                _ => work::Merge::ByBuilder,
            };
            work::merge_answered(c, task, how, note.as_deref())?;
            return Ok(());
        }
        (DecisionKind::Stuck, Some(task)) => match chosen {
            STOP => {
                work::set_aside(c, task, note.as_deref().unwrap_or("You set it aside."))?;
                return Ok(());
            }
            _ => {
                if let Some(t) = c.state.tasks.get_mut(&task) {
                    t.attempts = 0;
                }
                c.state.book.stuck.remove(&task);
                work::go_back_to_work(c, task);
            }
        },
        (_, Some(task)) => after_answer(c, &d, task, chosen)?,
        (_, None) => {}
    }
    if chosen == NEXT_STAGE {
        c.state.stage += 1;
    }
    // Whoever asked goes on with the answer. The factory's own question about a quick task is not the Lead's.
    let quick = d.task.and_then(|t| c.state.tasks.get(&t)).is_some_and(|t| t.quick.is_some());
    let lead = || talk::lead_name(c.state).filter(|_| !quick);
    let asker = if c.state.member(&d.by).is_some() { Some(d.by.clone()) } else { lead() };
    if let Some(asker) = asker {
        talk::send(c, &message, &asker, Some(&asker), DeliveryState::Queued, None);
    }
    Ok(())
}

/// What a task does once the Lead's question about it is answered.
fn after_answer(c: &mut Change<'_>, d: &Decision, task: u32, chosen: &str) -> IdeResult<()> {
    let now = c.now_ms;
    // A task that is done meanwhile needs no access any more.
    let done = c.state.tasks.get(&task).is_none_or(|t| t.card.state == TaskState::Done);
    if chosen == ALLOW && d.kind == DecisionKind::Protected && !done {
        let files = d.diff.as_deref().map(diff_files).unwrap_or_default();
        access::give(c, task, &d.by, files, &d.question);
    }
    let Some(t) = c.state.tasks.get_mut(&task) else { return Ok(()) };
    if t.card.state != TaskState::NeedsYou {
        return Ok(());
    }
    if chosen == DECLINE {
        // Refused while it is being merged: the question waits until that is over.
        return work::set_aside(c, task, "You declined it.");
    }
    if d.kind == DecisionKind::Publish {
        // The factory has no way to publish and never claims it did.
        t.card.hold = Some(TaskHold {
            reason: HoldReason::Blocked,
            text: "You said yes. Publishing itself is done by you, not by the factory.".into(),
            since_ms: now,
        });
        return Ok(());
    }
    work::go_back_to_work(c, task);
    Ok(())
}

/// Files a unified diff changes.
fn diff_files(diff: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in diff.lines() {
        let Some(path) = line.strip_prefix("+++ ").or_else(|| line.strip_prefix("--- ")) else { continue };
        let path = path.split('\t').next().unwrap_or(path).trim();
        let path = path.strip_prefix("a/").or_else(|| path.strip_prefix("b/")).unwrap_or(path);
        if path != "/dev/null"
            && let Some(path) = policy::plain_path(path)
            && !policy::overlap(policy::AGREEMENT, &path)
            && !out.contains(&path)
        {
            out.push(path);
        }
    }
    out
}

// ---------------------------------------------------------------------------------------------
// The Lead's record

/// Records something the Lead decided, with its Undo where the engine knows one.
pub(super) fn did(
    c: &mut Change<'_>,
    task: Option<u32>,
    what: &str,
    why: &str,
    would_ask: Option<String>,
    undo: Option<Undo>,
) -> String {
    did_in(c, task, task, what, why, would_ask, undo)
}

/// [`did`], said in the conversation of `said_in` (`None`: the talk with the Lead).
pub(super) fn did_in(
    c: &mut Change<'_>,
    said_in: Option<u32>,
    task: Option<u32>,
    what: &str,
    why: &str,
    would_ask: Option<String>,
    undo: Option<Undo>,
) -> String {
    let author = c.author();
    did_by(c, &author, said_in, task, what, why, would_ask, undo)
}

/// [`did_in`], by a member the host acts for.
#[allow(clippy::too_many_arguments)]
pub(super) fn did_by(
    c: &mut Change<'_>,
    author: &str,
    said_in: Option<u32>,
    task: Option<u32>,
    what: &str,
    why: &str,
    would_ask: Option<String>,
    undo: Option<Undo>,
) -> String {
    let id = talk::new_id();
    c.state.changes.push(LeadChange {
        id: id.clone(),
        task,
        what: what.into(),
        why: why.into(),
        would_ask,
        before: None,
        after: None,
        at_ms: c.now_ms,
        undoable: undo.is_some(),
        undone: false,
        asked: None,
        ticket: None,
    });
    if let Some(undo) = undo {
        c.state.book.undo.insert(id.clone(), undo);
    }
    c.state.book.unexplained.insert(id.clone());
    let message = talk::say(c, said_in, MessageKind::Change, author, what);
    if let Some(m) = c.state.message_mut(&message) {
        m.change = Some(id.clone());
    }
    id
}

/// What the Lead's change `id` replaced, and by what, as the person reads it.
pub(super) fn shows(c: &mut Change<'_>, id: &str, before: Option<String>, after: Option<String>) {
    if let Some(ch) = c.state.changes.iter_mut().find(|ch| ch.id == id) {
        ch.before = before;
        ch.after = after;
    }
}

/// The Lead's own words about a decision. Right after a change they explain that one, so the
/// record has one entry with a working Undo.
pub(super) fn record(
    c: &mut Change<'_>,
    task: Option<u32>,
    what: &str,
    why: &str,
    would_ask: Option<String>,
) -> IdeResult<()> {
    let (what, why) = (what.trim(), why.trim());
    if what.is_empty() || why.is_empty() {
        return Err(IdeError::invalid("Say what you decided and why"));
    }
    if let Some(task) = task {
        work::get(c.state, task)?;
    }
    c.task = task;
    let now = c.now_ms;
    let open = &c.state.book.unexplained;
    let recent = c
        .state
        .changes
        .iter_mut()
        .rev()
        .take_while(|ch| now - ch.at_ms <= EXPLAIN_MS)
        .find(|ch| ch.task == task && !ch.undone && open.contains(&ch.id));
    let id = match recent {
        Some(ch) => {
            ch.what = what.into();
            ch.why = why.into();
            ch.would_ask = would_ask.or(ch.would_ask.take());
            let id = ch.id.clone();
            if let Some(m) = c.state.messages.iter_mut().rev().find(|m| m.change.as_deref() == Some(&id)) {
                m.text = what.into();
            }
            id
        }
        None => did(c, task, what, why, would_ask, Some(Undo::Ask)),
    };
    c.state.book.unexplained.remove(&id);
    c.made = Some(id);
    if let Some(task) = task {
        c.touch(task);
    }
    Ok(())
}

pub(super) fn undo(c: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let change = c
        .state
        .changes
        .iter()
        .find(|ch| ch.id == id)
        .cloned()
        .ok_or_else(|| IdeError::not_found("There is no such record"))?;
    c.task = change.task;
    if change.undone {
        return Ok(());
    }
    if !change.undoable {
        return Err(IdeError::unavailable("This can't be undone by itself. Tell the Lead what you want instead."));
    }
    if !limits::undo(c, id)? {
        let undo = c.state.book.undo.remove(id).unwrap_or(Undo::Ask);
        take_back(c, &change, undo)?;
    }
    if let Some(ch) = c.state.changes.iter_mut().find(|ch| ch.id == id) {
        ch.undone = true;
    }
    heal::removed(c, id)?;
    c.state.book.unexplained.remove(id);
    heal::tell(c);
    let message = talk::say(c, change.task, MessageKind::Notice, "You", &format!("Undone: {}", change.what));
    if let Some(lead) = talk::lead_name(c.state) {
        talk::send(c, &message, "Lead", Some(&lead), DeliveryState::ForInformation, None);
    }
    c.message = Some(message);
    if let Some(task) = change.task {
        c.touch(task);
    }
    Ok(())
}

fn take_back(c: &mut Change<'_>, change: &LeadChange, undo: Undo) -> IdeResult<()> {
    match undo {
        Undo::Added { task } => {
            // Kept off the board rather than erased: its conversation may hold something.
            let t = work::get(c.state, task)?;
            if t.card.state == TaskState::Done {
                return Err(IdeError::unavailable(format!("#{task} is done. Go back to an earlier version instead.")));
            }
            work::set_aside(c, task, "You took it back.")
        }
        Undo::Edited { task, before, after } => work::undo_edit(c, task, &before, &after),
        Undo::Ordered { before, after } => work::undo_order(c, &before, &after),
        Undo::Aside { task } => work::take_back(c, task),
        Undo::TakenBack { task, reason } => work::set_aside(c, task, &reason),
        Undo::Model { member, before, effort, after } => {
            team::undo_model(c, &member, before, effort, &after);
            Ok(())
        }
        Undo::Specialist { member } => team::dismiss(c, &member),
        Undo::Ticket { task } => review::unlink(c, task),
        Undo::Closed { task } => on_word::open_again(c, task),
        Undo::Moved { ticket, from, .. } => on_word::is_back(c, &ticket, &from),
        Undo::Work { ticket, work } => worked::unlink(c, &ticket, &work),
        Undo::Lesson { lesson } => learn::forget(c, &lesson),
        Undo::Placed { task, before, after, ruled_out } => {
            repositories::undo_place(c, task, before, after.as_deref(), ruled_out)
        }
        Undo::Dropped { task } => quick::bring_back(c, task),
        // Nothing else keeps it.
        Undo::Standing => Ok(()),
        Undo::SkillOff { skill } => heal::skill_on(c, &skill),
        Undo::Ask => {
            let text = format!("Please take this back: {}", change.what);
            let message = talk::say(c, change.task, MessageKind::Handoff, "You", &format!("@Lead {text}"));
            let lead =
                talk::lead_name(c.state).ok_or_else(|| IdeError::unavailable("There is no Lead to take it back"))?;
            talk::send(c, &message, "Lead", Some(&lead), DeliveryState::Queued, None);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::{lead, project};
    use crate::state::TaskRecord;

    /// The board and the task's menu say it like this too.
    #[test]
    fn the_answer_that_sets_a_task_aside_has_the_name_of_the_action() {
        let mut state = project(1, 1);
        for id in 1..=3 {
            state.tasks.insert(id, TaskRecord::new(id, "Refuse orders after closing", 0.0));
        }
        let actor = lead();
        let mut c = Change::new(&mut state, &actor, 1e12);
        abandoned(&mut c, 1, 8768);
        stuck(&mut c, Some(2), "It failed twice.");
        let asked = NewDecision {
            kind: DecisionKind::Stuck,
            task: Some(3),
            question: "What now?".into(),
            recommendation: None,
            why: None,
            impact: vec![],
            options: vec![],
            diff: None,
            blocks: vec![],
        };
        ask(&mut c, asked).unwrap();
        let stops = c.state.decisions.iter().flat_map(|d| &d.options).filter(|o| o.id == STOP);
        assert_eq!(stops.map(|o| o.label.as_str()).collect::<Vec<_>>(), ["Set Aside"; 3]);
    }

    #[test]
    fn a_proposed_diff_names_its_files() {
        let diff = "--- a/src/pay/hold.ts\n+++ b/src/pay/hold.ts\n@@ -1 +1 @@\n--- not a path\n+++ /dev/null\n+++ b/.openidea/factory/plan.md\n";
        assert_eq!(diff_files(diff), ["src/pay/hold.ts", "not a path"]);
    }
}
