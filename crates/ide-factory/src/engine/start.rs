//! The first record of a factory, from the accepted review, and what was written into the
//! agreement's files by hand.

use super::{members_of, parts, quick, talk, work};
use crate::change::Change;
use crate::files::Card;
use crate::limits;
use crate::model::*;
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use std::collections::BTreeSet;

/// Why a card of the plan waits after a start without tasks. The board finds such a card by these words.
const LEFT: &str = "The factory started without tasks.";

/// The record an accepted review begins with. `without_tasks`: the plan's open cards are set aside.
pub(crate) fn begin(title: &str, setup: &Setup, without_tasks: bool, now: f64) -> State {
    let mut state = State::new(&setup.id, title, &setup.kind.id);
    state.kind_from = setup.kind_from.clone();
    state.external = setup.external;
    state.plan = Plan { revision: 1, approved_ms: Some(now), changes: Vec::new(), met: None, ..setup.plan.clone() };
    state.delegation = setup.delegation.clone();
    state.team = setup.team.clone();
    state.limits = setup.limits.clone();
    state.ledger.owner = Some(setup.limits.clone());
    state.usage = limits::no_usage(&setup.limits);
    state.sources = setup.sources.clone();
    state.skills = setup.skills.clone();
    state.design_local.way = Some(setup.design.clone());
    state.members = members_of(&state.team, &state.limits);
    state.started_ms = Some(now);
    state.seen_ms = now;
    state.alive_ms = now;
    let found = numbered(setup);
    for (id, found) in &found {
        if let Some(mut task) = taken_over(*id, found, now) {
            if !task.is_mirror() && task.card.state != TaskState::Done {
                quick::follow(&state, &mut task);
            }
            if without_tasks && !task.is_mirror() && task.card.state != TaskState::Done {
                work::set_hold(&mut task, now, Some((HoldReason::SetAside, LEFT.into())));
            }
            state.tasks.insert(*id, task);
        }
        state.next_task = state.next_task.max(id + 1);
    }
    for (place, id) in in_order(&state, &found).into_iter().enumerate() {
        if let Some(task) = state.tasks.get_mut(&id) {
            task.card.order = place as u32 + 1;
        }
    }
    // A project with finished work is past its first journey.
    let building = state.tasks.values().any(|t| t.card.state == TaskState::Done);
    let stages = setup.kind.stages.len().max(1) as u32;
    state.stage = if building { 4 } else { 2 }.min(stages - 1);
    limits::refresh(&mut state, now);
    state
}

/// The accepted cards with the numbers the plan showed for them.
fn numbered(setup: &Setup) -> Vec<(u32, &FoundTask)> {
    let accepted: Vec<&FoundTask> = setup.found.iter().filter(|f| f.accepted).collect();
    let given: BTreeSet<u32> = accepted.iter().filter_map(|f| f.number).filter(|n| *n > 0).collect();
    let whole = given.len() == accepted.len();
    (1..).zip(accepted).map(|(place, f)| (f.number.filter(|_| whole).unwrap_or(place), f)).collect()
}

/// The open cards as the plan has them: the team's in its order, then everything else.
fn in_order(state: &State, found: &[(u32, &FoundTask)]) -> Vec<u32> {
    let mut open: Vec<(bool, u32, u32)> = found
        .iter()
        .filter_map(|(id, f)| Some((state.tasks.get(id)?, f)))
        .filter(|(t, _)| t.card.state != TaskState::Done)
        .map(|(t, f)| (t.is_mirror(), f.order.unwrap_or(u32::MAX), t.card.id))
        .collect();
    open.sort_unstable();
    open.into_iter().map(|(_, _, id)| id).collect()
}

/// Whether a found ticket is on the person's own list in the tracker, or they have begun it.
fn is_theirs(found: &FoundTask) -> bool {
    let yours = |e: &FoundEvidence| e.kind == EvidenceKind::Ticket && e.meta.as_deref() == Some("yours");
    found.work.is_some() || found.assignee.is_some() || found.evidence.iter().any(yours)
}

