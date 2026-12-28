//! The found cards as a board: what each one rests on, whose it is, which column it is in, and what
//! the team would start with. Everything about a card follows from its rows of evidence, so a row
//! that is taken off takes with it what it meant.

use super::cards::{commits_of, count, holds_work, names_ticket, short_id};
use super::evidence::*;
use super::{Placed, Understood};
use crate::model::*;
use std::collections::{BTreeMap, BTreeSet};

/// The card for tests that fail before anybody changed anything.
pub const REPAIR: &str = "repair:tests";
/// Before the hash of what the person asked for.
const ASKED: &str = "asked:";
/// How the origin of a card from a list in a document begins.
pub(super) const OPEN_ITEM: &str = "An open item in ";
/// The team starts with at most this many on its own account.
const MOST_PLANNED: usize = 3;
const MOST_ROWS: usize = 3;
const MOST_REPAIRS: usize = 8;

// ---------------------------------------------------------------------------------------------
// Rows of evidence

/// What a card rests on, the thing it is about first.
pub(super) fn rows(
    e: &Evidence,
    tickets: &[&TicketFact],
    commits: &[&CommitFact],
    sessions: &[&SessionFact],
    branches: &BTreeSet<String>,
    trees: &[&WorktreeFact],
) -> Vec<FoundEvidence> {
    let mut out: Vec<FoundEvidence> = tickets.iter().map(|t| ticket_row(t)).collect();
    out.extend(tickets.iter().filter_map(|t| comments_row(t)));

    let mut ahead: Vec<(&String, Reach)> =
        branches.iter().map(|b| (b, reach(e, commits, b, is_for(tickets, b)))).filter(|(_, r)| r.commits > 0).collect();
    ahead.sort_by(|a, b| b.1.last_ms.total_cmp(&a.1.last_ms));
    out.extend(ahead.iter().map(|(branch, r)| FoundEvidence {
        id: format!("branch:{branch}"),
        kind: EvidenceKind::Branch,
        text: (*branch).clone(),
        meta: Some(count(r.commits as usize, "commit", "commits")),
        url: None,
    }));

    let folders = trees.iter().map(|w| FoundEvidence {
        id: format!("folder:{}", w.branch.as_deref().unwrap_or(&w.name)),
        kind: EvidenceKind::File,
        text: w.name.clone(),
        meta: Some(format!("{} not committed", count(w.dirty.len(), "file", "files"))),
        url: None,
    });
    let about = tickets.is_empty() && ahead.is_empty();
    let mut newest: Vec<&&SessionFact> = sessions.iter().collect();
    newest.sort_by(|a, b| b.to_ms.total_cmp(&a.to_ms));
    let talks = newest.into_iter().take(MOST_ROWS).enumerate().map(|(n, s)| {
        let same = |c: &&CommitFact| c.files.iter().any(|f| s.files.contains(f));
        FoundEvidence {
            id: format!("session:{}", s.id),
            kind: EvidenceKind::Conversation,
            text: format!("Conversation “{}”, {}", short(&s.title, 60), date(s.to_ms)),
            meta: if about && n == 0 {
                lasted(s)
            } else if s.branch.as_ref().is_some_and(|b| branches.contains(b)) {
                Some("same branch".into())
            } else {
                commits.iter().any(same).then(|| "same files".into())
            },
            url: None,
        }
    });
    if about {
        out.extend(talks);
        out.extend(folders);
    } else {
        out.extend(folders);
        out.extend(talks);
    }
    // Finished work has nothing else to show; on open work the branch stands for its commits.
    if out.is_empty() {
        out.extend(commits.iter().rev().take(MOST_ROWS).map(|c| commit_row(c, None)));
    }
    out
}

pub(super) fn ticket_row_id(t: &TicketFact) -> String {
    format!("{}:{}:{}", if t.merged.is_some() { "pull" } else { "ticket" }, t.provider, t.label)
}

