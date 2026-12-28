//! Cards from evidence: which commits, conversations and tickets are the same piece of work, how
//! far it got, and where the sources disagree. The same evidence always gives the same cards with
//! the same ids, so a correction survives a second reading.

use super::board;
use super::evidence::*;
use crate::model::*;
use std::collections::{BTreeMap, BTreeSet, HashMap};

const MINUTE: f64 = 60_000.0;
const DAY: f64 = 24.0 * 60.0 * MINUTE;
/// Delivered cards made from commits alone; older work becomes one card.
const MOST_DELIVERED: usize = 40;
const MOST_MERGES: usize = 5;
/// Work without a ticket that nobody touched for this long is not on the board.
const OLD: f64 = 60.0 * DAY;

/// The cards with the sources' disagreements as questions.
#[derive(Clone, Debug, Default)]
pub struct Cards {
    pub found: Vec<FoundTask>,
    pub corrections: Vec<Correction>,
    /// What a card was called before a ticket or branch turned out to be the same work, to its id now.
    pub aliases: BTreeMap<String, String>,
    /// Branches too old to be on the board.
    pub old_branches: u32,
}

#[derive(Default)]
struct Draft {
    id: String,
    title: String,
    commits: Vec<usize>,
    sessions: Vec<usize>,
    tickets: Vec<usize>,
    worktrees: Vec<usize>,
    /// Branches with work the main one does not have.
    branches: BTreeSet<String>,
    /// What a document or the code says about it.
    rows: Vec<FoundEvidence>,
    /// Made from a document or notes in the code.
    said: Option<String>,
    /// Only an idea until the person says otherwise.
    idea: bool,
}

impl Draft {
    fn new(id: impl Into<String>, title: impl Into<String>) -> Self {
        Self { id: id.into(), title: title.into(), ..Default::default() }
    }
}

/// `now_ms`: 0 when not known; nothing counts as old then.
pub fn work_out(e: &Evidence, now_ms: f64) -> Cards {
    let mut drafts = tickets(e);
    let mut used = vec![false; e.commits.len()];
    let mut corrections = Vec::new();

    // A commit that names a ticket belongs to it. One that is not on the main branch yet has to be
    // the person's: a branch with what others wrote doesn't make their tickets the person's work.
    let by_ref: HashMap<String, usize> = drafts
        .iter()
        .enumerate()
        .flat_map(|(i, d)| d.tickets.iter().map(move |t| (i, *t)))
        .map(|(i, t)| (e.tickets[t].label.clone(), i))
        .collect();
    for (n, commit) in e.commits.iter().enumerate().filter(|(_, c)| c.landed || c.is_work()) {
        if let Some(&at) = commit.closes.iter().chain(&commit.refs).find_map(|r| by_ref.get(r)) {
            drafts[at].commits.push(n);
            used[n] = true;
        }
    }

    for (n, session) in e.sessions.iter().enumerate() {
        let named: Vec<usize> = {
            let mut seen = BTreeSet::new();
            session.refs.iter().filter_map(|r| by_ref.get(r).copied()).filter(|i| seen.insert(*i)).collect()
        };
        let mine: Vec<usize> = commits_of(e, session).into_iter().filter(|c| !used[*c]).collect();
        for c in &mine {
            used[*c] = true;
        }
        let own = session.branch.as_deref().filter(|b| !is_main(e, b));
        let there = || own.and_then(|b| drafts.iter().position(|d| on_branch(e, d, b)));
        let at = match named.first().copied().or_else(there) {
            Some(at) => {
                drafts[at].idea &= mine.is_empty() && session.files.is_empty();
                at
            }
            None if own.is_some_and(|b| has_work(e, b)) => {
                let branch = own.unwrap_or_default();
                let mut draft = branch_draft(e, branch);
                if !has_commits(e, branch) {
                    // Nothing is committed yet, so the conversation says best what it is.
                    draft.title = title_of(&session.title);
                }
                drafts.push(draft);
                drafts.len() - 1
            }
            None => {
                let mut draft = Draft::new(format!("session:{}", session.id), title_of(&session.title));
                draft.idea = mine.is_empty() && session.files.is_empty();
                drafts.push(draft);
                drafts.len() - 1
            }
        };
        drafts[at].sessions.push(n);
        drafts[at].commits.extend(mine);
        if named.len() > 1 {
            let labels: Vec<&str> = named.iter().map(|i| drafts[*i].title.as_str()).collect();
            corrections.push(Correction {
                id: format!("split:{}", drafts[at].id),
                kind: CorrectionKind::Split,
                tasks: named.iter().map(|i| drafts[*i].id.clone()).collect(),
                question: format!("One conversation, two pieces of work: {}.", labels.join(" and ")),
                evidence: vec![session_line(session)],
                required: false,
                answer: None,
                unsure: false,
            });
        }
    }

    branches(e, &mut drafts, &mut used);
    let attach = uncertain(e, &drafts, &mut used);
    delivered(e, &mut drafts, &mut used);
    said(e, &mut drafts);

    let dirty: BTreeMap<&str, usize> = e
        .worktrees
        .iter()
        .enumerate()
        .filter(|(_, w)| holds_work(e, w))
        .filter_map(|(i, w)| Some((w.branch.as_deref()?, i)))
        .collect();
    for draft in &mut drafts {
        draft.commits.sort_by(|a, b| e.commits[*a].at_ms.total_cmp(&e.commits[*b].at_ms));
        let open = draft.commits.iter().map(|c| &e.commits[*c]).filter(|c| !c.landed);
        draft.branches.extend(open.filter_map(|c| c.branch.clone()));
        let on = draft.sessions.iter().filter_map(|s| e.sessions[*s].branch.as_deref());
        let mut trees: Vec<usize> =
            draft.branches.iter().map(String::as_str).chain(on).filter_map(|b| dirty.get(b).copied()).collect();
        trees.sort_unstable();
        trees.dedup();
        draft.worktrees = trees;
    }
    let mut old_branches = 0;
    drafts.retain(|d| {
        let old = is_old(e, d, now_ms);
        old_branches += if old { d.branches.len() as u32 } else { 0 };
        !old
    });
    let mut aliases = BTreeMap::new();
    for d in &drafts {
        let branches = d.branches.iter().map(|b| format!("branch:{b}"));
        let sessions = d.sessions.iter().map(|s| format!("session:{}", e.sessions[*s].id));
        let tickets = d.tickets.iter().map(|t| ticket_id(&e.tickets[*t]));
        for name in branches.chain(sessions).chain(tickets).filter(|name| *name != d.id) {
            aliases.entry(name).or_insert_with(|| d.id.clone());
        }
    }

    let found: Vec<FoundTask> = drafts.iter().map(|d| card(e, d)).collect();
    corrections.extend(attach);
    corrections.extend(disagreements(e, &drafts, &found));
    corrections.extend(merges(e, &drafts, &found));
    corrections.extend(who(e, &drafts, &found));
    let known: BTreeSet<&str> = found.iter().map(|f| f.id.as_str()).collect();
    corrections.retain(|c| c.tasks.iter().all(|t| known.contains(t.as_str())));
    Cards { found, corrections, aliases, old_branches }
}

