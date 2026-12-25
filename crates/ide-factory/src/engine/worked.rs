//! Work on the board's Jira tickets, wherever it was done: conversations with agents outside the
//! team, branches, commits and pull requests. The host reads what is there; here is decided which
//! ticket each belongs to, and it is linked on the record with its reason and an Undo. Nobody links
//! a ticket by hand. The cards of the person's own work follow their branch and pull request here, too.

use super::view::digits;
use super::{Undo, decide, mirror, on_word, review, talk, ticket, work as tasks};
use crate::change::Change;
use crate::model::*;
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, BTreeSet};

/// Links of one kind a ticket keeps, the newest.
const MOST: usize = 10;
/// A later time of the same work is written down once it differs by this much.
const LATER_MS: f64 = 5.0 * 60_000.0;
/// The trailers of the commits the factory makes itself.
const FACTORY: [&str; 2] = ["Factory-Landing:", "Factory-Restore:"];

/// What the host read. A source that could not be read is `None`: what is known of it stays.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    pub conversations: Option<Vec<SeenConversation>>,
    pub branches: Option<Vec<SeenBranch>>,
    pub commits: Option<Vec<SeenCommit>>,
    pub pull_requests: Option<Vec<SeenPullRequest>>,
}

/// A conversation with an agent that is not on the team.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SeenConversation {
    pub id: String,
    pub provider: String,
    /// The agent's name.
    pub agent: String,
    pub title: String,
    /// The ticket it was started for, or its agent set.
    pub ticket: Option<String>,
    pub branch: Option<String>,
    /// Its worktree. `None` in the project's own checkout, whose branch changes under it.
    pub worktree: Option<String>,
    /// It ran in another app; the IDE has to bring it in first.
    pub outside: bool,
    pub state: Option<TicketWorkState>,
    pub at_ms: f64,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SeenBranch {
    pub name: String,
    pub worktree: Option<String>,
    /// Who wrote its last commit, and when.
    pub who: Option<String>,
    pub at_ms: f64,
    /// Its newest commit. `None` when it could not be read: then `ahead` says nothing.
    pub commit: Option<String>,
    /// Commits the project's branch does not have.
    pub ahead: u32,
    /// Files in its checkout that are in no commit.
    pub uncommitted: u32,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SeenCommit {
    pub id: String,
    pub who: String,
    pub at_ms: f64,
    pub message: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SeenPullRequest {
    pub id: u32,
    pub title: String,
    pub url: String,
    pub source: String,
    pub who: String,
    pub state: TicketWorkState,
    pub at_ms: f64,
    /// Comments that wait for an answer. Read for the person's own open ones; `None` when it was not.
    pub threads: Option<u32>,
}

// ---------------------------------------------------------------------------------------------
// Which ticket a text is for

/// Every key of `projects` in `text` as a whole word, with where it begins and ends.
fn keys(text: &str, projects: &BTreeSet<String>) -> Vec<(usize, usize, String)> {
    let mut out = Vec::new();
    let upper = text.to_ascii_uppercase();
    for (dash, _) in upper.match_indices('-') {
        let digits = upper[dash + 1..].bytes().take_while(u8::is_ascii_digit).count();
        let after = upper[dash + 1 + digits..].chars().next();
        if digits == 0 || after.is_some_and(char::is_alphanumeric) {
            continue;
        }
        for project in projects {
            let Some(before) = upper[..dash].strip_suffix(project.as_str()) else { continue };
            // `CRT-692` is not in `XCRT-692`.
            if !before.chars().next_back().is_some_and(char::is_alphanumeric) {
                out.push((before.len(), dash + 1 + digits, upper[before.len()..dash + 1 + digits].to_owned()));
                break;
            }
        }
    }
    out
}

fn distinct(found: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for key in found {
        if !out.contains(&key) {
            out.push(key);
        }
    }
    out
}

/// The tickets a title or a message is for: those it begins with (`[CRT-1] …`, `fix(CRT-1): …`),
/// else the only one it names. “Merge CRT-1 into CRT-2” is for neither.
pub(super) fn subjects(text: &str, projects: &BTreeSet<String>) -> Vec<String> {
    let found = keys(text, projects);
    let mut end = 0;
    let mut first = Vec::new();
    for (from, to, key) in &found {
        let between = &text[end..*from];
        let begins = !between.contains(char::is_alphanumeric) || (end == 0 && is_prefix(between));
        if !begins {
            break;
        }
        first.push(key.clone());
        end = *to;
    }
    let all = distinct(found.into_iter().map(|(_, _, key)| key));
    if !first.is_empty() {
        distinct(first)
    } else if all.len() == 1 {
        all
    } else {
        Vec::new()
    }
}

/// What a commit or a pull request may say before its ticket: `fix(`, `feat(api): `, `Refs: `,
/// `Merged PR 8790: `.
fn is_prefix(text: &str) -> bool {
    let text = text.strip_prefix("Merged PR ").map_or(text, |t| t.trim_start_matches(|c: char| c.is_ascii_digit()));
    let text = text.trim();
    let word = text.trim_end_matches(|c: char| !c.is_alphanumeric());
    word.is_empty() || !word.contains(char::is_whitespace) && word.len() < text.len()
}

/// Every ticket a branch's or a folder's name has.
fn named(name: &str, projects: &BTreeSet<String>) -> Vec<String> {
    distinct(keys(name, projects).into_iter().map(|(_, _, key)| key))
}

fn folder(path: &str) -> &str {
    path.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or(path)
}

// ---------------------------------------------------------------------------------------------
// The board's tickets and the team's own work

fn ticket_of(task: &TaskRecord) -> Option<&str> {
    let card = &task.card;
    if task.is_review() {
        return None;
    }
    let outside = || card.external.as_ref().filter(|e| e.provider.eq_ignore_ascii_case("jira")).map(|e| &e.label);
    card.mirror.as_ref().map(|m| &m.key).or(card.ticket.as_ref()).or_else(outside).map(String::as_str)
}

/// The card of ticket `key` that keeps the record: the team's task, work that goes on first, else
/// the ticket's own card.
pub(super) fn card_of(state: &State, key: &str) -> Option<u32> {
    let order = |t: &&TaskRecord| (t.is_mirror(), t.is_aside(), t.card.state == TaskState::Done, t.card.id);
    state.tasks.values().filter(|t| ticket_of(t) == Some(key)).min_by_key(order).map(|t| t.card.id)
}

/// The team's own task that is at work, or to be, for ticket `key`.
pub(super) fn team_task(state: &State, key: &str) -> Option<u32> {
    state
        .tasks
        .values()
        .find(|t| !t.is_mirror() && !t.is_aside() && t.card.state != TaskState::Done && ticket_of(t) == Some(key))
        .map(|t| t.card.id)
}

fn projects<'a>(keys: impl IntoIterator<Item = &'a str>) -> BTreeSet<String> {
    keys.into_iter().filter_map(|k| Some(k.rsplit_once('-')?.0.to_ascii_uppercase())).collect()
}

/// What the team made itself: its task says so already.
#[derive(Default)]
struct Own {
    branches: BTreeSet<String>,
    commits: BTreeSet<String>,
    pull_requests: BTreeSet<u32>,
}

impl Own {
    /// Here or on a remote (`origin/…`).
    fn branch(&self, name: &str) -> bool {
        self.branches.contains(name) || name.split_once('/').is_some_and(|(_, n)| self.branches.contains(n))
    }
}

fn own(state: &State) -> Own {
    let mut own = Own::default();
    // What was seen is in home's repository; elsewhere the same names and numbers are other work.
    for task in state.tasks.values().filter(|t| !t.is_mirror() && t.repository().is_none()) {
        own.branches.extend(task.workspace.branch.clone());
        for k in &task.candidates {
            own.branches.insert(k.branch.clone());
            own.commits.insert(k.commit.clone());
        }
        if let Some(pr) = &task.card.pull_request {
            own.pull_requests.insert(pr.id);
            own.commits.extend(pr.merge_commit.clone());
        }
    }
    own.branches.remove("");
    own
}

// ---------------------------------------------------------------------------------------------
// What belongs to which ticket

fn blank(kind: TicketWorkKind, id: String, title: &str, why: &str, at_ms: f64) -> TicketWork {
    TicketWork {
        kind,
        id: id.clone(),
        target: id,
        title: title.to_owned(),
        who: None,
        provider: None,
        outside: false,
        branch: None,
        worktree: None,
        url: None,
        state: None,
        count: 1,
        at_ms,
        why: why.to_owned(),
        change: None,
        dropped_ms: None,
        since_ms: None,
        repository: None,
    }
}

/// The one ticket of a conversation: the strongest reason decides, and a weaker one is not asked.
fn of_conversation(talk: &SeenConversation, projects: &BTreeSet<String>) -> Option<(String, &'static str)> {
    let mut reasons: Vec<(Vec<String>, &'static str)> = Vec::new();
    if let Some(key) = &talk.ticket {
        reasons.push((vec![key.trim().to_ascii_uppercase()], "its workflow is for it"));
    }
    if let Some(path) = &talk.worktree {
        reasons.push((named(folder(path), projects), "its worktree is named after it"));
        let branch = talk.branch.as_deref().map(|b| named(b, projects)).unwrap_or_default();
        reasons.push((branch, "its branch names it"));
    }
    reasons.push((subjects(&talk.title, projects), "its title names it"));
    let (keys, why) = reasons.into_iter().find(|(keys, _)| !keys.is_empty())?;
    match keys.as_slice() {
        [key] => Some((key.clone(), why)),
        _ => None,
    }
}

/// The work `seen` has for each ticket of the board, as far as it was not taken back.
fn gather(state: &State, seen: &Seen) -> BTreeMap<String, Vec<TicketWork>> {
    let mut out: BTreeMap<String, Vec<TicketWork>> =
        state.tasks.values().filter_map(ticket_of).map(|key| (key.to_owned(), Vec::new())).collect();
    let projects = projects(out.keys().map(String::as_str));
    let own = own(state);
    let mut put = |key: &str, work: TicketWork| {
        if let Some(of) = out.get_mut(key) {
            of.push(work);
        }
    };
    for talk in seen.conversations.iter().flatten() {
        let Some((key, why)) = of_conversation(talk, &projects) else { continue };
        put(
            &key,
            TicketWork {
                target: talk.id.clone(),
                who: Some(talk.agent.clone()),
                provider: Some(talk.provider.clone()),
                outside: talk.outside,
                branch: talk.branch.clone(),
                worktree: talk.worktree.clone(),
                state: talk.state,
                ..blank(TicketWorkKind::Conversation, format!("conversation:{}", talk.id), &talk.title, why, talk.at_ms)
            },
        );
    }
    for branch in seen.branches.iter().flatten().filter(|b| !own.branch(&b.name)) {
        let by_name = named(&branch.name, &projects);
        let by_tree = branch.worktree.as_deref().map(|p| named(folder(p), &projects)).unwrap_or_default();
        let (keys, why) = if by_name.is_empty() {
            (by_tree, "its worktree is named after it")
        } else {
            (by_name, "its name has the key")
        };
        for key in keys {
            put(
                &key,
                TicketWork {
                    target: branch.name.clone(),
                    who: branch.who.clone(),
                    branch: Some(branch.name.clone()),
                    worktree: branch.worktree.clone(),
                    ..blank(TicketWorkKind::Branch, format!("branch:{}", branch.name), &branch.name, why, branch.at_ms)
                },
            );
        }
    }
    for pr in seen
        .pull_requests
        .iter()
        .flatten()
        .filter(|p| !own.pull_requests.contains(&p.id) && !own.branches.contains(&p.source))
    {
        let by_branch = named(&pr.source, &projects);
        for key in distinct(by_branch.iter().cloned().chain(subjects(&pr.title, &projects))) {
            let why = if by_branch.contains(&key) { "its branch names it" } else { "its title names it" };
            put(
                &key,
                TicketWork {
                    target: pr.id.to_string(),
                    who: Some(pr.who.clone()),
                    branch: Some(pr.source.clone()),
                    url: Some(pr.url.clone()),
                    state: Some(pr.state),
                    ..blank(TicketWorkKind::PullRequest, format!("pullRequest:{}", pr.id), &pr.title, why, pr.at_ms)
                },
            );
        }
    }
    let of_team = |message: &str| {
        let merged = message.strip_prefix("Merged PR ").and_then(|t| t.split_once(':')?.0.parse().ok());
        message.lines().any(|l| FACTORY.iter().any(|t| l.starts_with(t)))
            || merged.is_some_and(|id: u32| own.pull_requests.contains(&id))
    };
    let mut commits: BTreeMap<String, Vec<&SeenCommit>> = BTreeMap::new();
    for commit in seen.commits.iter().flatten() {
        if own.commits.contains(&commit.id) || of_team(&commit.message) {
            continue;
        }
        let (subject, body) = commit.message.split_once('\n').unwrap_or((&commit.message, ""));
        // What the subject does not say, a line of the message such as `Refs: CRT-1` may.
        let keys = match keys(subject, &projects).is_empty() {
            true => subjects(body, &projects),
            false => subjects(subject, &projects),
        };
        for key in keys {
            commits.entry(key).or_default().push(commit);
        }
    }
    for (key, mut of) in commits {
        // A link that was taken back holds for the commits there were then.
        let since = known(state, &key)
            .iter()
            .find(|w| w.kind == TicketWorkKind::Commits)
            .and_then(|w| w.dropped_ms.or(w.since_ms));
        of.retain(|c| since.is_none_or(|at| c.at_ms > at));
        let Some(last) = of.iter().max_by(|a, b| a.at_ms.total_cmp(&b.at_ms)) else { continue };
        let title = last.message.lines().next().unwrap_or_default().trim();
        put(
            &key,
            TicketWork {
                target: last.id.clone(),
                who: Some(last.who.clone()),
                count: of.len() as u32,
                ..blank(TicketWorkKind::Commits, "commits".into(), title, "the message names it", last.at_ms)
            },
        );
    }
    out
}

fn known<'a>(state: &'a State, key: &str) -> &'a [TicketWork] {
    state.book.tickets.iter().find(|t| t.key == key).map_or(&[], |t| t.work.as_slice())
}