/// A card of the project's history, with whoever had it: only what the person gave the team is the
/// team's. `None` for open work that has no card of its own here. What nobody recorded is not claimed.
fn taken_over(id: u32, found: &FoundTask, now: f64) -> Option<TaskRecord> {
    let mut task = TaskRecord::new(id, &found.title, now);
    task.card.size = found.size;
    task.card.priority = found.priority;
    task.card.external = found.sources.first().cloned();
    let source = found.key.as_ref().and_then(|key| found.sources.iter().find(|s| s.label == *key));
    if let Some(source) = source {
        task.card.external = Some(source.clone());
    }
    let done = found.state >= FoundState::Delivered;
    if done {
        task.card.state = TaskState::Done;
        if !found.who.trim().is_empty() {
            task.card.people = vec![found.who.clone()];
        }
    }
    let checks = if found.checks.iter().any(|t| !t.trim().is_empty()) { &found.checks } else { &found.drafted };
    task.checks = work::new_checks(&[], checks);
    if done {
        for check in &mut task.checks {
            check.note = Some("Before the factory started.".into());
        }
    }
    if !done && found.whose != FoundWhose::Team {
        if found.whose == FoundWhose::Other {
            return None;
        }
        task.card.state = found.column;
        match (&found.key, &found.work) {
            (Some(key), _) if is_theirs(found) => {
                task.checks.clear();
                task.card.mirror = Some(Mirror {
                    kind: MirrorKind::Assigned,
                    key: key.clone(),
                    status: found.status.clone().unwrap_or_default(),
                    category: None,
                    issue_type: None,
                    assignee: found.assignee.clone(),
                    updated: None,
                    pull_requests: Vec::new(),
                    comments: None,
                    gone: false,
                    parent: None,
                });
            }
            // Its checks are drafts until the person hands it over.
            (None, Some(own)) => task.card.own = Some(own.clone()),
            _ => return None,
        }
        return Some(task);
    }
    task.card.line = match found.state {
        FoundState::ToDo => String::new(),
        FoundState::Started => "Begun before the factory started.".into(),
        FoundState::Delivered => "Delivered before the factory started. Nothing recorded shows it was checked.".into(),
        FoundState::Verified => "Done and checked before the factory started.".into(),
    };
    // Accepting the review approves them.
    task.checks_locked = !task.checks.is_empty();
    if done {
        return Some(task);
    }
    if let Some(key) = &found.key {
        let url = source.and_then(|s| s.url.clone());
        task.ticket = Some(Ticket { key: key.clone(), title: found.title.clone(), kind: None, url });
        task.card.ticket = Some(key.clone());
        task.goal = format!(
            "Jira ticket {key}: {}. Read it with jira_read_issue; it is the source of what to build.",
            found.title
        );
    }
    if let Some(own) = &found.work {
        go_on(&mut task, own);
    }
    Some(task)
}

/// The team goes on from what somebody has begun: from its commits, on a branch of the team's own.
fn go_on(task: &mut TaskRecord, own: &OwnWork) {
    task.start_commit = own.commit.clone().filter(|_| own.commits > 0);
    let what = match own.kind {
        OwnWorkKind::Branch => format!("The branch {} has work on it already", own.label),
        OwnWorkKind::PullRequest => format!("{} has work on it already", own.label),
        OwnWorkKind::Conversation => format!("It was begun in the conversation “{}”", own.label),
    };
    let look = if task.start_commit.is_some() { " Your copy starts with it: look at that first." } else { "" };
    let title =
        if task.goal.is_empty() { format!("{}. ", task.card.title.trim_end_matches('.')) } else { String::new() };
    let before = if task.goal.is_empty() { String::new() } else { format!("{} ", task.goal) };
    task.goal = format!("{before}{title}{what}.{look}");
}