fn is_main(e: &Evidence, branch: &str) -> bool {
    let main = if e.project.branch.is_empty() { "main" } else { e.project.branch.as_str() };
    branch == main
}

/// Commits of the person that the main branch does not have.
fn has_commits(e: &Evidence, branch: &str) -> bool {
    e.commits.iter().any(|c| !c.landed && c.is_work() && c.branch.as_deref() == Some(branch))
}

/// The person's commits the main branch does not have, or files that are not committed.
fn has_work(e: &Evidence, branch: &str) -> bool {
    has_commits(e, branch) || e.worktrees.iter().any(|w| holds_work(e, w) && w.branch.as_deref() == Some(branch))
}

/// Files that are not committed and belong to a branch of their own. Those on the main branch are
/// nobody's piece of work yet.
pub(super) fn holds_work(e: &Evidence, w: &WorktreeFact) -> bool {
    !w.dirty.is_empty() && (!w.main || w.branch.as_deref().is_some_and(|b| !is_main(e, b)))
}

/// Whether `branch` is where the work of a card is.
fn on_branch(e: &Evidence, d: &Draft, branch: &str) -> bool {
    d.branches.contains(branch)
        || d.sessions.iter().any(|s| e.sessions[*s].branch.as_deref() == Some(branch))
        || d.tickets
            .iter()
            .any(|t| e.tickets[*t].branch.as_deref() == Some(branch) || names_ticket(branch, &e.tickets[*t].label))
        || d.commits.iter().any(|c| e.commits[*c].branch.as_deref() == Some(branch))
}

fn branch_draft(e: &Evidence, branch: &str) -> Draft {
    let mut draft = Draft::new(format!("branch:{branch}"), title_of(&branch_title(branch)));
    draft.said = Some(match e.worktrees.iter().find(|w| w.branch.as_deref() == Some(branch)) {
        Some(w) => format!("Worktree {}", w.name),
        None => format!("Branch {branch}"),
    });
    draft.branches.insert(branch.to_owned());
    draft
}

/// Begun and left: no ticket asks for it and nothing of it lies around uncommitted.
fn is_old(e: &Evidence, d: &Draft, now_ms: f64) -> bool {
    let begun = !d.branches.is_empty() || (!d.sessions.is_empty() && !d.idea);
    let landed = d.commits.iter().any(|c| e.commits[*c].landed);
    let commits = d.commits.iter().map(|c| e.commits[*c].at_ms);
    let last = commits.chain(d.sessions.iter().map(|s| e.sessions[*s].to_ms)).fold(0.0, f64::max);
    let is_kept = |row: &String| {
        row.strip_prefix("branch:").is_some_and(|b| d.branches.contains(b))
            || row.strip_prefix("session:").is_some_and(|id| d.sessions.iter().any(|s| e.sessions[*s].id == id))
    };
    now_ms > 0.0
        && !e.begun.iter().any(is_kept)
        && begun
        && !landed
        && d.tickets.is_empty()
        && d.worktrees.is_empty()
        && last > 0.0
        && now_ms - last > OLD
}

pub(super) fn ticket_id(t: &TicketFact) -> String {
    format!("ticket:{}:{}", t.provider, t.label)
}

/// Issues become cards; a pull request joins the issue it names. Those of other people don't, also
/// when they are finished.
fn tickets(e: &Evidence) -> Vec<Draft> {
    let mut drafts: Vec<Draft> = Vec::new();
    let mut at: HashMap<&str, usize> = HashMap::new();
    for (n, t) in e.tickets.iter().enumerate().filter(|(_, t)| t.merged.is_none() && t.is_shown()) {
        // Closed without being done: nothing to show, unless the person worked on it (then it is asked).
        let worked = e.commits.iter().any(|c| c.is_work() && c.refs.contains(&t.label));
        if !t.open && !t.done && !worked {
            continue;
        }
        let mut draft = Draft::new(ticket_id(t), title_of(&t.title));
        draft.tickets.push(n);
        at.insert(&t.label, drafts.len());
        drafts.push(draft);
    }
    for (n, t) in e.tickets.iter().enumerate().filter(|(_, t)| t.merged.is_some() && t.is_shown()) {
        let in_title = refs(&t.title);
        let named = t.refs.iter().chain(&in_title).find_map(|r| at.get(r.as_str()).copied());
        // `ORD-806-refund-report` is the branch of ORD-806.
        let by_branch = || {
            let branch = t.branch.as_deref()?;
            let names = |i: &usize| !e.tickets[*i].label.starts_with('#') && names_ticket(branch, &e.tickets[*i].label);
            drafts.iter().position(|d| d.tickets.iter().any(names))
        };
        if let Some(i) = named.or_else(by_branch) {
            drafts[i].tickets.push(n);
        } else if t.open || t.merged == Some(true) {
            let mut draft = Draft::new(ticket_id(t), title_of(&t.title));
            draft.tickets.push(n);
            drafts.push(draft);
        }
    }
    drafts
}