/// What a ticket has linked once `now_there` was read.
fn merged(before: &[TicketWork], now_there: Vec<TicketWork>, seen: &Seen) -> Vec<TicketWork> {
    // A conversation or a branch that is gone can't be opened. What an older pull request or commit
    // did stays true when the reading no longer reaches back to it.
    let gone = |w: &TicketWork| match w.kind {
        TicketWorkKind::Conversation => seen.conversations.is_some(),
        TicketWorkKind::Branch => seen.branches.is_some(),
        TicketWorkKind::Commits | TicketWorkKind::PullRequest => false,
    };
    let mut out: Vec<TicketWork> = Vec::new();
    for old in before {
        match now_there.iter().find(|w| w.id == old.id) {
            // Commits made after the link was taken back are new work.
            Some(new) if old.dropped_ms.is_some() && old.kind == TicketWorkKind::Commits => {
                out.push(TicketWork { since_ms: old.dropped_ms, ..new.clone() });
            }
            Some(_) if old.dropped_ms.is_some() => out.push(old.clone()),
            Some(new) => {
                let mut new = TicketWork {
                    why: old.why.clone(),
                    change: old.change.clone(),
                    since_ms: old.since_ms,
                    ..new.clone()
                };
                if (new.at_ms - old.at_ms).abs() < LATER_MS {
                    new.at_ms = old.at_ms;
                }
                out.push(new);
            }
            None if gone(old) => {}
            None => out.push(old.clone()),
        }
    }
    let fresh = now_there.into_iter().filter(|w| !before.iter().any(|old| old.id == w.id));
    out.extend(fresh);
    out.sort_by(|a, b| a.kind.cmp(&b.kind).then(b.at_ms.total_cmp(&a.at_ms)).then_with(|| a.id.cmp(&b.id)));
    let mut kept: BTreeMap<TicketWorkKind, usize> = BTreeMap::new();
    out.retain(|w| {
        let n = kept.entry(w.kind).or_default();
        *n += usize::from(w.dropped_ms.is_none());
        w.dropped_ms.is_some() || *n <= MOST
    });
    out
}