/// What the person is told about their own work when the team goes on from it.
fn goes_on(own: &OwnWork) -> String {
    let mut text = match (own.commits, &own.commit) {
        (0, _) => "It starts in its own copy. Your files stay as they are.".to_owned(),
        (_, None) => "Its commits are not on this computer, so it starts from the project's branch.".to_owned(),
        (1, _) => "It goes on from your commit, in its own copy. Your branch stays as it is.".to_owned(),
        (n, _) => format!("It goes on from your {n} commits, in its own copy. Your branch stays as it is."),
    };
    match own.uncommitted {
        0 => {}
        1 => text.push_str(" 1 file you have not committed is not taken along."),
        n => text.push_str(&format!(" {n} files you have not committed are not taken along.")),
    }
    text
}

/// The person gives work of their own to the team: a branch, a conversation or a pull request. It
/// becomes planned work that starts from their commits; what they have stays where it is.
pub(super) fn hand_over_own(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let own = work::get(c.state, id)?.card.own.clone();
    let own = own.ok_or_else(|| IdeError::invalid(format!("#{id} is the team's already.")))?;
    if own.commits > 0 && own.commit.is_none() {
        return Err(IdeError::invalid(format!(
            "The commits of {} are not on this computer. Fetch the branch, then hand it over.",
            own.label
        )));
    }
    let order = c.state.tasks.values().map(|t| t.card.order).max().unwrap_or(0) + 1;
    if work::get(c.state, id)?.is_aside() {
        work::bring_back(c, id);
    }
    let task = work::get_mut(c.state, id)?;
    task.card.own = None;
    go_on(task, &own);
    // Handing it over approves the checks it was drafted with.
    task.checks_locked = !task.checks.is_empty();
    let bare = task.checks.is_empty();
    task.card.order = order;
    task.card.line.clear();
    work::enter(task, TaskState::Planned, now);
    task.card.revision += 1;
    talk::say(c, Some(id), MessageKind::Notice, "Factory", &goes_on(&own));
    c.touch(id);
    c.task = Some(id);
    c.next = bare.then(|| format!("Write the checks of #{id}: it can't start without them."));
    Ok(())
}

/// Whether a start without tasks set it aside, or the story it is a part of, and nobody chose it since.
pub(crate) fn is_left(state: &State, task: &TaskRecord) -> bool {
    let left = |t: &TaskRecord| t.is_aside() && t.card.hold.as_ref().is_some_and(|h| h.text == LEFT);
    let whole = task.card.part_of.and_then(|p| state.tasks.get(&p));
    left(task) || task.is_aside() && whole.is_some_and(left)
}

/// A story approved before a start without tasks waits for the person like the cards of the plan.
pub(crate) fn leave(c: &mut Change<'_>, id: u32) -> IdeResult<()> {
    if c.state.book.person_chooses.is_some() { work::set_aside(c, id, LEFT) } else { Ok(()) }
}

/// The person took a card back. After a start without tasks that is how they choose it.
pub(super) fn chosen(c: &mut Change<'_>, id: u32) {
    let writes = c.state.tasks.get(&id).is_some_and(quick::writes_checks);
    if c.state.book.person_chooses.is_some() || writes {
        ask_for_checks(c, id);
    }
}