pub(super) fn ticket_row(t: &TicketFact) -> FoundEvidence {
    let whose = if t.mine { Some("yours".to_owned()) } else { t.assignee.clone() };
    let (kind, text) = match pull_number(t) {
        Some(number) => (EvidenceKind::PullRequest, format!("Pull request {number}")),
        None => (EvidenceKind::Ticket, format!("{} {}", t.label, t.title)),
    };
    FoundEvidence { id: ticket_row_id(t), kind, text, meta: whose, url: t.url.clone() }
}

fn comments_row(t: &TicketFact) -> Option<FoundEvidence> {
    let id = format!("comments:{}:{}", t.provider, t.label);
    let (text, meta) = if t.merged.is_some() {
        if !t.open || t.threads == 0 {
            return None;
        }
        (format!("{} to answer", count(t.threads as usize, "comment", "comments")), None)
    } else {
        let newest = t.comment_by.as_ref().zip(t.comment.as_ref());
        let number = t.comments.filter(|n| *n > 0).map(|n| count(n as usize, "comment", "comments"));
        let text = newest.map(|(who, what)| format!("{who}: {}", short(what, 80))).or(number)?;
        (text, Some(format!("in {}", t.provider)))
    };
    Some(FoundEvidence { id, kind: EvidenceKind::Comment, text, meta, url: t.url.clone() })
}

pub(super) fn commit_id(c: &CommitFact) -> String {
    format!("commit:{}", short_id(&c.id))
}

pub(super) fn commit_row(c: &CommitFact, meta: Option<&str>) -> FoundEvidence {
    FoundEvidence {
        id: commit_id(c),
        kind: EvidenceKind::Commit,
        text: short(&c.subject, 90),
        meta: Some(meta.map_or_else(|| c.author.clone(), Into::into)),
        url: None,
    }
}

/// "12 December", where the person is.
fn date(at_ms: f64) -> String {
    jiff::Timestamp::from_millisecond(at_ms as i64)
        .unwrap_or(jiff::Timestamp::UNIX_EPOCH)
        .to_zoned(jiff::tz::TimeZone::system())
        .strftime("%-d %B")
        .to_string()
}

/// How long a conversation went on. One that was taken up again days later says nothing by it.
fn lasted(s: &SessionFact) -> Option<String> {
    let minutes = ((s.to_ms - s.from_ms) / 60_000.0).round();
    match minutes as u32 {
        1..=90 => Some(format!("{minutes} min")),
        91..=720 => Some(format!("{} h", (minutes / 60.0).round())),
        _ => None,
    }
}

fn pull_number(t: &TicketFact) -> Option<u32> {
    t.merged?;
    t.label.trim_start_matches(|c: char| !c.is_ascii_digit()).parse().ok()
}

/// Whether `branch` was made for one of the tickets: it is named for it, or it is its pull request's.
pub(super) fn is_for(tickets: &[&TicketFact], branch: &str) -> bool {
    tickets.iter().any(|t| t.branch.as_deref() == Some(branch) || names_ticket(branch, &t.label))
}

/// What a branch has that the main one does not: the person's own commits. Without any, all of them
/// when the branch is the ticket's, and none when it only holds what others wrote.
struct Reach {
    commits: u32,
    last_ms: f64,
    tip: Option<String>,
    mine: bool,
    /// Somebody else who worked on it.
    other: Option<String>,
}