/// The person's commits made in a conversation: those its transcript names, else those made while it
/// ran that touch its files.
pub(super) fn commits_of(e: &Evidence, s: &SessionFact) -> Vec<usize> {
    let named: Vec<usize> = e
        .commits
        .iter()
        .enumerate()
        .filter(|(_, c)| c.is_persons() && s.commits.iter().any(|id| id.len() >= 7 && c.id.starts_with(id.as_str())))
        .map(|(n, _)| n)
        .collect();
    if !named.is_empty() {
        return named;
    }
    e.commits
        .iter()
        .enumerate()
        .filter(|(_, c)| {
            !c.merge && c.is_work() && c.at_ms >= s.from_ms - 5.0 * MINUTE && c.at_ms <= s.to_ms + 30.0 * MINUTE
        })
        .filter(|(_, c)| s.files.is_empty() || c.files.iter().any(|f| s.files.contains(f)))
        .map(|(n, _)| n)
        .collect()
}

/// The person's work on branches that never reached the main one, and worktrees with uncommitted
/// work. What others wrote counts only on the branch of a ticket that has a card.
fn branches(e: &Evidence, drafts: &mut Vec<Draft>, used: &mut [bool]) {
    let mut by_branch: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
    let mut of_others: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
    for (n, c) in e.commits.iter().enumerate() {
        if !used[n]
            && !c.landed
            && let Some(branch) = &c.branch
        {
            let of = if c.is_work() { &mut by_branch } else { &mut of_others };
            of.entry(branch).or_default().push(n);
            used[n] = true;
        }
    }
    // Among the older ones that were not read are some of the person's, or nobody can say.
    for b in e.branches.iter().filter(|b| b.own.is_none_or(|own| own > 0) && of_others.contains_key(b.name.as_str())) {
        by_branch.entry(&b.name).or_default();
    }
    for w in e.worktrees.iter().filter(|w| holds_work(e, w)) {
        if let Some(branch) = &w.branch {
            by_branch.entry(branch).or_default();
        }
    }
    for (branch, commits) in by_branch {
        // The branch of a card that is already there.
        match drafts.iter().position(|d| on_branch(e, d, branch)) {
            Some(i) => {
                drafts[i].commits.extend(commits);
                drafts[i].branches.insert(branch.to_owned());
            }
            None => {
                let mut draft = branch_draft(e, branch);
                draft.commits = commits;
                drafts.push(draft);
            }
        }
    }
    for (branch, commits) in of_others.into_iter().filter(|(b, _)| !has_commits(e, b)) {
        let is_its = |d: &Draft| {
            let tickets: Vec<&TicketFact> = d.tickets.iter().map(|t| &e.tickets[*t]).collect();
            board::is_for(&tickets, branch)
        };
        if let Some(d) = drafts.iter_mut().find(|d| is_its(d)) {
            d.commits.extend(commits);
            d.branches.insert(branch.to_owned());
        }
    }
}

pub(super) fn names_ticket(branch: &str, label: &str) -> bool {
    let digits = label.trim_start_matches('#');
    branch
        .split(|c: char| !(c.is_ascii_alphanumeric() || (c == '-' && !label.starts_with('#'))))
        .any(|part| part.eq_ignore_ascii_case(digits) || part.to_ascii_uppercase().starts_with(&format!("{digits}-")))
}

/// A landed commit of the person near a card in place and time that nothing ties to it: it is shown
/// on the card and they can take it off.
fn uncertain(e: &Evidence, drafts: &[Draft], used: &mut [bool]) -> Vec<Correction> {
    let mut out = Vec::new();
    for (n, commit) in e.commits.iter().enumerate() {
        if used[n] || commit.merge || !commit.is_work() || commit.files.is_empty() || commit.files.len() > 8 {
            continue;
        }
        let near = drafts.iter().filter(|d| !d.sessions.is_empty()).find_map(|d| {
            let last = d.sessions.iter().map(|s| e.sessions[*s].to_ms).fold(0.0, f64::max);
            let areas: BTreeSet<&str> = d
                .commits
                .iter()
                .flat_map(|c| &e.commits[*c].files)
                .chain(d.sessions.iter().flat_map(|s| &e.sessions[*s].files))
                .map(|f| folder(f))
                .collect();
            let (inside, outside): (Vec<&String>, Vec<&String>) =
                commit.files.iter().partition(|f| areas.contains(folder(f)));
            (!inside.is_empty() && commit.at_ms > last && commit.at_ms - last < 4.0 * DAY)
                .then_some((d, last, inside, outside))
        });
        let Some((draft, last, inside, outside)) = near else { continue };
        used[n] = true;
        let mut evidence = vec![
            format!("Commit “{}”, by {}", short(&commit.subject, 90), commit.author),
            format!("Changes {}", commit.files.iter().take(4).cloned().collect::<Vec<_>>().join(", ")),
            format!(
                "For: it changes {}, {} after the conversation.",
                folder(inside[0]),
                days((commit.at_ms - last) / DAY)
            ),
        ];
        evidence.push(match outside.first() {
            Some(file) => format!("Against: it also changes {file}, and no conversation mentions it."),
            None => "Against: no conversation mentions it.".into(),
        });
        out.push(Correction {
            id: format!("attach:{}:{}", draft.id, short_id(&commit.id)),
            kind: CorrectionKind::Attach,
            tasks: vec![draft.id.clone()],
            question: format!("Is commit {} part of {}?", short_id(&commit.id), draft.title),
            evidence,
            required: false,
            answer: None,
            unsure: false,
        });
    }
    out
}