/// The person gave the team a card that can't start before the Lead writes its checks, or wants what is built
/// tested properly: the Lead is told.
/// Where the person chooses the tasks it is asked for nothing else.
pub(super) fn ask_for_checks(c: &mut Change<'_>, id: u32) {
    let Some(task) = c.state.tasks.get(&id) else { return };
    let begun = quick::writes_checks(task);
    let waits = task.card.state == TaskState::Planned && !task.is_aside() && !task.is_mirror();
    if !waits && !begun || !task.work_steps.checks || !task.checks.is_empty() || parts::is_parent(task) {
        return;
    }
    let title = &task.card.title;
    let mut text = if begun {
        format!("The person wants #{id} “{title}” tested properly. Read what is on its branch and write its checks.")
    } else {
        format!("The person gave the team #{id} “{title}”. It can't start before you write its checks.")
    };
    let mut unsure = Vec::new();
    if let Some(open) = &mut c.state.book.person_chooses {
        text.push_str(" They choose the tasks themselves: add no other one, and leave the rest of the board as it is.");
        unsure = std::mem::take(open);
    }
    if !unsure.is_empty() {
        text.push_str(&format!(
            "\nThe project's history left this open and the person could not tell. Look into it only where it matters \
             for #{id}:\n{}",
            unsure.join("\n")
        ));
    }
    talk::tell_lead(c, Some(id), &text);
}

/// What the first change says and causes. A start `without_tasks` asks nothing of anybody.
pub(crate) fn activated(c: &mut Change<'_>, setup: &Setup, without_tasks: bool) {
    let inspects = c.state.external == ExternalMode::Inspect;
    if !inspects {
        talked(c, setup);
        let text = if without_tasks {
            "The factory is running. No task is started. Hand a card to the team or create a task."
        } else {
            "You started the team."
        };
        talk::say(c, None, MessageKind::Notice, "Factory", text);
    }
    let found = numbered(setup);
    for (id, found) in &found {
        let Some(task) = c.state.tasks.get(id) else { continue };
        let team = !task.is_mirror() && task.card.state != TaskState::Done;
        let origin = found.origin.trim().trim_end_matches('.');
        let mut text = format!("Taken over from the project's history: {origin}.");
        if !found.commits.is_empty() {
            let commits: Vec<String> = found.commits.iter().map(|h| h.chars().take(9).collect()).collect();
            text.push_str(&format!(" Commits: {}.", commits.join(", ")));
        }
        if found.partial {
            text.push_str(" A part of its history is missing.");
        }
        talk::say(c, Some(*id), MessageKind::Notice, "Factory", &text);
        if let Some(own) = found.work.as_ref().filter(|_| team) {
            talk::say(c, Some(*id), MessageKind::Notice, "Factory", &goes_on(own));
        }
    }
    c.effect(None, EffectKind::ResolveSkills);
    if inspects {
        return;
    }
    // What the person could not tell comes before the plan: it may change which cards there are.
    let unsure: Vec<String> =
        setup.corrections.iter().filter(|k| k.unsure).map(|k| unsure_line(c.state, setup, k)).collect();
    if without_tasks {
        c.state.book.person_chooses = Some(unsure);
        return;
    }
    if !unsure.is_empty() {
        talk::tell_lead(
            c,
            None,
            &format!(
                "Look into this first. The project's history left it open and the person could not tell:\n{}\n\
                 Find out from the repository, correct the cards and record what you decided.",
                unsure.join("\n")
            ),
        );
    }
    let teams = |t: &&TaskRecord| t.card.state != TaskState::Done && !t.is_mirror();
    let open = c.state.tasks.values().filter(teams).count();
    let bare = c.state.tasks.values().filter(teams).filter(|t| t.work_steps.checks && t.checks.is_empty()).count();
    let mut text = String::from("The plan is approved and the factory is running.");
    text.push_str(if open == 0 && !c.state.delegation.steps.checks {
        " There is no task yet: break the plan into the first ones."
    } else if open == 0 {
        " There is no task yet: break the plan into the first ones, each with checks a Tester can run."
    } else {
        " Put Planned in order and add what the plan still lacks."
    });
    if bare > 0 {
        text.push_str(&format!(
            " {} without checks and can't start before you write them.",
            super::view::count(bare, "task is", "tasks are")
        ));
    }
    // They have no card, and the Lead would find them again and plan them.
    let kept: Vec<&str> = found
        .iter()
        .filter(|(id, f)| f.whose == FoundWhose::You && !c.state.tasks.contains_key(id))
        .map(|(_, f)| f.title.as_str())
        .collect();
    if !kept.is_empty() {
        text.push_str(&format!(" The person left these out of the team's plan: {}.", kept.join("; ")));
    }
    talk::tell_lead(c, None, &text);
    super::goal::told(c);
}