fn reach(e: &Evidence, commits: &[&CommitFact], branch: &str, is_for: bool) -> Reach {
    let is_on = |c: &CommitFact| !c.landed && c.branch.as_deref() == Some(branch);
    let on: Vec<&CommitFact> = commits.iter().copied().filter(|c| is_on(c)).collect();
    let newest = on.iter().max_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
    let fact = e.branches.iter().find(|b| b.name == branch);
    let all: Vec<&CommitFact> = e.commits.iter().filter(|c| is_on(c)).collect();
    if all.iter().any(|c| c.own.is_none()) || fact.is_some_and(|b| b.own.is_none()) {
        return unsure_reach(&on, fact);
    }
    // Counted by Git, also when some of its commits belong to another card.
    let own: Vec<&CommitFact> = match fact {
        Some(_) => all.iter().copied().filter(|c| c.is_work()).collect(),
        None => on.iter().copied().filter(|c| c.is_work()).collect(),
    };
    let counted = fact.and_then(|b| b.own).unwrap_or(0);
    let mine = counted.max(own.len() as u32);
    let ahead = fact.map_or(on.len() as u32, |b| b.ahead);
    let last = |of: &[&CommitFact]| of.iter().map(|c| c.at_ms).fold(0.0, f64::max);
    Reach {
        commits: match mine {
            0 if is_for => ahead,
            n => n,
        },
        last_ms: match fact {
            // Its date is that of somebody else's commit.
            Some(_) if mine > 0 && counted == 0 => last(&own),
            Some(b) if mine > 0 => b.last_ms.max(last(&own)),
            Some(b) => b.last_ms.max(last(&on)),
            None if mine > 0 => last(&own),
            None => last(&on),
        },
        tip: fact.map(|b| b.commit.clone()).filter(|c| !c.is_empty()).or_else(|| newest.map(|c| c.id.clone())),
        mine: mine > 0,
        other: on.iter().find(|c| !c.is_persons()).map(|c| c.author.clone()),
    }
}

/// Made by the person, or by an agent under its own name, as far as an older version told.
fn seems_persons(c: &CommitFact) -> bool {
    let agent = c.helper.as_deref().and_then(|h| h.split(' ').next()).unwrap_or_default().to_lowercase();
    c.author == "You" || c.own == Some(true) || (!agent.is_empty() && c.author.to_lowercase().contains(&agent))
}

/// Whether the person began something that stands on the card: a commit, a conversation, files that
/// are not committed, or a branch made for its ticket.
pub(super) fn is_begun_by_person(e: &Evidence, f: &FoundTask) -> bool {
    let made = e.commits.iter().any(|c| f.commits.contains(&c.id) && seems_persons(c));
    let row = |kind: &'static str| parts(f, kind).next().is_some();
    let for_it = |branch: &str| f.sources.iter().any(|s| names_ticket(branch, &s.label));
    made || row("session:") || row("folder:") || parts(f, "branch:").any(for_it)
}

/// The same while nobody knows for each commit whose it is: all of them count, so that nothing the
/// person began goes away.
fn unsure_reach(on: &[&CommitFact], fact: Option<&BranchFact>) -> Reach {
    let newest = on.iter().max_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
    let last_ms = newest.map_or(0.0, |c| c.at_ms);
    Reach {
        commits: fact.map_or(on.len() as u32, |b| b.ahead),
        last_ms: fact.map_or(last_ms, |b| b.last_ms.max(last_ms)),
        tip: fact.map(|b| b.commit.clone()).filter(|c| !c.is_empty()).or_else(|| newest.map(|c| c.id.clone())),
        mine: fact.is_some_and(|b| b.mine) || on.iter().any(|c| seems_persons(c)),
        other: on.iter().find(|c| !seems_persons(c)).map(|c| c.author.clone()),
    }
}

// ---------------------------------------------------------------------------------------------
// What a card is, by its rows

fn parts<'a>(f: &'a FoundTask, kind: &'static str) -> impl Iterator<Item = &'a str> {
    f.evidence.iter().filter_map(move |r| r.id.strip_prefix(kind))
}

/// A conversation that changed something which is not on the main branch yet.
fn acts(e: &Evidence, s: &SessionFact) -> bool {
    if s.files.is_empty() && s.commits.is_empty() {
        return false;
    }
    let made = commits_of(e, s);
    if made.is_empty() {
        // One that only speaks of commits of others changed nothing.
        let is_read = |id: &String| e.commits.iter().any(|c| c.id.starts_with(id.as_str()));
        return !s.files.is_empty() || !s.commits.iter().all(is_read);
    }
    made.iter().any(|c| !e.commits[*c].landed)
}