/// The tickets whose linked work is different now.
fn plan(state: &State, seen: &Seen) -> Vec<(String, Vec<TicketWork>)> {
    gather(state, seen)
        .into_iter()
        .filter_map(|(key, there)| {
            let before = known(state, &key);
            let after = merged(before, there, seen);
            (after != before).then_some((key, after))
        })
        .collect()
}

/// Tasks of the team whose title is for one ticket on the board that they are not linked to yet.
fn unlinked(state: &State) -> Vec<(u32, String)> {
    let known: BTreeMap<&str, u32> =
        state.tasks.values().filter_map(|t| Some((t.card.mirror.as_ref()?.key.as_str(), t.card.id))).collect();
    let projects = projects(known.keys().copied());
    let open = |t: &&TaskRecord| !t.is_mirror() && !t.is_aside() && t.ticket.is_none() && t.card.ticket.is_none();
    state
        .tasks
        .values()
        .filter(open)
        // What Jira or the person said against it stays said.
        .filter(|t| t.no_ticket.is_none() && t.ticket_lookup.as_ref().is_none_or(|l| l.unreachable))
        .filter_map(|t| match subjects(&t.card.title, &projects).as_slice() {
            [key] if known.contains_key(key.as_str()) => Some((t.card.id, key.clone())),
            _ => None,
        })
        .collect()
}