/// What was said while the plan was made goes on as the talk with the Lead.
fn talked(c: &mut Change<'_>, setup: &Setup) {
    let lead = talk::lead_name(c.state).unwrap_or_else(|| "Lead".into());
    for line in setup.talk.iter().filter(|l| !l.pending && !l.text.trim().is_empty()) {
        let author = if line.who == "You" { "You" } else { lead.as_str() };
        let id = talk::say(c, None, MessageKind::Text, author, &line.text);
        if let Some(message) = c.state.message_mut(&id) {
            message.at_ms = line.at_ms.min(c.now_ms);
        }
    }
}

fn unsure_line(state: &State, setup: &Setup, k: &Correction) -> String {
    let found = numbered(setup);
    let cards: Vec<String> = k
        .tasks
        .iter()
        .filter_map(|id| found.iter().find(|(_, f)| f.id == *id))
        .map(|(id, _)| *id)
        .filter(|id| state.tasks.contains_key(id))
        .map(|id| format!("#{id}"))
        .collect();
    let mut line = format!("- {}", k.question.trim());
    if !cards.is_empty() {
        line.push_str(&format!(" ({})", cards.join(", ")));
    }
    if !k.evidence.is_empty() {
        line.push_str(&format!(" What was found: {}.", k.evidence.join("; ").trim_end_matches('.')));
    }
    line
}

/// Takes over what somebody wrote into a card file, as far as the card is still open: it has not
/// started and its checks are not approved. Where it may work and what it waits for is decided
/// in the app only. Returns whether the file now says what the record says.
pub(crate) fn adopt(c: &mut Change<'_>, card: &Card) -> bool {
    let Some(task) = c.state.tasks.get_mut(&card.id) else { return false };
    if task.card.state != TaskState::Planned || task.started_ms.is_some() || task.is_aside() || task.is_mirror() {
        return false;
    }
    let now = Card::of(task);
    let same_places = now.may_touch == card.may_touch
        && now.must_not_touch == card.must_not_touch
        && now.after == card.after
        && now.repository == card.repository
        && now.person_judges == card.person_judges;
    if !same_places || card.title.trim().is_empty() || task.checks_locked && now.checks != card.checks {
        return false;
    }
    task.card.title = card.title.trim().into();
    task.card.size = card.size;
    task.card.priority = card.priority;
    task.goal.clone_from(&card.goal);
    task.includes.clone_from(&card.includes);
    task.excludes.clone_from(&card.excludes);
    if now.checks != card.checks {
        task.checks = super::work::new_checks(&task.checks, &card.checks);
    }
    let id = card.id;
    talk::say(c, Some(id), MessageKind::ManualEdit, "You", "Changed the card in its file.");
    true
}

/// A file of the agreement holds something the factory did not write and can't take over. It is
/// said once for each content; the file stays as it is.
pub(crate) fn edited_by_hand(c: &mut Change<'_>, path: &str, digest: &str) {
    let text = format!(
        "`{}/{path}` was changed by hand. The factory goes by its own record and leaves the file as it is. \
         Say here what should change, or delete the file to have it written again.",
        crate::policy::AGREEMENT
    );
    if c.state.book.said.get(path).is_none_or(|d| d != digest) {
        c.state.book.said.insert(path.into(), digest.into());
        talk::say(c, None, MessageKind::Notice, "Factory", &text);
    }
}

/// Something about the project's files the person should know, said once.
pub(crate) fn say_once(c: &mut Change<'_>, about: &str, text: &str) {
    if c.state.book.said.insert(about.into(), String::new()).is_none() {
        talk::say(c, None, MessageKind::Notice, "Factory", text);
    }
}