/// Works out the ticket, the work, the column and the owner of a card. The plan comes later: a card
/// is the team's only by [`plan`].
pub(super) fn settle(e: &Evidence, f: &mut FoundTask) {
    let tickets: Vec<&TicketFact> = f
        .sources
        .iter()
        .filter_map(|s| e.tickets.iter().find(|t| t.provider == s.provider && t.label == s.label))
        .collect();
    let issue = tickets.iter().copied().find(|t| t.merged.is_none());
    let pull = tickets.iter().copied().filter(|t| t.merged.is_some() && t.open).max_by_key(|t| (t.mine, t.asks_review));
    f.key = issue.filter(|t| t.provider == "Jira").map(|t| t.label.clone());
    f.status = issue.map(|t| t.state.clone()).filter(|s| !s.is_empty());
    f.assignee = issue.and_then(|t| t.assignee.clone());

    let done = f.state >= FoundState::Delivered;
    let found = if done { None } else { work(e, f, &tickets, pull) };
    f.column = if done {
        TaskState::Done
    } else if pull.is_some() {
        TaskState::Review
    } else if found.is_some() {
        TaskState::Building
    } else {
        match issue.and_then(|t| t.column) {
            Some(TaskState::Review) => TaskState::Review,
            Some(TaskState::Building | TaskState::Testing | TaskState::NeedsYou) => TaskState::Building,
            _ => TaskState::Planned,
        }
    };
    let others = |t: &TicketFact| !t.mine && (t.assignee.is_some() || !t.is_shown());
    let yours = match (&found, pull) {
        (_, Some(p)) if p.mine => true,
        (_, Some(p)) if others(p) || p.asks_review => false,
        (Some((_, mine)), _) => *mine,
        (None, _) if done => f.who == "You" || parts(f, "session:").next().is_some(),
        (None, _) => !issue.is_some_and(others),
    };
    f.whose = if yours { FoundWhose::You } else { FoundWhose::Other };
    f.work = found.map(|(work, _)| work);
}

/// The work somebody has begun, and whether that is the person.
fn work(e: &Evidence, f: &FoundTask, tickets: &[&TicketFact], pull: Option<&TicketFact>) -> Option<(OwnWork, bool)> {
    let branch = parts(f, "branch:")
        .next()
        .or_else(|| parts(f, "folder:").next())
        .map(str::to_owned)
        .or_else(|| pull?.branch.clone());
    let open: Vec<&CommitFact> = e.commits.iter().filter(|c| !c.landed && f.commits.contains(&c.id)).collect();
    let has_branch = parts(f, "branch:").next().is_some();
    let on = branch.as_deref().filter(|_| has_branch || pull.is_some()).map(|b| reach(e, &open, b, is_for(tickets, b)));
    let ahead = on.as_ref().map_or(0, |r| r.commits);
    let uncommitted: usize = parts(f, "folder:")
        .filter_map(|id| e.worktrees.iter().find(|w| holds_work(e, w) && w.branch.as_deref().unwrap_or(&w.name) == id))
        .map(|w| w.dirty.len())
        .sum();
    let session = parts(f, "session:")
        .filter_map(|id| e.sessions.iter().find(|s| s.id == id))
        .max_by(|a, b| a.to_ms.total_cmp(&b.to_ms));
    let talked = session.filter(|s| acts(e, s));
    if pull.is_none() && ahead == 0 && uncommitted == 0 && talked.is_none() {
        return None;
    }

    let mine_branch = ahead > 0 && on.as_ref().is_some_and(|r| r.mine);
    let mine = mine_branch || uncommitted > 0 || talked.is_some();
    let number = pull.and_then(pull_number);
    let (kind, label) = match (pull, talked) {
        (Some(p), _) => (OwnWorkKind::PullRequest, number.map_or_else(|| p.label.clone(), |n| format!("PR {n}"))),
        (None, Some(s)) if ahead == 0 => (OwnWorkKind::Conversation, s.title.clone()),
        _ => (OwnWorkKind::Branch, branch.clone().unwrap_or_default()),
    };
    let times = [
        on.as_ref().map(|r| r.last_ms),
        talked.map(|s| s.to_ms),
        // Without a branch here the tracker's own date is all there is.
        pull.filter(|_| ahead == 0).map(|p| p.updated_ms),
    ];
    let last = times.into_iter().flatten().fold(0.0, f64::max);
    let author = match pull {
        Some(p) => p.assignee.clone().filter(|_| !p.mine),
        None => on.as_ref().and_then(|r| r.other.clone()).filter(|_| !mine),
    };
    let work = OwnWork {
        kind,
        label,
        branch,
        commit: on.and_then(|r| r.tip).or_else(|| pull?.commit.clone()),
        commits: ahead,
        uncommitted: uncommitted as u32,
        last_ms: (last > 0.0).then_some(last),
        session: session.map(|s| s.id.clone()),
        agent: session.map(|s| s.provider.clone()),
        pull_request: number,
        url: pull.and_then(|p| p.url.clone()),
        threads: pull.map_or(0, |p| p.threads),
        author,
        asks_review: pull.is_some_and(|p| p.asks_review),
    };
    Some((work, mine))
}