/// A card of the person's own work as it is now.
struct OwnNow {
    task: u32,
    own: OwnWork,
    /// Its pull request, when that was merged.
    merged: Option<String>,
}

/// The branch `name`, here or on a remote (`origin/…`).
fn branch_of<'a>(seen: &'a Seen, name: &str) -> Option<&'a SeenBranch> {
    let all = seen.branches.as_ref()?;
    let on_a_remote = |b: &&SeenBranch| b.name.split_once('/').is_some_and(|(_, n)| n == name);
    all.iter().find(|b| b.name == name).or_else(|| all.iter().find(on_a_remote))
}

/// The open cards of the person's own work that are different now. What was not read stays as it is known.
fn own_now(state: &State, seen: &Seen) -> Vec<OwnNow> {
    let now = |task: &TaskRecord| {
        let before = task.card.own.as_ref().filter(|_| task.card.state != TaskState::Done)?;
        let mut own = before.clone();
        if let Some(branch) = own.branch.as_deref().and_then(|name| branch_of(seen, name)) {
            if branch.commit.is_some() {
                own.commit.clone_from(&branch.commit);
                own.commits = branch.ahead;
            }
            own.uncommitted = branch.uncommitted;
            if branch.at_ms > own.last_ms.unwrap_or(0.0) {
                own.last_ms = Some(branch.at_ms);
            }
        }
        let mut merged = None;
        if let Some(pr) = seen.pull_requests.iter().flatten().find(|p| Some(p.id) == own.pull_request) {
            own.threads = match pr.state {
                TicketWorkState::Merged | TicketWorkState::Abandoned => 0,
                _ => pr.threads.unwrap_or(own.threads),
            };
            let id = pr.id.to_string();
            // A card the person opened again stays open.
            let is_new = pr.state == TicketWorkState::Merged && task.merged_seen.as_deref() != Some(id.as_str());
            merged = is_new.then_some(id);
        }
        (own != *before || merged.is_some()).then_some(OwnNow { task: task.card.id, own, merged })
    };
    state.tasks.values().filter_map(now).collect()
}

/// Brings the cards of the person's own work up to date, and closes those whose pull request was merged.
fn follow_own(c: &mut Change<'_>, seen: &Seen) -> IdeResult<()> {
    for OwnNow { task, own, merged } in own_now(c.state, seen) {
        tasks::get_mut(c.state, task)?.card.own = Some(own);
        if let Some(pr) = merged {
            on_word::close(c, task, None, Some(&pr))?;
            tasks::get_mut(c.state, task)?.merged_seen = Some(pr);
        }
        c.touch(task);
    }
    Ok(())
}

/// Whether [`found`] would change something, so the host need not write a journal entry.
pub fn changes(state: &State, seen: &Seen) -> bool {
    !unlinked(state).is_empty() || !own_now(state, seen).is_empty() || !plan(state, seen).is_empty()
}

