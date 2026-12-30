//! What the clients see, worked out from the record.

use super::{overview, quick, starts_held, starts_held_for, work};
use crate::model::*;
use crate::policy::{self, MAX_WAITING};
use crate::state::{State, TaskRecord};
use crate::{briefing, design, limits};
use ide_core::IdeResult;
use std::fmt::Display;

/// Messages of the talk with the Lead a snapshot carries.
const TALK: usize = 200;
/// Answered questions a snapshot carries, for the cards that still show them.
const ANSWERED: usize = 20;
/// Finished tasks a typical time needs.
const TYPICAL_FROM: usize = 3;

// ---------------------------------------------------------------------------------------------
// Words

pub(crate) fn number_word(n: usize, capital: bool) -> String {
    const WORDS: [&str; 13] =
        ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
    match WORDS.get(n) {
        Some(word) if capital => format!("{}{}", word[..1].to_uppercase(), &word[1..]),
        Some(word) => (*word).into(),
        None => n.to_string(),
    }
}

/// "Three tasks", to begin a sentence.
pub(crate) fn count(n: usize, one: &str, many: &str) -> String {
    format!("{} {}", number_word(n, true), if n == 1 { one } else { many })
}

/// "3 files".
pub(crate) fn digits(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// "a, b and c".
pub(crate) fn listed<T: Display>(items: &[T]) -> String {
    match items {
        [] => String::new(),
        [one] => one.to_string(),
        [first @ .., last] => {
            let first: Vec<String> = first.iter().map(ToString::to_string).collect();
            format!("{} and {last}", first.join(", "))
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Cards

/// The line under a card's title.
pub(crate) fn line(state: &State, task: &TaskRecord) -> String {
    let card = &task.card;
    let stored = |or: String| if card.line.is_empty() { or } else { card.line.clone() };
    if let Some(mirror) = &card.mirror {
        return mirror_line(mirror);
    }
    if let Some(review) = &card.review
        && !task.is_aside()
    {
        return super::reviewing::line(review);
    }
    if let Some(hold) = &card.hold {
        return hold.text.clone();
    }
    if let Some(line) = quick::line(state, task) {
        return line;
    }
    if let Some(own) = card.own.as_ref().filter(|_| !task.is_closed_on_word()) {
        return stored(own_line(own));
    }
    // It moves with its parts.
    if !task.parts.is_empty() && !matches!(card.state, TaskState::NeedsYou | TaskState::Done) {
        return stored(String::new());
    }
    match card.state {
        TaskState::Planned if !card.people.is_empty() => "Starts as soon as there is room.".into(),
        TaskState::Planned => stored("Starts as soon as there is room.".into()),
        TaskState::Building => {
            if let Some(why) = state.book.trouble.get(&card.id) {
                return trouble(state, task, why);
            }
            if let Some(step) = task.step.as_ref().filter(|s| s.ended_ms.is_none()) {
                return step.text.clone();
            }
            let round = task.rounds.last().map_or(1, |r| r.number);
            stored(if round > 1 { format!("Going over it again, try {round}.") } else { talk_line(&task.goal) })
        }
        TaskState::Testing => {
            let Some(candidate) = task.candidate() else { return stored(String::new()) };
            if let Some(why) = state.book.trouble.get(&card.id) {
                return trouble(state, task, why);
            }
            if candidate.state == CandidateState::Passed {
                return match &card.pull_request {
                    Some(pr) if pr.state == PullRequestState::Open => {
                        format!("Everything passed. Adding it to pull request {}.", pr.id)
                    }
                    _ if super::review::by_pull_request(state, task.repository()) => {
                        "Everything passed. Opening its pull request.".into()
                    }
                    _ => "Everything passed. Adding it to the product.".into(),
                };
            }
            let sum = |state: CheckState| task.checks.iter().filter(|k| k.state == state).count();
            let mut parts = Vec::new();
            for (n, word) in [
                (sum(CheckState::Failed), "failed"),
                (sum(CheckState::Passed), "passed"),
                (sum(CheckState::Running), "running"),
            ] {
                if n > 0 {
                    let what = if parts.is_empty() { if n == 1 { " check" } else { " checks" } } else { "" };
                    parts.push(format!("{}{what} {word}", number_word(n, parts.is_empty())));
                }
            }
            if parts.is_empty() { stored("Being tried out.".into()) } else { format!("{}.", parts.join(", ")) }
        }
        TaskState::Review => card.pull_request.as_ref().map_or_else(|| stored(String::new()), review_line),
        TaskState::NeedsYou => match state.waiting().find(|d| d.task == Some(card.id)) {
            Some(_)
                if !task.person_judges.is_empty()
                    && task.candidate().is_some_and(|k| k.state == CandidateState::Passed) =>
            {
                format!("Built and tested. {}", task.person_judges[0])
            }
            Some(d) => d.question.clone(),
            None => stored(String::new()),
        },
        TaskState::Done if task.is_closed_on_word() => super::on_word::line(task),
        TaskState::Done => stored(match card.version {
            Some(version) => format!("Version {version}."),
            None if task.finds => talk_line(task.findings.as_deref().unwrap_or_default()),
            None => "Done before the factory started.".into(),
        }),
    }
}

/// Why its start or merge does not work, and whether it is tried again by itself.
fn trouble(state: &State, task: &TaskRecord, why: &str) -> String {
    if task.holder().is_some_and(|h| super::team::waits_for_model(state, h).is_some()) {
        return format!("{why}.");
    }
    format!("{why}. It is tried again.")
}

/// "Testing in Jira · PR 8768 merged".
fn mirror_line(mirror: &Mirror) -> String {
    if mirror.gone {
        return "No longer yours in Jira.".into();
    }
    let mut parts = vec![format!("{} in Jira", mirror.status)];
    if mirror.kind == MirrorKind::Following {
        parts.push(mirror.assignee.as_ref().map_or_else(|| "Nobody's".into(), |a| format!("{a}'s")));
    }
    if let Some(pr) = mirror.pull_requests.first() {
        let state = match pr.status.as_str() {
            "completed" => "merged",
            "abandoned" => "abandoned",
            _ if pr.draft => "draft",
            _ => "open",
        };
        parts.push(format!("PR {} {state}", pr.id));
    }
    parts.join(" · ")
}

/// "Your branch, 6 commits", "You and Claude, 3 files not committed".
fn own_line(own: &OwnWork) -> String {
    let what = match own.kind {
        OwnWorkKind::Branch => "Your branch".into(),
        OwnWorkKind::Conversation => {
            own.agent.as_ref().map_or_else(|| "Your conversation".into(), |agent| format!("You and {agent}"))
        }
        OwnWorkKind::PullRequest if own.asks_review => {
            return format!("{} asks for your review", own.author.as_deref().unwrap_or("Somebody"));
        }
        OwnWorkKind::PullRequest => "Your pull request".into(),
    };
    let mut parts = vec![what];
    if own.commits > 0 && own.kind == OwnWorkKind::Branch {
        parts.push(digits(own.commits as usize, "commit", "commits"));
    }
    if own.uncommitted > 0 {
        parts.push(digits(own.uncommitted as usize, "file not committed", "files not committed"));
    }
    if own.threads > 0 {
        parts.push(digits(own.threads as usize, "comment to answer", "comments to answer"));
    }
    parts.join(", ")
}

/// "PR 8768 · 1 approval · build running".
fn review_line(pr: &PullRequest) -> String {
    let mut parts = vec![format!("PR {}", pr.id)];
    match (pr.approvals, pr.rejections) {
        (0, 0) => parts.push("waiting for review".into()),
        (a, r) => {
            if a > 0 {
                parts.push(digits(a as usize, "approval", "approvals"));
            }
            if r > 0 {
                parts.push(digits(r as usize, "rejection", "rejections"));
            }
        }
    }
    if pr.threads > 0 {
        parts.push(digits(pr.threads as usize, "open comment", "open comments"));
    }
    parts.extend(pr.checks.clone());
    parts.join(" · ")
}

/// What the last result lacks, when it was sent back for a fault of its own.
pub(crate) fn back_for(task: &TaskRecord) -> Option<&str> {
    let candidate = task.candidate().filter(|k| k.state == CandidateState::Returned)?;
    candidate.note.as_deref().filter(|n| !work::faultless(n))
}

pub(crate) fn talk_line(goal: &str) -> String {
    super::talk::first_line(goal)
}

/// The column of a card that needs the person: they answer, and it goes on from there. A quick task stays in
/// Building until it is done.
pub(crate) fn waits_in(task: &TaskRecord) -> Option<TaskState> {
    let begun = task.quick.is_some() && task.started_ms.is_some();
    if begun && matches!(task.card.state, TaskState::NeedsYou | TaskState::Testing) {
        return Some(TaskState::Building);
    }
    if task.card.state != TaskState::NeedsYou {
        return None;
    }
    Some(match task.candidate().map(|k| k.state) {
        _ if task.card.pull_request.is_some() => TaskState::Review,
        Some(CandidateState::Passed) => TaskState::Review,
        Some(CandidateState::Testing) => TaskState::Testing,
        // A blocked ticket of someone's is work under way.
        _ if task.started_ms.is_some() || task.is_mirror() => TaskState::Building,
        _ => TaskState::Planned,
    })
}

fn card(state: &State, task: &TaskRecord) -> TaskCard {
    let mut card = TaskCard {
        line: line(state, task),
        waits_in: waits_in(task),
        brief: task.brief.as_ref().map(|b| b.state),
        kind: design::kind(state, task),
        designs: design::on_card(state, task.card.id),
        quick: quick::card(state, task),
        ..task.card.clone()
    };
    if let Some(mirror) = &mut card.mirror {
        let dropped = super::worked::dropped_pull_requests(state, &mirror.key);
        mirror.pull_requests.retain(|pr| !dropped.contains(&pr.id));
    }
    card
}

fn cards(state: &State) -> (Vec<TaskCard>, Vec<TaskCard>) {
    let (mut aside, mut board): (Vec<&TaskRecord>, Vec<&TaskRecord>) =
        state.tasks.values().filter(|t| !quick::is_dropped(t)).partition(|t| t.is_aside());
    let place = |t: &TaskRecord| match t.card.state {
        TaskState::Planned => f64::from(t.card.order),
        TaskState::Done => -t.ended_ms().unwrap_or_default(),
        _ => t.card.since_ms,
    };
    board.sort_by(|a, b| {
        a.card.state.cmp(&b.card.state).then(place(a).total_cmp(&place(b))).then(a.card.id.cmp(&b.card.id))
    });
    aside.sort_by(|a, b| b.card.since_ms.total_cmp(&a.card.since_ms));
    let mut out: Vec<TaskCard> = Vec::with_capacity(board.len());
    let mut order = 0;
    for task in board {
        let mut card = card(state, task);
        order = if out.last().is_some_and(|l| l.state == card.state) { order + 1 } else { 1 };
        card.order = order;
        out.push(card);
    }
    (out, aside.into_iter().map(|t| card(state, t)).collect())
}

fn columns(state: &State) -> Vec<ColumnState> {
    let building = in_state(state, TaskState::Building);
    let held = starts_held(state).map(|(reason, text)| {
        let free = (state.limits.builders as usize).saturating_sub(building);
        if reason == HoldReason::Decision && policy::starts_wait(state) && free > 0 {
            let places = if free == 1 {
                "One place is free.".to_owned()
            } else {
                format!("{} places are free.", number_word(free, true))
            };
            let waiting = number_word(policy::holding_starts(state), false);
            return format!("{places} Nothing new starts while {waiting} decisions wait.");
        }
        text
    });
    let column = |state, limit, held| ColumnState { state, limit, held };
    vec![
        column(TaskState::Planned, None, None),
        column(TaskState::Building, Some(state.limits.builders), held),
        column(TaskState::Testing, Some(state.limits.testers), None),
        column(TaskState::NeedsYou, Some(MAX_WAITING as u32), None),
        column(TaskState::Done, None, None),
    ]
}

pub(crate) fn in_state(state: &State, wanted: TaskState) -> usize {
    // A task that was divided is at work in its parts.
    let own = |t: &&TaskRecord| !t.is_aside() && !t.is_mirror() && t.parts.is_empty();
    state.tasks.values().filter(|t| t.card.state == wanted).filter(own).count()
}

/// The middle time from Building to Done of the last finished tasks.
fn typical(state: &State) -> Option<f64> {
    let mut done: Vec<(f64, f64)> =
        state.tasks.values().filter_map(|t| Some((t.done_ms?, t.done_ms? - t.started_ms?))).collect();
    if done.len() < TYPICAL_FROM {
        return None;
    }
    done.sort_by(|a, b| b.0.total_cmp(&a.0));
    done.truncate(20);
    let mut times: Vec<f64> = done.into_iter().map(|(_, took)| took).collect();
    times.sort_by(f64::total_cmp);
    Some(times[times.len() / 2])
}

/// Tasks somebody has to look at before they move.
pub(crate) fn stuck(state: &State) -> Vec<u32> {
    state.tasks.values().filter(|t| !t.is_aside() && work::is_held(t)).map(|t| t.card.id).collect()
}

/// Candidates a Tester sent back between two times: task, letter and the message with the result.
pub(crate) fn sent_back(state: &State, from: f64, to: f64) -> impl Iterator<Item = (&TaskRecord, &Message)> {
    state.messages.iter().filter(move |m| m.kind == MessageKind::Result && m.at_ms > from && m.at_ms <= to).filter_map(
        |m| {
            let task = state.tasks.get(&m.task?)?;
            let candidate = task.candidates.iter().find(|k| Some(&k.letter) == m.candidate.as_ref())?;
            let failed = candidate.state == CandidateState::Returned && candidate.note.is_some();
            // The last word of its Tester is the one that sent it back.
            let last = state
                .messages
                .iter()
                .rev()
                .find(|o| o.kind == MessageKind::Result && o.task == m.task && o.candidate == m.candidate)?;
            (failed && last.id == m.id && !candidate.note.as_deref().is_some_and(work::faultless)).then_some((task, m))
        },
    )
}

fn flow(state: &State, now: f64) -> Flow {
    let today = limits::day(now);
    let active = [TaskState::Building, TaskState::Testing].into_iter().any(|s| in_state(state, s) > 0);
    let next = state.tasks.values().find(|t| t.card.next);
    let ready = next.is_some();
    let flow = if state.paused {
        FlowState::Paused
    } else if next.is_some_and(|t| starts_held_for(state, t).is_some()) {
        FlowState::Held
    } else if active || ready {
        FlowState::Flowing
    } else {
        FlowState::Idle
    };
    Flow {
        state: flow,
        done_today: state.tasks.values().filter(|t| t.done_ms.is_some_and(|d| limits::day(d) == today)).count() as u32,
        sent_back: sent_back(state, now - 48.0 * 3_600_000.0, now)
            .filter(|(_, m)| limits::day(m.at_ms) == today)
            .count() as u32,
        typical_ms: typical(state),
        stuck: stuck(state),
    }
}

fn stages(state: &State, kind: &FactoryKind) -> Vec<Stage> {
    kind.stages
        .iter()
        .enumerate()
        .map(|(i, title)| Stage {
            id: title.to_lowercase().replace(' ', "-"),
            title: title.clone(),
            state: match i.cmp(&(state.stage as usize)) {
                std::cmp::Ordering::Less => StageState::Done,
                std::cmp::Ordering::Equal => StageState::Now,
                std::cmp::Ordering::Greater => StageState::Later,
            },
        })
        .collect()
}

/// The tasks somebody builds or tests now.
fn at_work(state: &State, wanted: TaskState) -> impl Iterator<Item = &TaskRecord> {
    let works = move |t: &&TaskRecord| {
        t.card.state == wanted && t.holder().is_some() && !work::is_held(t) && !t.is_aside() && !t.is_mirror()
    };
    state.tasks.values().filter(works)
}

/// Every repository the factory works in or knows, home first. Nothing while home is the only one:
/// then the window looks as it always did. The host adds where each of them is.
fn repositories(state: &State) -> Vec<RepositorySummary> {
    if !state.has_others() {
        return Vec::new();
    }
    let now = |id: Option<&str>, wanted| at_work(state, wanted).filter(|t| t.repository() == id).count() as u32;
    let home = RepositorySummary {
        id: HOME.into(),
        name: state.repository_name(None),
        home: true,
        work: RepositoryWork::Works,
        root: None,
        worktrees: None,
        terms: state.terms(None),
        reviewers: Vec::new(),
        remote: None,
        web_url: None,
        landing: match state.delegation.landing {
            LandingMode::Merge => RepositoryLanding::Merge,
            LandingMode::PullRequest { .. } => RepositoryLanding::PullRequest { provider: "azureDevOps".into() },
        },
        step: None,
        tried: Vec::new(),
        trouble: None,
        builders_now: now(None, TaskState::Building),
        testers_now: now(None, TaskState::Testing),
        cloned: false,
        revision: 0,
    };
    let other = |r: &RepositoryRecord| RepositorySummary {
        id: r.id.clone(),
        name: r.name.clone(),
        home: false,
        work: r.work,
        root: r.root.clone(),
        worktrees: None,
        terms: state.terms(Some(&r.id)),
        reviewers: r.reviewers.clone(),
        remote: r.remote.clone(),
        web_url: None,
        landing: state.book.landing.get(&r.id).cloned().unwrap_or_default(),
        step: state.book.preparing.get(&r.id).cloned(),
        tried: r.tried.clone(),
        trouble: r.trouble.clone(),
        builders_now: now(Some(&r.id), TaskState::Building),
        testers_now: now(Some(&r.id), TaskState::Testing),
        cloned: r.cloned,
        revision: r.revision,
    };
    std::iter::once(home).chain(state.repositories.iter().map(other)).collect()
}

/// The whole factory as the window shows it.
pub fn snapshot(state: &State, kind: FactoryKind, host: FactoryHost, now: f64) -> FactorySnapshot {
    let (cards, set_aside) = cards(state);
    let mut decisions: Vec<Decision> = state.waiting().cloned().collect();
    decisions
        .extend(state.decisions.iter().rev().filter(|d| d.state == DecisionState::Answered).take(ANSWERED).cloned());
    let talk: Vec<&Message> =
        state.messages.iter().filter(|m| m.task.is_none() || m.kind == MessageKind::Told).collect();
    FactorySnapshot {
        project_id: state.project_id.clone(),
        title: state.title.clone(),
        revision: state.revision,
        stages: stages(state, &kind),
        open_play_tests: if super::kind::plays(&kind) { super::kind::open_play_tests(state) } else { 0 },
        kind,
        kind_from: state.kind_from.clone(),
        host,
        external: state.external,
        paused: state.paused,
        paused_reason: state.paused_reason.clone(),
        flow: flow(state, now),
        columns: columns(state),
        cards,
        set_aside,
        members: state.members.iter().filter(|m| m.state != MemberState::Gone).cloned().collect(),
        decisions,
        briefing: briefing::briefing(state, now),
        earlier_briefings: briefing::earlier(state),
        recap: briefing::recap(state, now),
        delegation: state.delegation.clone(),
        team: state.team.clone(),
        limits: state.limits.clone(),
        usage: state.usage.clone(),
        versions: state.versions.clone(),
        repositories: repositories(state),
        network: super::network::now(state),
        machine: MachinePlaces {
            builders: at_work(state, TaskState::Building).count() as u32,
            testers: at_work(state, TaskState::Testing).count() as u32,
            builders_elsewhere: state.elsewhere.builders,
            testers_elsewhere: state.elsewhere.testers,
        },
        plan: Plan {
            changes: state.changes.iter().filter(|ch| changes_plan(state, ch)).cloned().collect(),
            ..state.plan.clone()
        },
        resumed: state.resumed.clone(),
        lead_talk: talk[talk.len().saturating_sub(TALK)..].iter().map(|m| (*m).clone()).collect(),
        sources: state.sources.clone(),
        grants: state
            .grants
            .iter()
            .filter(|g| matches!(g.state, GrantState::Waiting | GrantState::Active | GrantState::Escalated))
            .cloned()
            .collect(),
        unassigned: state.edits.iter().filter(|e| e.task.is_none()).cloned().collect(),
        lessons: state.book.lessons.iter().rev().filter(|l| !l.retired).cloned().collect(),
        // The host knows this one.
        outside: None,
        tickets: tickets(state),
        health_waiting: (crate::health::open(state, now).len()
            + crate::health::proposals(state).len()
            + crate::retro::open(state).count()) as u32,
        designs_waiting: state.design.pages.iter().filter(|p| design::waits(p)).count() as u32,
        rules_in_effect: crate::health::rules(state, now).len() as u32,
        started_ms: state.started_ms,
        start_can_be_undone: start_can_be_undone(state),
        model_trouble: super::team::model_trouble(state),
    }
}

/// Whether nothing would be lost and nobody outside has heard of the factory yet. A record that
/// doesn't say when it was started doesn't say what left the project either.
fn start_can_be_undone(state: &State) -> bool {
    // A card outside the team's flow ends without the team.
    let finished = |t: &TaskRecord| !t.is_mirror() && t.ended_ms().is_some();
    state.started_ms.is_some() && state.outward.is_none() && !state.tasks.values().any(finished)
}

/// What is known of each Jira ticket, without what was taken off it.
pub(super) fn tickets(state: &State) -> Vec<TicketNotes> {
    let mut all = state.book.tickets.clone();
    for of in &mut all {
        of.work.retain(|w| w.dropped_ms.is_none());
        of.work.iter_mut().for_each(|w| w.since_ms = None);
    }
    all
}

/// What is about the whole project or a card that is still ahead. What was decided inside
/// finished work is in its card, and what was linked to a ticket is on the ticket.
fn changes_plan(state: &State, change: &LeadChange) -> bool {
    change.task.is_none_or(|t| state.tasks.get(&t).is_some_and(|t| t.card.state != TaskState::Done && !t.is_mirror()))
}

/// Everything the opened task shows.
pub fn task(state: &State, id: u32) -> IdeResult<TaskDetail> {
    let task = work::get(state, id)?;
    let messages: Vec<Message> = state.messages.iter().filter(|m| m.task == Some(id)).cloned().collect();
    // Whoever works on it, built, tested or was asked in it.
    let named = |name: &str| {
        task.holder() == Some(name)
            || task.card.people.iter().any(|p| p == name)
            || task.candidates.iter().any(|k| k.by == name)
            || messages
                .iter()
                .any(|m| m.author == name || m.deliveries.iter().any(|d| d.member.as_deref() == Some(name)))
    };
    Ok(TaskDetail {
        card: card(state, task),
        goal: task.goal.clone(),
        includes: task.includes.clone(),
        excludes: task.excludes.clone(),
        person_judges: task.person_judges.clone(),
        may_touch: task.may_touch.clone(),
        must_not_touch: task.must_not_touch.clone(),
        checks: task.checks.clone(),
        checks_locked: task.checks_locked,
        people: state.members.iter().filter(|m| named(&m.name)).cloned().collect(),
        candidates: task.candidates.clone(),
        rounds: task.rounds.clone(),
        links: task.links.clone(),
        grants: state.grants.iter().filter(|g| g.task == id).cloned().collect(),
        decisions: state.decisions.iter().filter(|d| d.task == Some(id)).cloned().collect(),
        changes: state.changes.iter().filter(|ch| ch.task == Some(id)).cloned().collect(),
        workspace: task.workspace.clone(),
        edits: state.edits.iter().filter(|e| e.task == Some(id)).cloned().collect(),
        landing: task.landing.clone(),
        cleanup: task.cleanup.clone(),
        ticket: task.ticket.clone(),
        time_ms: task.started_ms.zip(task.done_ms).map(|(from, to)| to - from),
        findings: task.findings.clone(),
        conflict: task.conflict.clone(),
        silence: work::silence(state, task),
        // The host knows them: they are files of the project and runs on this computer.
        flows: Vec::new(),
        usage: crate::usage::of(state, id),
        review: task.review.clone(),
        steps: task.steps.clone(),
        comments: task.comments.clone(),
        moves: task.moves.clone(),
        overview: overview::shown(state, task),
        sheet: task.sheet.clone(),
        ticket_moves: task.ticket_moves.clone(),
        workspace_ms: task.workspace_ms,
        brief: task.brief.clone(),
        parts: task.parts.clone(),
        left: task.left.clone(),
        story: design::of_task(state, id),
        messages,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words() {
        assert_eq!(count(1, "task", "tasks"), "One task");
        assert_eq!(count(13, "task", "tasks"), "13 tasks");
        assert_eq!(listed(&["a", "b", "c"]), "a, b and c");
        assert_eq!(listed(&["a"]), "a");
    }
}