/// Takes one row off a card with what it meant. `None` when the card has no such row, or when it is
/// the one the card is about.
pub(super) fn leave_out(e: &Evidence, f: &mut FoundTask, id: &str) -> Option<FoundEvidence> {
    let at = f.evidence.iter().position(|r| r.id == id).filter(|at| *at > 0)?;
    let row = f.evidence.remove(at);
    if let Some(short) = id.strip_prefix("commit:") {
        f.commits.retain(|c| !c.starts_with(short));
    } else if let Some(branch) = id.strip_prefix("branch:") {
        let on =
            |id: &String| e.commits.iter().any(|c| !c.landed && c.id == *id && c.branch.as_deref() == Some(branch));
        f.commits.retain(|c| !on(c));
    } else if id.starts_with("ticket:") || id.starts_with("pull:") {
        let of = |s: &ExternalRef| {
            e.tickets.iter().any(|t| t.provider == s.provider && t.label == s.label && ticket_row_id(t) == id)
        };
        f.sources.retain(|s| !of(s));
    }
    settle(e, f);
    if f.state == FoundState::Started && f.work.is_none() && f.commits.is_empty() {
        f.state = FoundState::ToDo;
    }
    Some(row)
}

// ---------------------------------------------------------------------------------------------
// Cards that no source has

fn card(id: String, title: String, origin: &str) -> FoundTask {
    FoundTask {
        id,
        title,
        size: TaskSize::Medium,
        priority: TaskPriority::Normal,
        state: FoundState::ToDo,
        origin: origin.into(),
        who: String::new(),
        sources: Vec::new(),
        commits: Vec::new(),
        checks: Vec::new(),
        partial: false,
        accepted: true,
        whose: FoundWhose::You,
        column: TaskState::Planned,
        reason: None,
        order: None,
        work: None,
        key: None,
        status: None,
        assignee: None,
        drafted: Vec::new(),
        evidence: Vec::new(),
        number: None,
    }
}

/// The tests that fail before the team starts, as one card.
pub(super) fn repair(tests: &TriedCommand, main: &str) -> Option<FoundTask> {
    let fails = tests.fails()?;
    let title = match fails {
        0 => "Repair the failing tests".to_owned(),
        n => format!("Repair {}", count(n as usize, "failing test", "failing tests")),
    };
    let they = if fails == 1 { "It fails" } else { "They fail" };
    let origin = format!("{they} on {main} today, before anybody changed anything");
    let mut f = card(REPAIR.into(), title, &origin);
    f.size = TaskSize::Small;
    f.checks = tests.failing.iter().take(MOST_REPAIRS).map(|t| format!("{} passes", t.name)).collect();
    if f.checks.len() < fails.max(1) as usize {
        f.checks.push(format!("No test fails on {main}"));
    }
    f.drafted.clone_from(&f.checks);
    f.evidence = tests
        .failing
        .iter()
        .take(MOST_REPAIRS)
        .map(|t| FoundEvidence {
            id: format!("failing:{}", t.name),
            kind: EvidenceKind::File,
            text: t.name.clone(),
            meta: t.why.clone(),
            url: None,
        })
        .collect();
    Some(f)
}