/// Links what the host read to the tickets it is for, and brings the person's own work up to date.
pub fn found(c: &mut Change<'_>, seen: &Seen) -> IdeResult<()> {
    follow_own(c, seen)?;
    for (task, key) in unlinked(c.state) {
        if let Some(of) = mirror::ticket(c.state, &key) {
            review::link_named(c, task, of)?;
        }
    }
    for (key, mut after) in plan(c.state, seen) {
        let Some(card) = card_of(c.state, &key) else { continue };
        for work in after.iter_mut().filter(|w| w.change.is_none() && w.dropped_ms.is_none()) {
            let what = format!("Linked {key} to {} ({})", thing(work), why(work));
            let about = work.who.iter().map(String::as_str).chain([work.title.as_str()]).collect::<Vec<_>>();
            let undo = Undo::Work { ticket: key.clone(), work: work.id.clone() };
            work.change = Some(decide::did(c, Some(card), &what, &about.join(" · "), None, Some(undo)));
        }
        let gone: Vec<String> = known(c.state, &key)
            .iter()
            .filter(|w| !after.iter().any(|a| a.id == w.id))
            .filter_map(|w| w.change.clone())
            .collect();
        for change in gone {
            c.state.book.undo.remove(&change);
            if let Some(ch) = c.state.changes.iter_mut().find(|ch| ch.id == change) {
                ch.undoable = false;
            }
        }
        ticket::set_work(c, &key, after);
        c.touch(card);
    }
    Ok(())
}

/// Undo of a link: the work is not linked to the ticket again.
pub(super) fn unlink(c: &mut Change<'_>, key: &str, id: &str) -> IdeResult<()> {
    let now = c.now_ms;
    let of = c.state.book.tickets.iter_mut().find(|t| t.key == key);
    if let Some(work) = of.and_then(|t| t.work.iter_mut().find(|w| w.id == id)) {
        work.dropped_ms = Some(now);
        work.change = None;
    }
    if let Some(card) = card_of(c.state, key) {
        c.touch(card);
    }
    Ok(())
}

/// The person puts work back that they took off the ticket of `task`. It is on the record again, with
/// an Undo of its own.
pub(super) fn put_back(c: &mut Change<'_>, task: u32, id: &str) -> IdeResult<()> {
    let key = ticket_of(tasks::get(c.state, task)?).map(str::to_owned);
    let key = key.ok_or_else(|| IdeError::invalid(format!("#{task} has no Jira ticket.")))?;
    let mut all = known(c.state, &key).to_vec();
    let work = all.iter_mut().find(|w| w.id == id && w.dropped_ms.is_some());
    let work =
        work.ok_or_else(|| IdeError::not_found(format!("This was not taken off {key}, or it is back already.")))?;
    let what = format!("Put {} back on {key}", thing(work));
    let undo = Undo::Work { ticket: key.clone(), work: work.id.clone() };
    let change = decide::did(c, Some(task), &what, &work.title, None, Some(undo));
    work.dropped_ms = None;
    work.change = Some(change.clone());
    ticket::set_work(c, &key, all);
    c.task = Some(task);
    c.made = Some(change);
    c.touch(task);
    Ok(())
}

/// Pull requests of ticket `key` that the person took off it.
pub(super) fn dropped_pull_requests(state: &State, key: &str) -> Vec<u32> {
    known(state, key)
        .iter()
        .filter(|w| w.kind == TicketWorkKind::PullRequest && w.dropped_ms.is_some())
        .filter_map(|w| w.target.parse().ok())
        .collect()
}

/// What is linked to a ticket, for whoever reads all that was done for it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WorkKnown {
    pub branches: Vec<String>,
    pub pull_requests: Vec<u32>,
    /// Pull requests the person took off it.
    pub dropped: Vec<u32>,
    /// Commits up to then were taken off it.
    pub commits_since: Option<f64>,
}

pub fn known_work(state: &State, key: &str) -> WorkKnown {
    let mut out = WorkKnown { dropped: dropped_pull_requests(state, key), ..WorkKnown::default() };
    for work in known(state, key) {
        match work.kind {
            TicketWorkKind::Commits => out.commits_since = work.dropped_ms.or(work.since_ms),
            _ if work.dropped_ms.is_some() => {}
            TicketWorkKind::Branch => out.branches.push(work.target.clone()),
            TicketWorkKind::PullRequest => out.pull_requests.extend(work.target.parse::<u32>().ok()),
            TicketWorkKind::Conversation => {}
        }
    }
    for task in state.tasks.values().filter(|t| ticket_of(t) == Some(key)) {
        let board = task.card.mirror.iter().flat_map(|m| m.pull_requests.iter().map(|p| p.id));
        out.pull_requests.extend(board.chain(task.card.pull_request.iter().map(|p| p.id)));
    }
    out
}

/// Whether the message of a commit is for ticket `key`: its subject, or a line under one that names none.
pub fn is_for(message: &str, key: &str) -> bool {
    let projects = projects([key]);
    let (subject, body) = message.split_once('\n').unwrap_or((message, ""));
    let of = if keys(subject, &projects).is_empty() { body } else { subject };
    subjects(of, &projects).iter().any(|k| k.eq_ignore_ascii_case(key))
}