fn days(n: f64) -> String {
    match n.round() as u32 {
        0 => "the same day".into(),
        1 => "one day".into(),
        n => format!("{n} days"),
    }
}

/// What remains of the person's commits on the main branch, grouped by place and week. What others
/// finished is not on the board.
fn delivered(e: &Evidence, drafts: &mut Vec<Draft>, used: &mut [bool]) {
    let mut groups: Vec<(String, f64, Vec<usize>)> = Vec::new();
    let left = |n: &usize| !used[*n] && e.commits[*n].landed && e.commits[*n].is_work();
    let mut order: Vec<usize> = (0..e.commits.len()).filter(left).collect();
    order.sort_by(|a, b| e.commits[*a].at_ms.total_cmp(&e.commits[*b].at_ms));
    for n in order {
        let c = &e.commits[n];
        used[n] = true;
        if c.merge || is_upkeep(&c.subject) {
            continue;
        }
        let place = scope(&c.subject).unwrap_or_else(|| main_area(&c.files));
        match groups.iter_mut().rev().find(|(p, last, _)| *p == place && c.at_ms - last < 7.0 * DAY) {
            Some((_, last, commits)) => {
                *last = c.at_ms;
                commits.push(n);
            }
            None => groups.push((place, c.at_ms, vec![n])),
        }
    }
    let old = groups.len().saturating_sub(MOST_DELIVERED);
    let earlier: Vec<usize> = groups.drain(..old).flat_map(|(_, _, commits)| commits).collect();
    if let Some(first) = earlier.first() {
        let mut draft = Draft::new(format!("commit:{}", short_id(&e.commits[*first].id)), "Earlier work");
        draft.said = Some(format!("{} older commits, not read one by one", earlier.len()));
        draft.commits = earlier;
        drafts.push(draft);
    }
    for (_, _, commits) in groups {
        // The commit that says most names the group: a feature first, then the largest change.
        let name = commits
            .iter()
            .max_by_key(|n| {
                let c = &e.commits[**n];
                (c.subject.starts_with("feat"), c.files.len(), std::cmp::Reverse(**n))
            })
            .map(|n| title_of(&e.commits[*n].subject))
            .unwrap_or_default();
        let mut draft = Draft::new(format!("commit:{}", short_id(&e.commits[commits[0]].id)), name);
        draft.commits = commits;
        drafts.push(draft);
    }
}

/// Open boxes in the documents and notes in the code.
fn said(e: &Evidence, drafts: &mut Vec<Draft>) {
    for doc in &e.docs {
        for (n, text) in doc.open.iter().take(20).enumerate() {
            let words = words(text);
            if drafts.iter().any(|d| alike(&words, &self::words(&d.title)) >= 0.6 && !d.tickets.is_empty()) {
                continue;
            }
            let id = blake3::hash(format!("{}\0{text}", doc.path).as_bytes()).to_hex()[..10].to_owned();
            let mut draft = Draft::new(format!("doc:{id}"), title_of(text));
            draft.said = Some(format!("{}{}", board::OPEN_ITEM, doc.path));
            draft.rows.push(FoundEvidence {
                id: format!("doc:{id}"),
                kind: EvidenceKind::Document,
                text: match doc.lines.get(n) {
                    Some(line) => format!("{}, line {line}", doc.path),
                    None => doc.path.clone(),
                },
                meta: None,
                url: None,
            });
            drafts.push(draft);
        }
    }
    let mut notes: BTreeMap<String, Vec<&NoteFact>> = BTreeMap::new();
    for note in &e.notes {
        notes.entry(area(&note.path)).or_default().push(note);
    }
    let mut notes: Vec<_> = notes.into_iter().collect();
    notes.sort_by_key(|(_, n)| std::cmp::Reverse(n.len()));
    for (place, notes) in notes.into_iter().take(5) {
        let mut draft = Draft::new(format!("notes:{place}"), format!("Notes left in {place}"));
        draft.idea = true;
        draft.said = Some(format!(
            "{} in the code, first {}:{} “{}”",
            count(notes.len(), "note", "notes"),
            notes[0].path,
            notes[0].line,
            short(&notes[0].text, 60)
        ));
        draft.rows.extend(notes.iter().take(5).map(|note| FoundEvidence {
            id: format!("note:{}:{}", note.path, note.line),
            kind: EvidenceKind::File,
            text: format!("{}, line {}", note.path, note.line),
            meta: Some(short(&note.text, 60)),
            url: None,
        }));
        drafts.push(draft);
    }
}