pub(super) fn asked_id(words: &str) -> String {
    format!("{ASKED}{}", &blake3::hash(words.as_bytes()).to_hex()[..10])
}

/// What the person told the Lead to do, in their own words.
pub(super) fn asked(words: &str) -> FoundTask {
    let line = words.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or(words);
    let line = short(line.trim_end_matches(['.', '!']), 90);
    let mut letters = line.chars();
    let title: String = letters.next().map(|first| first.to_uppercase().chain(letters).collect()).unwrap_or_default();
    let mut f = card(asked_id(words), title, "You asked for it");
    let whole = short(words, 400);
    f.evidence.push(FoundEvidence {
        id: "asked".into(),
        kind: EvidenceKind::Comment,
        text: "What you told the Lead".into(),
        // The title may be a part of it only.
        meta: (whole.trim_end_matches(['.', '!']) != line).then_some(whole),
        url: None,
    });
    f
}

// ---------------------------------------------------------------------------------------------
// The plan

/// What the person said about whose a card is, in order.
pub(super) enum Said {
    Whose(String, FoundWhose),
    First(String),
    Order(Vec<String>),
}

pub(super) fn is_open(f: &FoundTask) -> bool {
    f.accepted && f.state < FoundState::Delivered
}

/// Nobody has begun it and it is nobody else's, so the plan may name it.
pub(super) fn is_free(f: &FoundTask) -> bool {
    is_open(f) && f.column == TaskState::Planned && f.work.is_none() && f.whose != FoundWhose::Other
}

/// Who else has a card, when that is known. The team never takes such a one.
pub(super) fn holder(f: &FoundTask) -> Option<&str> {
    let author = f.work.as_ref().and_then(|w| w.author.as_deref());
    author.or(f.assignee.as_deref()).filter(|_| f.whose == FoundWhose::Other)
}

/// What the team starts with: what the agent chose, or without one the clearest and most urgent.
pub(super) fn choose(found: &[FoundTask], wanted: &[Placed], said: &[Said]) -> Vec<String> {
    let mut whose: BTreeMap<&str, FoundWhose> = BTreeMap::new();
    for s in said {
        match s {
            Said::Whose(id, w) => whose.insert(id, *w),
            Said::First(id) => whose.insert(id, FoundWhose::Team),
            Said::Order(_) => None,
        };
    }
    let room = MOST_PLANNED.saturating_sub(whose.values().filter(|w| **w == FoundWhose::Team).count());
    let free =
        |f: &&FoundTask| is_free(f) && f.id != REPAIR && !f.id.starts_with(ASKED) && !whose.contains_key(f.id.as_str());
    let mut chosen: Vec<&FoundTask> =
        wanted.iter().filter_map(|w| found.iter().find(|f| f.id == w.card)).filter(free).collect();
    if chosen.is_empty() {
        chosen = found.iter().filter(free).collect();
        chosen.sort_by_key(|f| (std::cmp::Reverse(f.priority), f.sources.is_empty(), f.checks.is_empty()));
    }
    chosen.into_iter().take(room).map(|f| f.id.clone()).collect()
}