fn why(work: &TicketWork) -> &str {
    if work.count > 1 { "their messages name it" } else { &work.why }
}

/// "the conversation “Late orders”", "pull request 8801".
fn thing(work: &TicketWork) -> String {
    match work.kind {
        TicketWorkKind::Conversation => format!("the conversation “{}”", talk::first_line(&work.title)),
        TicketWorkKind::Branch => format!("the branch `{}`", work.title),
        TicketWorkKind::PullRequest => format!("pull request {}", work.target),
        TicketWorkKind::Commits if work.count > 1 => digits(work.count as usize, "commit", "commits"),
        TicketWorkKind::Commits => format!("the commit “{}”", talk::first_line(&work.title)),
    }
}

/// The work others did on ticket `key`, in words.
pub fn on(state: &State, key: &str) -> Option<String> {
    let there: Vec<String> = known(state, key).iter().filter(|w| w.dropped_ms.is_none()).map(thing).collect();
    (!there.is_empty()).then(|| super::view::listed(&there))
}

/// When a tracker's time was.
pub fn time_ms(text: &str) -> Option<f64> {
    text.parse::<jiff::Timestamp>().ok().map(|t| t.as_millisecond() as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::project;
    use crate::engine::{apply, settle, view};
    use crate::policy;
    use crate::state::Actor;

    struct Board {
        state: State,
        now: f64,
    }

    impl Board {
        /// A ticket somebody else works on, with what they did so far.
        fn new(seen: &Seen) -> Self {
            let mut state = project(1, 1);
            let mut task = TaskRecord::new(1, "Refund report for shops", 0.0);
            task.card.state = TaskState::Building;
            task.card.mirror = Some(Mirror {
                kind: MirrorKind::Following,
                key: "CRT-806".into(),
                status: "In Progress".into(),
                category: None,
                issue_type: None,
                assignee: Some("Ida Holm".into()),
                updated: None,
                pull_requests: vec![],
                comments: None,
                gone: false,
                parent: None,
            });
            state.tasks.insert(1, task);
            state.next_task = 2;
            let mut b = Self { state, now: 1e12 };
            b.found(seen);
            b
        }

        fn change(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) -> IdeResult<()> {
            self.now += 1000.0;
            let mut after = self.state.clone();
            let mut c = Change::new(&mut after, actor, self.now);
            f(&mut c)?;
            settle(&mut c);
            self.state = after;
            Ok(())
        }

        fn found(&mut self, seen: &Seen) {
            self.change(&Actor::Host, |c| found(c, seen)).unwrap();
            assert!(!changes(&self.state, seen), "the same reading changes something again");
        }

        fn you(&mut self, action: FactoryAction) -> IdeResult<()> {
            policy::check(&self.state, &Actor::Person, &action)?;
            self.change(&Actor::Person, |c| apply(c, action))
        }

        fn put_back(&mut self, work: &str) -> IdeResult<()> {
            self.you(FactoryAction::PutBackWork { task: 1, work: work.into() })
        }

        fn take_off(&mut self, work: &str) {
            let change = self.linked().into_iter().find(|w| w.id == work).and_then(|w| w.change).unwrap();
            self.you(FactoryAction::UndoChange { change }).unwrap();
        }

        fn linked(&self) -> Vec<TicketWork> {
            view::tickets(&self.state).into_iter().find(|t| t.key == "CRT-806").map(|t| t.work).unwrap_or_default()
        }
    }

    fn branch(name: &str) -> SeenBranch {
        SeenBranch { name: name.into(), who: Some("Ida Holm".into()), at_ms: 5.0, ..SeenBranch::default() }
    }

    fn commit(id: &str, at_ms: f64) -> SeenCommit {
        SeenCommit { id: id.into(), who: "Ida Holm".into(), at_ms, message: format!("CRT-806 Step {id}") }
    }

    #[test]
    fn work_that_was_taken_off_can_be_put_back_and_taken_off_again() {
        let pull_request = SeenPullRequest {
            id: 8790,
            title: "Refund report".into(),
            url: "https://example.org/pullrequest/8790".into(),
            source: "feature/CRT-806-refunds".into(),
            who: "Ida Holm".into(),
            state: TicketWorkState::Open,
            at_ms: 6.0,
            threads: None,
        };
        let talk = SeenConversation { id: "a".into(), title: "CRT-806 columns".into(), ..SeenConversation::default() };
        let seen = Seen {
            conversations: Some(vec![talk]),
            branches: Some(vec![branch("feature/CRT-806-refunds")]),
            commits: Some(vec![commit("1", 7.0), commit("2", 8.0)]),
            pull_requests: Some(vec![pull_request]),
        };
        let mut b = Board::new(&seen);
        let all: Vec<String> = b.linked().into_iter().map(|w| w.id).collect();
        assert_eq!(all.len(), 4);
        for id in &all {
            assert!(b.put_back(id).is_err(), "{id} was not taken off");
            for _ in 0..2 {
                b.take_off(id);
                assert!(!b.linked().iter().any(|w| w.id == *id));
                b.found(&seen);
                b.put_back(id).unwrap();
                assert!(b.put_back(id).is_err(), "once is enough");
                b.found(&seen);
                assert!(b.linked().iter().any(|w| w.id == *id), "{id} is not back");
            }
        }
        assert_eq!(b.linked().into_iter().find(|w| w.id == "commits").unwrap().count, 2);
        let said = &b.state.changes.iter().rev().find(|k| !k.undone).unwrap().what;
        assert!(said.starts_with("Put ") && said.ends_with(" back on CRT-806"), "{said}");
        assert!(b.put_back("branch:other").is_err());
    }

    #[test]
    fn new_commits_are_not_the_ones_that_were_taken_off() {
        let mut seen = Seen { commits: Some(vec![commit("1", 7.0)]), ..Seen::default() };
        let mut b = Board::new(&seen);
        b.take_off("commits");
        seen.commits.as_mut().unwrap().push(commit("2", b.now + 60_000.0));
        b.found(&seen);
        assert!(b.put_back("commits").is_err());
    }

    #[test]
    fn whoever_reads_the_whole_history_leaves_out_what_was_taken_off() {
        let pull_request = SeenPullRequest {
            id: 8790,
            title: "CRT-806 Refund report".into(),
            url: "https://example.org/pullrequest/8790".into(),
            source: "refunds".into(),
            who: "Ida Holm".into(),
            state: TicketWorkState::Merged,
            at_ms: 6.0,
            threads: None,
        };
        let mut b = Board::new(&Seen {
            branches: Some(vec![branch("feature/CRT-806-refunds")]),
            commits: Some(vec![commit("1", 7.0)]),
            pull_requests: Some(vec![pull_request]),
            ..Seen::default()
        });
        let all = known_work(&b.state, "CRT-806");
        assert_eq!(
            (all.branches.as_slice(), all.pull_requests.as_slice()),
            (&["feature/CRT-806-refunds".to_owned()][..], &[8790][..])
        );
        assert!(all.dropped.is_empty() && all.commits_since.is_none());
        b.take_off("pullRequest:8790");
        b.take_off("commits");
        let left = known_work(&b.state, "CRT-806");
        assert!(left.pull_requests.is_empty() && left.dropped == [8790] && left.commits_since.is_some());
        assert!(is_for("fix(crt-806): x", "CRT-806") && is_for("Columns\n\nRefs: CRT-806", "CRT-806"));
        assert!(!is_for("CRT-8061 x", "CRT-806") && !is_for("Merge CRT-806 into CRT-807", "CRT-806"));
    }

    impl Board {
        /// The person's own branch, with a pull request when it has a number.
        fn with_own(pull_request: Option<u32>) -> Self {
            let mut b = Self::new(&Seen::default());
            let mut task = TaskRecord::new(2, "Card deposits", 0.0);
            task.card.state = TaskState::Review;
            task.card.own = Some(OwnWork {
                kind: if pull_request.is_some() { OwnWorkKind::PullRequest } else { OwnWorkKind::Branch },
                label: pull_request.map_or_else(|| "feature/deposits".into(), |id| format!("PR {id}")),
                branch: Some("feature/deposits".into()),
                commit: Some("c1".into()),
                commits: 2,
                uncommitted: 3,
                last_ms: Some(5.0),
                session: None,
                agent: None,
                pull_request,
                url: None,
                threads: if pull_request.is_some() { 2 } else { 0 },
                author: None,
                asks_review: false,
            });
            b.state.tasks.insert(2, task);
            b.state.next_task = 3;
            b
        }

        fn own(&self) -> &OwnWork {
            self.state.tasks[&2].card.own.as_ref().unwrap()
        }

        fn line(&self) -> String {
            view::task(&self.state, 2).unwrap().card.line
        }
    }

    /// The person's branch with one more commit, and nothing left to commit.
    fn went_on(name: &str) -> SeenBranch {
        SeenBranch { commit: Some("c3".into()), ahead: 3, at_ms: 9.0, ..branch(name) }
    }

    fn of_own(state: TicketWorkState, threads: Option<u32>) -> Seen {
        let pull_request = SeenPullRequest {
            id: 8801,
            title: "Card deposits".into(),
            url: "https://example.org/pullrequest/8801".into(),
            source: "feature/deposits".into(),
            who: "Ida Holm".into(),
            state,
            at_ms: 9.0,
            threads,
        };
        Seen { pull_requests: Some(vec![pull_request]), ..Seen::default() }
    }

    #[test]
    fn a_hand_over_starts_from_the_newest_commit_of_the_person() {
        for name in ["feature/deposits", "origin/feature/deposits"] {
            let mut b = Board::with_own(None);
            let seen = Seen { branches: Some(vec![went_on(name)]), ..Seen::default() };
            assert!(changes(&b.state, &seen));
            b.found(&seen);
            let own = b.own();
            assert_eq!((own.commit.as_deref(), own.commits, own.uncommitted), (Some("c3"), 3, 0));
            assert_eq!(own.last_ms, Some(9.0));
            assert_eq!(b.line(), "Your branch, 3 commits");

            b.you(FactoryAction::HandToTeam { task: 2, repository: None }).unwrap();
            assert_eq!(b.state.tasks[&2].start_commit.as_deref(), Some("c3"));
            let mut said = b.state.messages.iter().filter(|m| m.task == Some(2)).map(|m| m.text.as_str());
            assert!(said.clone().any(|t| t.starts_with("It goes on from your 3 commits")), "{:?}", said.next_back());
        }
    }

    #[test]
    fn what_was_not_read_leaves_the_card_of_own_work_as_it_was() {
        let unread = SeenBranch { commit: None, ahead: 0, uncommitted: 3, ..branch("feature/deposits") };
        for seen in [
            Seen::default(),
            Seen { branches: Some(vec![went_on("deposits")]), ..Seen::default() },
            Seen { branches: Some(vec![unread]), ..Seen::default() },
            of_own(TicketWorkState::Open, None),
        ] {
            let mut b = Board::with_own(Some(8801));
            let before = b.own().clone();
            assert!(!changes(&b.state, &seen), "{seen:?}");
            b.found(&seen);
            assert_eq!(*b.own(), before);
        }
    }

    #[test]
    fn answered_comments_leave_the_card_of_the_persons_pull_request() {
        let mut b = Board::with_own(Some(8801));
        assert_eq!(b.line(), "Your pull request, 3 files not committed, 2 comments to answer");
        b.found(&of_own(TicketWorkState::Open, Some(1)));
        assert_eq!(b.own().threads, 1);
        b.found(&of_own(TicketWorkState::Open, Some(0)));
        assert_eq!(b.line(), "Your pull request, 3 files not committed");
        b.found(&of_own(TicketWorkState::Open, Some(2)));
        b.found(&of_own(TicketWorkState::Abandoned, None));
        assert_eq!((b.own().threads, b.state.tasks[&2].card.state), (0, TaskState::Review));
    }

    #[test]
    fn a_merged_pull_request_closes_the_card_of_the_persons_work_once() {
        let merged = of_own(TicketWorkState::Merged, None);
        let mut b = Board::with_own(Some(8801));
        b.state.tasks.get_mut(&2).unwrap().checks = work_checks();
        b.found(&merged);
        let task = &b.state.tasks[&2];
        assert_eq!((task.card.state, task.merged_outside()), (TaskState::Done, Some("8801")));
        assert_eq!((b.own().threads, b.line().as_str()), (0, "Merged outside the factory."));
        let said = b.state.messages.iter().rfind(|m| m.task == Some(2)).unwrap();
        assert_eq!(said.text, "Pull request 8801 was merged outside the factory");
        let refused = b.you(FactoryAction::HandToTeam { task: 2, repository: None }).unwrap_err();
        assert_eq!(refused.message, "#2 is done already.");

        b.you(FactoryAction::Reopen { tasks: vec![2], message: None }).unwrap();
        b.found(&merged);
        assert_eq!(b.state.tasks[&2].card.state, TaskState::Review, "it stays open when the person wants that");
        b.you(FactoryAction::HandToTeam { task: 2, repository: None }).unwrap();
    }

    #[test]
    fn a_pull_request_of_other_work_closes_nothing() {
        let mut b = Board::with_own(None);
        b.found(&of_own(TicketWorkState::Merged, None));
        assert_eq!(b.state.tasks[&2].card.state, TaskState::Review);
    }

    /// Drafts, which nobody approved.
    fn work_checks() -> Vec<TaskCheck> {
        tasks::new_checks(&[], &["A deposit is taken".to_owned()])
    }

    fn crt() -> BTreeSet<String> {
        ["CRT".to_owned()].into()
    }

    #[test]
    fn a_text_is_for_the_tickets_it_begins_with_or_the_only_one_it_names() {
        let of = |text: &str| subjects(text, &crt());
        assert_eq!(of("[CRT-692] Validate, as CRT-7 asked"), ["CRT-692"]);
        assert_eq!(of("[CRT-1][CRT-2] Both"), ["CRT-1", "CRT-2"]);
        assert_eq!(of("feat(api): CRT-1 like CRT-2"), ["CRT-1"]);
        assert_eq!(of("Refs: CRT-1, CRT-2"), ["CRT-1", "CRT-2"]);
        assert_eq!(of("fix(CRT-1): refuse late orders, see CRT-2"), ["CRT-1"]);
        assert_eq!(of("Merged PR 8790: [crt-670] Overrides"), ["CRT-670"]);
        assert_eq!(of("Refuse late orders (CRT-733)"), ["CRT-733"]);
        assert!(of("Merge CRT-1 into CRT-2").is_empty());
        assert!(of("Read it as UTF-8").is_empty());
    }

    #[test]
    fn a_key_is_a_whole_word() {
        assert_eq!(named("feature/CRT-692-validate", &crt()), ["CRT-692"]);
        assert_eq!(named("fix_crt-692_2", &crt()), ["CRT-692"]);
        assert_eq!(named("feature/CRT-6920-other", &crt()), ["CRT-6920"]);
        assert!(named("feature/XCRT-692", &crt()).is_empty());
        assert!(named("feature/CRT-692b", &crt()).is_empty());
        assert_eq!(named("ünï/CRT-1-é", &crt()), ["CRT-1"]);
    }
}