fn card(e: &Evidence, d: &Draft) -> FoundTask {
    let tickets: Vec<&TicketFact> = d.tickets.iter().map(|t| &e.tickets[*t]).collect();
    let commits: Vec<&CommitFact> = d.commits.iter().map(|c| &e.commits[*c]).collect();
    let sessions: Vec<&SessionFact> = d.sessions.iter().map(|s| &e.sessions[*s]).collect();
    let landed = commits.iter().any(|c| c.landed);
    let trees: Vec<&WorktreeFact> = d.worktrees.iter().map(|w| &e.worktrees[*w]).collect();
    let unlanded = commits.iter().any(|c| !c.landed) || !trees.is_empty() || d.id.starts_with("branch:");
    let issue_open = tickets.iter().any(|t| t.open);
    let closed = !tickets.is_empty() && tickets.iter().all(|t| !t.open);
    let merged = tickets.iter().any(|t| t.merged == Some(true));
    let sent = tickets.iter().any(|t| t.open && t.merged.is_some());
    let started = !commits.is_empty() || sessions.iter().any(|s| !s.files.is_empty()) || unlanded || sent;
    let tests = proven(&commits, &sessions);
    let state = if unlanded || issue_open {
        if started || merged { FoundState::Started } else { FoundState::ToDo }
    } else if landed || merged || (closed && tickets.iter().any(|t| t.done)) {
        // Only a recorded run that came after the last change proves anything.
        if tests.is_some() { FoundState::Verified } else { FoundState::Delivered }
    } else if started {
        FoundState::Started
    } else {
        FoundState::ToDo
    };

    let files: BTreeSet<&str> = commits.iter().flat_map(|c| c.files.iter().map(String::as_str)).collect();
    let asks: Vec<String> = tickets.iter().flat_map(|t| t.asks.iter().cloned()).take(8).collect();
    let size = if d.commits.is_empty() && d.sessions.is_empty() {
        match asks.len() {
            _ if d.id.starts_with("notes:") => TaskSize::Small,
            0..=5 => TaskSize::Medium,
            _ => TaskSize::Large,
        }
    } else if files.len() <= 3 && commits.len() <= 2 {
        TaskSize::Small
    } else if files.len() > 15 || commits.len() > 10 {
        TaskSize::Large
    } else {
        TaskSize::Medium
    };
    let label = |names: &[&str]| {
        tickets.iter().flat_map(|t| &t.labels).any(|l| {
            let l = l.to_ascii_lowercase();
            names.iter().any(|n| l.split(|c: char| !c.is_ascii_alphanumeric()).any(|w| w == *n))
        })
    };
    let priority = if label(&["p0", "p1", "high", "highest", "critical", "urgent", "blocker"]) {
        TaskPriority::High
    } else if d.idea || label(&["p3", "p4", "low", "lowest", "minor", "trivial"]) {
        TaskPriority::Low
    } else {
        TaskPriority::Normal
    };

    let mut origin: Vec<String> = Vec::new();
    origin.extend(d.said.clone());
    if let Some(s) = sessions.last() {
        origin.push(session_line(s));
    }
    origin.extend(tickets.iter().take(2).map(|t| {
        let what = if t.merged.is_some() { "pull request" } else { "issue" };
        if t.provider == "Jira" { format!("Jira {}", t.label) } else { format!("{} {what} {}", t.provider, t.label) }
    }));
    if !commits.is_empty() && !d.said.as_deref().is_some_and(|s| s.contains("commits")) {
        origin.push(count(commits.len(), "commit", "commits"));
    }
    if let Some(n) = tests {
        origin.push(format!("{} recorded", count(n as usize, "passing test", "passing tests")));
    }
    let no_transcript = sessions.iter().any(|s| !s.transcript);
    if no_transcript {
        origin.push("no transcript".into());
    }
    let mut evidence = board::rows(e, &tickets, &commits, &sessions, &d.branches, &trees);
    evidence.extend(d.rows.iter().cloned());
    let mut card = FoundTask {
        id: d.id.clone(),
        title: d.title.clone(),
        size,
        priority,
        state,
        origin: origin.join(", "),
        who: author(&commits).or_else(|| sessions.last().map(|s| s.provider.clone())).unwrap_or_default(),
        sources: tickets.iter().map(|t| reference(t)).collect(),
        commits: commits.iter().map(|c| c.id.clone()).collect(),
        drafted: asks.clone(),
        checks: asks,
        partial: no_transcript || d.title == "Earlier work",
        accepted: !d.idea,
        evidence,
        whose: FoundWhose::default(),
        column: TaskState::Planned,
        reason: None,
        order: None,
        work: None,
        key: None,
        status: None,
        assignee: None,
        number: None,
    };
    board::settle(e, &mut card);
    card
}

fn reference(t: &TicketFact) -> ExternalRef {
    ExternalRef {
        provider: t.provider.clone(),
        label: t.label.clone(),
        url: t.url.clone(),
        state: Some(t.state.clone()),
        pending: None,
    }
}

/// Tests that passed in a recorded run after the last change to the work.
fn proven(commits: &[&CommitFact], sessions: &[&SessionFact]) -> Option<u32> {
    let last = commits.iter().map(|c| c.at_ms).fold(0.0, f64::max);
    sessions.iter().filter(|s| s.to_ms + 30.0 * MINUTE >= last).filter_map(|s| s.tests).max().filter(|n| *n > 0)
}

fn author(commits: &[&CommitFact]) -> Option<String> {
    let mut by: BTreeMap<&str, usize> = BTreeMap::new();
    for c in commits {
        *by.entry(&c.author).or_default() += 1;
    }
    by.into_iter().max_by_key(|(_, n)| *n).map(|(who, _)| who.to_owned())
}

/// One source says finished, another says open.
fn disagreements(e: &Evidence, drafts: &[Draft], found: &[FoundTask]) -> Vec<Correction> {
    let mut out = Vec::new();
    for (d, f) in drafts.iter().zip(found) {
        for t in d.tickets.iter().map(|t| &e.tickets[*t]).filter(|t| t.merged.is_none()) {
            let closing = d.commits.iter().map(|c| &e.commits[*c]).find(|c| c.landed && c.closes.contains(&t.label));
            if t.open
                && let Some(c) = closing
            {
                out.push(Correction {
                    id: format!("finished:{}", d.id),
                    kind: CorrectionKind::Drop,
                    tasks: vec![d.id.clone()],
                    question: format!("Is {} finished? The sources disagree.", d.title),
                    evidence: vec![
                        format!("{} {} is still {}.", t.provider, t.label, t.state.to_lowercase()),
                        format!("Commit {} on the main branch says it closes it.", short_id(&c.id)),
                    ],
                    required: false,
                    answer: None,
                    unsure: false,
                });
            }
            if !t.open && matches!(f.state, FoundState::Started) {
                let where_ = d
                    .worktrees
                    .first()
                    .map(|w| format!("Worktree {} has {}.", e.worktrees[*w].name, uncommitted(&e.worktrees[*w])))
                    .or_else(|| {
                        let c = d.commits.iter().map(|c| &e.commits[*c]).find(|c| !c.landed)?;
                        Some(format!("Branch {} has work that was never merged.", c.branch.as_deref()?))
                    });
                if let Some(line) = where_ {
                    out.push(Correction {
                        id: format!("closed:{}", d.id),
                        kind: CorrectionKind::Drop,
                        tasks: vec![d.id.clone()],
                        question: format!("Leave out {}? Its ticket is closed, but work is open.", d.title),
                        evidence: vec![format!("{} {} is {}.", t.provider, t.label, t.state.to_lowercase()), line],
                        required: false,
                        answer: None,
                        unsure: false,
                    });
                }
            }
        }
        // A document still lists what a commit delivered.
        if d.id.starts_with("doc:") {
            let wanted = words(&d.title);
            let done = e.commits.iter().filter(|c| c.landed).find(|c| alike(&wanted, &words(&c.subject)) >= 0.6);
            if let Some(c) = done {
                out.push(Correction {
                    id: format!("finished:{}", d.id),
                    kind: CorrectionKind::Drop,
                    tasks: vec![d.id.clone()],
                    question: format!("Is {} finished? The sources disagree.", d.title),
                    evidence: vec![
                        format!("{}.", d.said.clone().unwrap_or_default()),
                        format!("Commit {} says “{}”.", short_id(&c.id), short(&c.subject, 80)),
                    ],
                    required: false,
                    answer: None,
                    unsure: false,
                });
            }
        }
    }
    out
}