/// Gives the team its cards in order. `begins`: what it starts with unless the person said otherwise.
pub(super) fn plan(found: &mut [FoundTask], begins: Vec<String>, said: &[Said], u: &Understood) {
    let mut team: Vec<String> = Vec::new();
    for id in begins {
        // Two cards of the plan may have become one.
        if !team.contains(&id) {
            team.push(id);
        }
    }
    let mut whose: BTreeMap<&str, FoundWhose> = BTreeMap::new();
    // Put first by the person: what is found later does not go before it.
    let mut first: BTreeSet<&str> = BTreeSet::new();
    for s in said {
        match s {
            Said::Whose(id, to) => {
                whose.insert(id, *to);
                if *to != FoundWhose::Team {
                    first.remove(id.as_str());
                } else if !team.contains(id) {
                    team.push(id.clone());
                }
            }
            Said::First(id) => {
                whose.insert(id, FoundWhose::Team);
                first.insert(id);
                team.retain(|t| t != id);
                team.insert(0, id.clone());
            }
            Said::Order(ids) => {
                team.sort_by_key(|id| ids.iter().position(|i| i == id).unwrap_or(ids.len()));
                // A repair found after the person ordered the plan.
                if !ids.iter().any(|id| id == REPAIR)
                    && let Some(at) = team.iter().position(|id| id == REPAIR)
                {
                    let repair = team.remove(at);
                    let to = team.iter().position(|id| !first.contains(id.as_str())).unwrap_or(team.len());
                    team.insert(to, repair);
                }
            }
        }
    }
    team.retain(|id| {
        whose.get(id.as_str()).is_none_or(|w| *w == FoundWhose::Team) && found.iter().any(|f| f.id == *id && is_open(f))
    });

    // The repair comes before the plan's own first card.
    let from = if team.first().is_some_and(|id| id == REPAIR) { 0 } else { 1 };
    let mut lists: BTreeSet<String> = BTreeSet::new();
    for (n, id) in team.iter().enumerate() {
        let Some(f) = found.iter_mut().find(|f| f.id == *id) else { continue };
        let list = f.origin.strip_prefix(OPEN_ITEM).map(str::to_owned);
        let next = list.is_some_and(|l| lists.insert(l));
        let why = u.order.iter().find(|w| w.card == *id).map(|w| w.reason.clone()).filter(|r| !r.is_empty());
        f.reason = Some(why.unwrap_or_else(|| reason(f, next)));
        f.order = Some(from + n as u32);
        f.whose = FoundWhose::Team;
        // Its own work begins anew, whatever the person had begun.
        f.column = TaskState::Planned;
    }
    for f in found.iter_mut().filter(|f| f.order.is_none()) {
        if let Some(to) = whose.get(f.id.as_str()).filter(|to| **to != FoundWhose::Team) {
            f.whose = *to;
        }
    }
}

/// Why the team has a card, in plain facts. `next`: the first one from its list.
fn reason(f: &FoundTask, next: bool) -> String {
    if f.id == REPAIR || f.id.starts_with(ASKED) {
        return f.origin.clone();
    }
    if let Some(w) = &f.work {
        return match (w.kind, w.threads, w.commits) {
            (OwnWorkKind::PullRequest, 0, _) => "Goes on from your pull request, in its own copy".into(),
            (OwnWorkKind::PullRequest, 1, _) => "Answers the comment in its own copy".into(),
            (OwnWorkKind::PullRequest, n, _) => format!("Answers the {n} comments in its own copy"),
            (_, _, 1) => "Goes on from your commit, in its own copy".into(),
            (_, _, n) if n > 1 => format!("Goes on from your {n} commits, in its own copy"),
            (OwnWorkKind::Conversation, ..) => "Starts from what you agreed in the conversation".into(),
            _ => "Starts in its own copy. Your files stay as they are".into(),
        };
    }
    if let Some(list) = f.origin.strip_prefix(OPEN_ITEM) {
        return format!("{} {list}", if next { "Next on the list in" } else { "Listed in" });
    }
    let urgent = f.priority == TaskPriority::High;
    match (urgent, f.checks.is_empty() || f.sources.is_empty()) {
        (true, false) => "Urgent, and the ticket says what should happen",
        (true, true) => "Urgent, and nobody has started it",
        (false, false) => "Nobody has started it, and the ticket says what should happen",
        (false, true) => "Nobody has started it",
    }
    .into()
}