fn uncommitted(w: &WorktreeFact) -> String {
    format!("uncommitted work in {}", count(w.dirty.len(), "file", "files"))
}

/// Two cards that look like the same work: the same words, or the same files in the same week.
fn merges(e: &Evidence, drafts: &[Draft], found: &[FoundTask]) -> Vec<Correction> {
    let shapes: Vec<_> = drafts
        .iter()
        .map(|d| {
            let files: BTreeSet<&str> =
                d.commits.iter().flat_map(|c| e.commits[*c].files.iter().map(String::as_str)).collect();
            let last = d.commits.iter().map(|c| e.commits[*c].at_ms).fold(0.0, f64::max);
            (words(&d.title), files, last)
        })
        .collect();
    let mut out = Vec::new();
    let mut taken = BTreeSet::new();
    for a in 0..drafts.len() {
        for b in a + 1..drafts.len() {
            if out.len() == MOST_MERGES {
                return out;
            }
            if taken.contains(&a) || taken.contains(&b) || [a, b].iter().any(|i| drafts[*i].id.starts_with("notes:")) {
                continue;
            }
            let ((wa, fa, ta), (wb, fb, tb)) = (&shapes[a], &shapes[b]);
            let same_words = alike(wa, wb) >= 0.6;
            let shared = fa.intersection(fb).count();
            let same_files = shared >= 2 && shared * 10 >= fa.len().min(fb.len()) * 7 && (ta - tb).abs() < 7.0 * DAY;
            if !same_words && !same_files {
                continue;
            }
            taken.extend([a, b]);
            let mut why = Vec::new();
            if same_words {
                why.push("almost the same name".to_owned());
            }
            if same_files {
                why.push("same files, same week".to_owned());
            }
            out.push(Correction {
                id: format!("merge:{}:{}", drafts[a].id, drafts[b].id),
                kind: CorrectionKind::Merge,
                tasks: vec![drafts[a].id.clone(), drafts[b].id.clone()],
                question: format!("Two cards for the same work: {}.", why.join(", ")),
                evidence: vec![
                    format!("{}: {}", found[a].title, found[a].origin),
                    format!("{}: {}", found[b].title, found[b].origin),
                ],
                required: false,
                answer: None,
                unsure: false,
            });
        }
    }
    out
}

/// Work under the person's name that the commits say an agent wrote.
fn who(e: &Evidence, drafts: &[Draft], found: &[FoundTask]) -> Vec<Correction> {
    drafts
        .iter()
        .zip(found)
        .filter_map(|(d, f)| {
            let helpers: Vec<&str> = d.commits.iter().filter_map(|c| e.commits[*c].helper.as_deref()).collect();
            let helper = *helpers.first()?;
            (helpers.len() * 2 > d.commits.len() && f.who != helper && d.title != "Earlier work").then(|| Correction {
                id: format!("who:{}", d.id),
                kind: CorrectionKind::Who,
                tasks: vec![d.id.clone()],
                question: if f.who == "You" {
                    format!("Shown as your work. The commits say {helper} wrote it.")
                } else {
                    format!("Shown as the work of {}. The commits say {helper} wrote it.", f.who)
                },
                evidence: vec![format!("{} of {} commits name {helper}.", helpers.len(), d.commits.len())],
                required: false,
                answer: None,
                unsure: false,
            })
        })
        .take(8)
        .collect()
}

/// Carries out one answered correction on the cards.
pub fn correct(e: &Evidence, found: &mut Vec<FoundTask>, c: &Correction, apply: bool) {
    let at = |found: &[FoundTask], id: &str| found.iter().position(|f| f.id == id);
    match c.kind {
        CorrectionKind::Merge if apply => {
            for id in c.tasks.iter().skip(1) {
                let (Some(into), Some(from)) = (c.tasks.first().and_then(|t| at(found, t)), at(found, id)) else {
                    continue;
                };
                if into == from {
                    continue;
                }
                let gone = found.remove(from);
                let into = if from < into { into - 1 } else { into };
                let card = &mut found[into];
                card.origin = format!("{}; {}, two cards merged", card.origin, gone.origin);
                card.size = card.size.max(gone.size);
                card.priority = card.priority.max(gone.priority);
                card.state = match (card.state.min(gone.state), card.state.max(gone.state)) {
                    (a, b) if a == b => a,
                    (FoundState::Delivered, FoundState::Verified) => FoundState::Delivered,
                    _ => FoundState::Started,
                };
                card.partial |= gone.partial;
                card.accepted |= gone.accepted;
                card.commits.extend(gone.commits);
                card.sources.extend(gone.sources);
                card.checks.extend(gone.checks);
                card.drafted.extend(gone.drafted);
                for row in gone.evidence {
                    if !card.evidence.iter().any(|r| r.id == row.id) {
                        card.evidence.push(row);
                    }
                }
                board::settle(e, card);
            }
        }
        CorrectionKind::Split if apply => {
            // Both pieces exist already; the conversation counts for each of them.
            for id in &c.tasks {
                if let Some(i) = at(found, id)
                    && !found[i].origin.contains("part of a conversation")
                {
                    found[i].origin.push_str(", part of a conversation about more than one thing");
                }
            }
        }
        CorrectionKind::Who if apply => {
            for id in &c.tasks {
                let Some(i) = at(found, id) else { continue };
                let helper = found[i]
                    .commits
                    .iter()
                    .find_map(|id| e.commits.iter().find(|c| c.id == *id).and_then(|c| c.helper.clone()));
                if let Some(helper) = helper {
                    found[i].who = helper;
                }
            }
        }
        CorrectionKind::Attach => {
            let short = c.id.rsplit(':').next().unwrap_or_default();
            let Some(commit) = e.commits.iter().find(|c| short_id(&c.id) == short) else { return };
            if apply && let Some(i) = c.tasks.first().and_then(|t| at(found, t)) {
                found[i].commits.push(commit.id.clone());
                found[i].evidence.push(board::commit_row(commit, Some("same folder")));
            }
        }
        CorrectionKind::Drop if apply => {
            for id in &c.tasks {
                let Some(i) = at(found, id) else { continue };
                if c.id.starts_with("finished:") {
                    // Delivered, but only a recorded check verifies.
                    found[i].state = FoundState::Delivered;
                    board::settle(e, &mut found[i]);
                } else {
                    found[i].accepted = false;
                }
            }
        }
        _ => {}
    }
}

/// The id of a correction the person makes on their own; the same one again replaces it.
pub fn own_id(kind: CorrectionKind, tasks: &[String], note: &str) -> String {
    let word = match kind {
        CorrectionKind::Merge => "merge",
        CorrectionKind::Split => "split",
        CorrectionKind::Who => "who",
        CorrectionKind::Attach => "attach",
        CorrectionKind::Drop => "drop",
    };
    let id = format!("own:{word}:{}", tasks.join(":"));
    // A card can get more than one commit and be split more than once.
    match kind {
        CorrectionKind::Attach | CorrectionKind::Split => {
            format!("{id}:{}", &blake3::hash(note.as_bytes()).to_hex()[..8])
        }
        _ => id,
    }
}

/// Commits and tickets that `note` names, by the start of a commit's id or a ticket's label.
fn named<'a>(e: &'a Evidence, note: &str) -> (Vec<&'a CommitFact>, Vec<&'a TicketFact>) {
    let words: Vec<&str> = note.split(|c: char| c.is_whitespace() || c == ',').filter(|w| !w.is_empty()).collect();
    let commits = e.commits.iter().filter(|c| words.iter().any(|w| w.len() >= 7 && c.id.starts_with(*w))).collect();
    let tickets = e.tickets.iter().filter(|t| words.iter().any(|w| t.label.eq_ignore_ascii_case(w))).collect();
    (commits, tickets)
}

/// Why the person's own correction can't be made, if it can't.
pub fn refuse(e: &Evidence, found: &[FoundTask], kind: CorrectionKind, tasks: &[String], note: &str) -> Option<String> {
    if let Some(gone) = tasks.iter().find(|t| !found.iter().any(|f| f.id == **t)) {
        return Some(format!("There is no card {gone} in this review"));
    }
    let different: BTreeSet<&String> = tasks.iter().collect();
    let empty = note.trim().is_empty();
    let why = match kind {
        CorrectionKind::Merge if different.len() < 2 => "Pick at least two cards to merge",
        CorrectionKind::Split if tasks.len() != 1 => "Pick one card to split",
        CorrectionKind::Split if empty => "Name each new piece on its own line",
        CorrectionKind::Attach if tasks.len() != 1 => "Pick the one card it belongs to",
        CorrectionKind::Attach
            if {
                let (c, t) = named(e, note);
                c.is_empty() && t.is_empty()
            } =>
        {
            "Name a commit or a ticket that was read"
        }
        CorrectionKind::Who if empty => "Say who did it",
        _ if tasks.is_empty() => "Pick a card",
        _ => return None,
    };
    Some(why.into())
}

/// Carries out the person's own correction. `None` when its cards are no longer there.
pub fn propose(
    e: &Evidence,
    found: &mut Vec<FoundTask>,
    kind: CorrectionKind,
    tasks: &[String],
    note: &str,
) -> Option<Correction> {
    if refuse(e, found, kind, tasks, note).is_some() {
        return None;
    }
    let titles: Vec<String> =
        tasks.iter().filter_map(|t| found.iter().find(|f| f.id == *t)).map(|f| f.title.clone()).collect();
    let (of, note) = (titles.join(" and "), note.trim());
    let one_line = short(&note.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(", "), 160);
    let question = match kind {
        CorrectionKind::Merge => format!("{of} are the same work."),
        CorrectionKind::Split => format!("{of} is more than one piece of work."),
        CorrectionKind::Who => format!("{of} was done by {one_line}."),
        CorrectionKind::Attach => format!("{one_line} belongs to {of}."),
        CorrectionKind::Drop => format!("{of} is left out."),
    };
    let mut evidence = vec!["You said so.".to_owned()];
    if !one_line.is_empty() && !matches!(kind, CorrectionKind::Who | CorrectionKind::Attach) {
        evidence.push(one_line.clone());
    }
    let correction = Correction {
        id: own_id(kind, tasks, note),
        kind,
        tasks: tasks.to_vec(),
        question,
        evidence,
        required: false,
        answer: Some(true),
        unsure: false,
    };
    let at = |found: &[FoundTask], id: &str| found.iter().position(|f| f.id == id);
    match kind {
        CorrectionKind::Merge => correct(e, found, &correction, true),
        CorrectionKind::Drop => found.iter_mut().filter(|f| tasks.contains(&f.id)).for_each(|f| f.accepted = false),
        CorrectionKind::Who => {
            found.iter_mut().filter(|f| tasks.contains(&f.id)).for_each(|f| f.who = one_line.clone());
        }
        CorrectionKind::Attach => {
            let (commits, tickets) = named(e, note);
            for f in found.iter_mut() {
                f.commits.retain(|c| !commits.iter().any(|n| n.id == *c));
                f.sources.retain(|s| !tickets.iter().any(|t| t.provider == s.provider && t.label == s.label));
                f.evidence.retain(|r| {
                    !commits.iter().any(|n| r.id == board::commit_id(n))
                        && !tickets.iter().any(|t| r.id == board::ticket_row_id(t))
                });
            }
            let i = at(found, &tasks[0])?;
            let card = &mut found[i];
            card.commits.extend(commits.iter().map(|c| c.id.clone()));
            card.evidence.extend(commits.iter().map(|c| board::commit_row(c, None)));
            card.evidence.extend(tickets.iter().map(|t| board::ticket_row(t)));
            card.sources.extend(tickets.into_iter().map(reference));
            found.iter_mut().for_each(|f| board::settle(e, f));
        }
        CorrectionKind::Split => {
            let i = at(found, &tasks[0])?;
            for (n, title) in note.lines().map(str::trim).filter(|l| !l.is_empty()).enumerate() {
                // What proves the whole doesn't say which piece it proves.
                let state = found[i].state.min(FoundState::Delivered);
                let mut piece = FoundTask {
                    id: format!("{}:{n}", correction.id),
                    title: short(title, 70),
                    state,
                    origin: format!("split from {} by you", found[i].title),
                    commits: Vec::new(),
                    checks: Vec::new(),
                    drafted: Vec::new(),
                    evidence: Vec::new(),
                    partial: true,
                    ..found[i].clone()
                };
                board::settle(e, &mut piece);
                found.push(piece);
            }
        }
    }
    Some(correction)
}

fn session_line(s: &SessionFact) -> String {
    format!("{} session “{}”", s.provider, short(&s.title, 60))
}

pub(super) fn short_id(id: &str) -> &str {
    id.get(..7).unwrap_or(id)
}

pub(super) fn count(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// A card's name from a subject, a ticket or a request: no type, no ticket number, one sentence.
fn title_of(text: &str) -> String {
    let mut text = text.lines().next().unwrap_or_default().trim();
    if let Some((head, rest)) = text.split_once(": ")
        && head.len() < 40
        && !head.contains(' ')
        && head.chars().next().is_some_and(|c| c.is_ascii_lowercase())
    {
        text = rest;
    }
    if let Some(at) = text.rfind(" (#") {
        text = &text[..at];
    }
    let text = short(text.trim_end_matches('.'), 70);
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => "Untitled work".into(),
    }
}

fn branch_title(branch: &str) -> String {
    let name = branch.rsplit('/').next().unwrap_or(branch);
    let name = name.trim_start_matches(|c: char| c.is_ascii_digit() || c == '-' || c == '_');
    let name = if name.is_empty() { branch } else { name };
    name.replace(['-', '_'], " ")
}

/// The scope of a conventional commit: `feat(menu): …`.
fn scope(subject: &str) -> Option<String> {
    let head = subject.split_once(':')?.0;
    let inner = head.split_once('(')?.1.strip_suffix(')')?;
    (!inner.is_empty() && !inner.contains(' ')).then(|| inner.to_owned())
}

/// Work on the tools rather than the product.
fn is_upkeep(subject: &str) -> bool {
    let kind = subject.split([':', '(', '!']).next().unwrap_or_default().to_ascii_lowercase();
    ["chore", "ci", "build", "style"].contains(&kind.as_str()) && subject.contains(':')
        || subject.starts_with("Bump ")
        || subject.starts_with("Merge ")
}

fn folder(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

/// The part of the project a file belongs to: `src/menu`, `docs`.
pub(super) fn area(path: &str) -> String {
    let dirs: Vec<&str> = folder(path).split('/').filter(|d| !d.is_empty()).collect();
    match dirs.as_slice() {
        [] => "the project folder".into(),
        [one] => (*one).into(),
        [first, second, third, ..] if ["packages", "apps", "crates", "libs", "services"].contains(first) => {
            format!("{first}/{second}/{third}")
        }
        [first, second, ..] => format!("{first}/{second}"),
    }
}

fn main_area(files: &[String]) -> String {
    let mut by: BTreeMap<String, usize> = BTreeMap::new();
    for f in files {
        *by.entry(area(f)).or_default() += 1;
    }
    by.into_iter().max_by_key(|(_, n)| *n).map(|(a, _)| a).unwrap_or_default()
}

fn words(text: &str) -> BTreeSet<String> {
    const EMPTY: &[&str] = &[
        "the", "and", "for", "with", "add", "added", "fix", "make", "from", "into", "that", "this", "new", "use",
        "update", "feat", "page", "can", "not", "when", "are",
    ];
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() > 2 && !EMPTY.contains(w))
        // "photos" and "photo" are the same word here.
        .map(|w| w.strip_suffix('s').filter(|s| s.len() > 2).unwrap_or(w).to_owned())
        .collect()
}

/// Shared part of two sets of words, 0–1; one word alone never counts as alike.
fn alike(a: &BTreeSet<String>, b: &BTreeSet<String>) -> f64 {
    let shared = a.intersection(b).count();
    if shared < 2 {
        return 0.0;
    }
    shared as f64 / a.union(b).count() as f64
}
