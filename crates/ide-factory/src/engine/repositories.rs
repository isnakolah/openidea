//! Work in a repository beside home: adding one, choosing it for a task, and the person's agreement
//! that the team works there.
//!
//! The first task that would start there makes the factory ask ([`settle`]): one question for the
//! repository, however many tasks wait. Once agreed, the host makes the folder ready
//! ([`EffectKind::PrepareRepository`]) and the tasks go on by themselves.

use super::view::{digits, listed};
use super::{Undo, commits, decide, outside, talk, work};
use crate::change::Change;
use crate::model::*;
use crate::repositories::{elsewhere, id_for, remote_key, without_credentials};
use crate::state::{EffectKind, State, TaskRecord};
use ide_core::{IdeError, IdeResult, IpcPath};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

const APPROVE: &str = "approve";
const REFUSE: &str = "refuse";

/// What the host found in a repository, before the team works there.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Looked {
    pub remote: Option<String>,
    /// The person's own folder of it.
    pub root: Option<IpcPath>,
    /// Its default branch.
    pub branch: Option<String>,
    pub build: Option<String>,
    pub tests: Option<String>,
    pub reviewers: Vec<String>,
    /// Empty when nothing was tried.
    pub tried: Vec<TriedCommand>,
    /// `Unknown` leaves what was found before.
    pub landing: RepositoryLanding,
}

/// Counts of one repository that were above the machine's number until the person lowered them.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Lowered {
    pub builders: BTreeSet<u32>,
    pub testers: BTreeSet<u32>,
}

fn unknown(id: &str) -> IdeError {
    IdeError::not_found(format!("The factory knows no repository {id}"))
}

/// The repository an action names; `None` is home.
fn named(state: &State, id: &str) -> IdeResult<Option<RepositoryId>> {
    match elsewhere(Some(id)) {
        None => Ok(None),
        Some(id) if state.knows(Some(id)) => Ok(Some(id.to_owned())),
        Some(id) => Err(unknown(id)),
    }
}

/// One beside home: in home the team works already.
fn beside(state: &State, id: &str) -> IdeResult<RepositoryRecord> {
    if elsewhere(Some(id)).is_none() {
        return Err(IdeError::invalid(
            "The team works in the project itself by the delegation and the limits. Change those.",
        ));
    }
    state.repository(Some(id)).cloned().ok_or_else(|| unknown(id))
}

fn record_mut<'a>(state: &'a mut State, id: &str) -> IdeResult<&'a mut RepositoryRecord> {
    state.repositories.iter_mut().find(|r| r.id == id).ok_or_else(|| unknown(id))
}

fn is_current(r: &RepositoryRecord, revision: u32) -> IdeResult<()> {
    if r.revision == revision {
        return Ok(());
    }
    Err(work::stale(format!(
        "{} has changed since you read it (revision {}, you have {revision}). Read it again.",
        r.name, r.revision
    )))
}

/// The team's planned tasks there, in their order.
fn planned(state: &State, id: &str) -> Vec<u32> {
    let mut all = work::planned(state);
    all.retain(|t| state.tasks[t].repository() == Some(id));
    all
}

/// Those of them that wait for no other task.
fn waiting(state: &State, id: &str) -> Vec<u32> {
    let done = |t: &u32| state.tasks.get(t).is_none_or(|t| t.card.state == TaskState::Done);
    let mut all = planned(state, id);
    all.retain(|t| state.tasks[t].card.after.iter().all(done));
    all
}

/// Whether one of these tasks makes the factory ask. Those that waited when the person stopped the work
/// there do not.
fn asks(state: &State, id: &str, waiting: &[u32]) -> bool {
    let stopped = state.book.stopped_in.get(id);
    waiting.iter().any(|t| stopped.is_none_or(|s| !s.contains(t)))
}

// ---------------------------------------------------------------------------------------------
// Adding one

/// The last part of a folder or an address.
fn last_part(place: &str) -> &str {
    let place = place.trim_end_matches(['/', '\\']);
    let place = place.strip_suffix(".git").unwrap_or(place);
    place.rsplit(['/', '\\', ':']).next().unwrap_or(place)
}

/// Adds a repository to read. Nobody works there before the person agrees. One that is known already is
/// not added again.
pub(super) fn add(c: &mut Change<'_>, source: RepositorySource, name: Option<String>) -> IdeResult<()> {
    let (remote, root, place) = match source {
        RepositorySource::Folder { path } => {
            if !path.0.has_root() {
                return Err(IdeError::invalid("Name the whole path of the folder."));
            }
            let place = path.0.to_string_lossy().into_owned();
            (None, Some(path), place)
        }
        RepositorySource::Address { url } => {
            let url = without_credentials(&url);
            // Git would take these for an option or for a program to run.
            if url.starts_with('-') || url.contains("::") || remote_key(&url).is_none() {
                return Err(IdeError::invalid(format!("“{url}” is not the address of a repository.")));
            }
            (Some(url.clone()), None, url)
        }
    };
    let key = remote.as_deref().and_then(remote_key);
    let same = |r: &&RepositoryRecord| {
        root.is_some() && r.root == root || key.is_some() && r.remote.as_deref().and_then(remote_key) == key
    };
    if let Some(known) = c.state.repositories.iter().find(same) {
        c.made = Some(known.id.clone());
        c.next = Some(format!("{} is known already.", known.name));
        return Ok(());
    }
    let name = name.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
    let name = name.unwrap_or_else(|| last_part(&place).to_owned());
    let state = &*c.state;
    let used = state.tasks.values().filter_map(|t| t.card.repository.as_deref());
    let landed = state.versions.iter().filter_map(|v| v.repository.as_deref());
    let id = id_for(&name, state.repositories.iter().map(|r| r.id.as_str()).chain(used).chain(landed));
    let terms = state.first_terms("");
    c.state.repositories.push(RepositoryRecord {
        id: id.clone(),
        name: if name.is_empty() { id.clone() } else { name },
        remote,
        root,
        cloned: false,
        work: RepositoryWork::ReadOnly,
        terms,
        reviewers: Vec::new(),
        tried: Vec::new(),
        trouble: None,
        added_ms: c.now_ms,
        approved_ms: None,
        revision: 1,
    });
    c.next = Some(format!("Choose {id} for a task. You are asked before the team works there."));
    c.made = Some(id);
    Ok(())
}

/// Takes in what the host found in a repository that was added, and answers which one it is: a folder
/// may turn out to be one the factory knows by its address.
pub fn looked(c: &mut Change<'_>, id: &str, found: Looked) -> IdeResult<RepositoryId> {
    let before = beside(c.state, id)?;
    let remote = found.remote.as_deref().map(without_credentials);
    let key = remote.as_deref().and_then(remote_key);
    let same =
        |r: &&RepositoryRecord| r.id != before.id && key.is_some() && r.remote.as_deref().and_then(remote_key) == key;
    if let Some(known) = c.state.repositories.iter().find(same).map(|r| r.id.clone()) {
        let root = found.root.or(before.root.clone());
        is_the_same(c, &before, &known, root)?;
        note_landing(c, &known, found.landing)?;
        return Ok(known);
    }
    let mut now = before.clone();
    now.reviewers = found.reviewers;
    if !matches!(before.work, RepositoryWork::Works | RepositoryWork::Preparing) {
        // What the person agreed to is theirs; only what is missing is filled in.
        let agreed = before.approved_ms.is_some();
        let fill = |slot: &mut Option<String>, new: Option<String>| {
            if new.is_some() && (slot.is_none() || !agreed) {
                *slot = new;
            }
        };
        fill(&mut now.terms.build, found.build);
        fill(&mut now.terms.tests, found.tests);
        if let Some(branch) = found.branch.filter(|_| now.terms.branch.is_empty() || !agreed) {
            now.terms.landing = LandingMode::PullRequest { target: Some(branch.clone()) };
            now.terms.branch = branch;
        }
        now.remote = remote.or(now.remote);
        now.root = found.root.or(now.root);
    }
    take_tried(&mut now, found.tried);
    if now != before {
        now.revision += 1;
        *record_mut(c.state, id)? = now;
        read_again(c, id);
    }
    note_landing(c, id, found.landing)?;
    Ok(id.to_owned())
}

/// A look at a repository the factory knows found whether finished work can land there. Nothing else of
/// it changes but its remote.
pub fn lands(
    c: &mut Change<'_>,
    id: &str,
    remote: Option<String>,
    landing: RepositoryLanding,
) -> IdeResult<RepositoryId> {
    let reviewers = beside(c.state, id)?.reviewers;
    looked(c, id, Looked { remote, reviewers, landing, ..Looked::default() })
}

/// The newest look counts. A way that was found takes the trouble along that there was none.
fn note_landing(c: &mut Change<'_>, id: &str, landing: RepositoryLanding) -> IdeResult<()> {
    if landing == RepositoryLanding::Unknown {
        return Ok(());
    }
    let before = c.state.book.landing.insert(id.to_owned(), landing.clone());
    let r = record_mut(c.state, id)?;
    // There the end of the preparation says it, or work goes on.
    if before.as_ref() == Some(&landing) || matches!(r.work, RepositoryWork::Works | RepositoryWork::Preparing) {
        return Ok(());
    }
    let trouble = match landing {
        RepositoryLanding::Nowhere { why } => Some(why),
        _ if matches!(before, Some(RepositoryLanding::Nowhere { .. })) => None,
        _ => return Ok(()),
    };
    if r.trouble != trouble {
        r.trouble = trouble;
        r.revision += 1;
        read_again(c, id);
    }
    Ok(())
}

/// Two entries turned out to be one repository: `gone` goes, and its tasks move to `kept`.
fn is_the_same(c: &mut Change<'_>, gone: &RepositoryRecord, kept: &str, root: Option<IpcPath>) -> IdeResult<()> {
    let begun = c.state.versions.iter().any(|v| v.repository.as_deref() == Some(&gone.id))
        || c.state.tasks.values().any(|t| t.repository() == Some(&gone.id) && has_begun(t));
    if begun || matches!(gone.work, RepositoryWork::Works | RepositoryWork::Preparing) {
        return Err(IdeError::invalid(format!(
            "{} is the same repository as {}, and the team works in it already.",
            gone.name,
            c.state.repository_name(Some(kept))
        )));
    }
    withdraw(c, &gone.id);
    let moves = |at: &mut Option<RepositoryId>| {
        if at.as_deref() == Some(&gone.id) {
            *at = Some(kept.to_owned());
            return true;
        }
        false
    };
    for t in c.state.tasks.values_mut() {
        if moves(&mut t.card.repository) {
            c.tasks.insert(t.card.id);
        }
    }
    for handed in c.state.book.handed.values_mut() {
        moves(&mut handed.before.card.repository);
    }
    for undo in c.state.book.undo.values_mut() {
        if let Undo::Placed { before, after, .. } = undo {
            moves(before);
            moves(after);
        }
    }
    c.state.repositories.retain(|r| r.id != gone.id);
    c.state.book.stopped_in.remove(&gone.id);
    c.state.book.landing.remove(&gone.id);
    c.state.book.lowered.remove(&gone.id);
    let known = record_mut(c.state, kept)?;
    // The person may have chosen another folder of it.
    let agreed = matches!(known.work, RepositoryWork::Works | RepositoryWork::Preparing);
    if root.is_some() && known.root != root && !agreed {
        known.root = root;
        known.revision += 1;
        read_again(c, kept);
    }
    Ok(())
}

/// Keeps the newest result of each command the terms still have.
fn take_tried(r: &mut RepositoryRecord, new: Vec<TriedCommand>) {
    r.tried.retain(|old| !new.iter().any(|t| t.command == old.command));
    r.tried.extend(new);
    let terms = &r.terms;
    r.tried.retain(|t| t.command.is_some() && (t.command == terms.build || t.command == terms.tests));
}

// ---------------------------------------------------------------------------------------------
// Which repository a task is in

/// Something was made for it, or somebody has it.
fn has_begun(t: &TaskRecord) -> bool {
    t.started_ms.is_some()
        || t.lease.is_some()
        || !t.candidates.is_empty()
        || t.workspace.path.is_some()
        || t.workspace.branch.is_some()
        || t.card.pull_request.is_some()
}

/// Whether another repository can still be chosen for the task.
fn may_move(state: &State, t: &TaskRecord, to: Option<&str>) -> IdeResult<()> {
    let (called, at) = (outside::called(t), state.repository_name(t.repository()));
    let no = |why: String| Err(IdeError::invalid(why));
    if t.is_review() {
        return no(format!("{called} is a review of somebody else's pull request."));
    }
    if t.card.state == TaskState::Done {
        return no(format!("{called} is done."));
    }
    let open = t.is_mirror() || matches!(t.card.state, TaskState::Planned | TaskState::NeedsYou);
    if !open || has_begun(t) {
        return no(format!("The work on {called} has begun, so it stays in {at}."));
    }
    let goes_on = t.start_commit.is_some()
        || t.left_patch.is_some()
        || t.card.own.as_ref().is_some_and(|o| o.commits > 0)
        || commits::change_comes(state, t);
    if goes_on {
        return no(format!("{called} goes on from work that is in {at}, so it stays there."));
    }
    if t.trial && to.is_some() {
        return no(format!("{called} tries the whole product, which is in {at}."));
    }
    Ok(())
}

fn move_to(c: &mut Change<'_>, task: u32, to: Option<RepositoryId>) -> IdeResult<()> {
    work::get_mut(c.state, task)?.card.repository = to;
    c.state.book.unplaced.remove(&task);
    c.state.book.open_checks.remove(&task);
    // Chosen anew, it asks also where the work was stopped before.
    for waited in c.state.book.stopped_in.values_mut() {
        waited.remove(&task);
    }
    c.touch(task);
    Ok(())
}

/// Puts the task in a repository. Answers where it was, and whether that had been ruled out; `None` when
/// it is there already.
pub(super) fn choose(
    c: &mut Change<'_>,
    task: u32,
    repository: &str,
) -> IdeResult<Option<(Option<RepositoryId>, bool)>> {
    let to = named(c.state, repository)?;
    let t = work::get(c.state, task)?;
    let from = named_or_home(t);
    let ruled_out = c.state.book.unplaced.contains(&task);
    if from == to && !ruled_out {
        return Ok(None);
    }
    // In no repository, what it goes on from is in home.
    if from != to {
        may_move(c.state, t, to.as_deref())?;
    }
    let open = ruled_out && !t.checks_locked;
    move_to(c, task, to)?;
    if open {
        c.state.book.open_checks.insert(task);
    }
    Ok(Some((from, ruled_out)))
}

fn named_or_home(t: &TaskRecord) -> Option<RepositoryId> {
    t.repository().map(str::to_owned)
}

/// [`FactoryAction::SetTaskRepository`].
pub(super) fn place(c: &mut Change<'_>, task: u32, repository: &str) -> IdeResult<()> {
    c.task = Some(task);
    let Some((before, ruled_out)) = choose(c, task, repository)? else { return Ok(()) };
    let t = work::get(c.state, task)?;
    let (called, after) = (outside::called(t), named_or_home(t));
    let name = c.state.repository_name(after.as_deref());
    if c.is_lead() {
        let was = c.state.repository_name(before.as_deref());
        let undo = Undo::Placed { task, before, after, ruled_out };
        let change = decide::did(c, Some(task), &format!("Placed {called} in {name}"), "", None, Some(undo));
        decide::shows(c, &change, (!ruled_out).then_some(was), Some(name));
    } else {
        talk::say(c, Some(task), MessageKind::Change, "You", &format!("Placed in {name}."));
    }
    Ok(())
}

/// Takes back what the Lead chose, as long as it still is so and nobody has begun.
pub(super) fn undo_place(
    c: &mut Change<'_>,
    task: u32,
    before: Option<RepositoryId>,
    after: Option<&str>,
    ruled_out: bool,
) -> IdeResult<()> {
    let t = work::get(c.state, task)?;
    if t.repository() != after || c.state.book.unplaced.contains(&task) {
        return Err(work::stale(format!("Another repository was chosen for {} since.", outside::called(t))));
    }
    may_move(c.state, t, before.as_deref())?;
    move_to(c, task, before)?;
    if ruled_out {
        c.state.book.unplaced.insert(task);
    }
    Ok(())
}

/// [`FactoryAction::UnplaceTask`]: the way back from [`place`] for a task that was in no repository. Not
/// once somebody was started for it, and choosing a repository is the way back from this.
pub(super) fn unplace(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    c.task = Some(task);
    if c.state.book.unplaced.contains(&task) {
        return Ok(());
    }
    let t = work::get(c.state, task)?;
    let (called, from) = (outside::called(t), named_or_home(t));
    if t.is_mirror() && !t.is_review() {
        return Err(IdeError::invalid(format!(
            "{called} is not the team's. Choose its repository when you hand it over."
        )));
    }
    if t.trial {
        let at = c.state.repository_name(from.as_deref());
        return Err(IdeError::invalid(format!("{called} tries the whole product, which is in {at}.")));
    }
    if work::only_given(c, task) {
        work::not_given(c, task, "Its repository is open again")?;
    }
    may_move(c.state, work::get(c.state, task)?, None)?;
    move_to(c, task, None)?;
    c.state.book.unplaced.insert(task);
    c.message = Some(talk::say(c, Some(task), MessageKind::Change, "You", "Its repository is open again."));
    if let Some(id) = from {
        call_off(c, &id, task)?;
    }
    Ok(())
}

/// Nobody needs a repository any more that is being prepared only for `task`. What the host has begun
/// comes to its end; the team does not work there by it.
fn call_off(c: &mut Change<'_>, id: &str, task: u32) -> IdeResult<()> {
    let only_for_it = c.state.book.prepared_for.get(id).is_some_and(|all| all.contains(&task));
    let needed = open_there(c.state, id).any(|t| !t.is_aside());
    let record = record_mut(c.state, id)?;
    if record.work != RepositoryWork::Preparing || !only_for_it || needed {
        return Ok(());
    }
    record.work = RepositoryWork::ReadOnly;
    record.revision += 1;
    not_trying(record, None);
    let text = format!("{} is not prepared any more: no task waits for it.", record.name);
    c.state.book.prepared_for.remove(id);
    c.state.book.preparing.remove(id);
    c.drop_pending(None, |k| is_preparing(k, id));
    talk::say(c, None, MessageKind::Notice, "Factory", &text);
    Ok(())
}

/// The team's tasks there that are not done.
fn open_there<'a>(state: &'a State, id: &'a str) -> impl Iterator<Item = &'a TaskRecord> {
    let open = move |t: &&TaskRecord| t.repository() == Some(id) && t.card.state != TaskState::Done && !t.is_mirror();
    state.tasks.values().filter(open)
}

/// What a task says for which the person ruled a repository out and nobody chose another.
pub(super) fn unplaced(state: &State, task: &TaskRecord) -> Option<(HoldReason, String)> {
    state
        .book
        .unplaced
        .contains(&task.card.id)
        .then(|| (HoldReason::Repository, format!("Choose the repository of {}.", outside::called(task))))
}

// ---------------------------------------------------------------------------------------------
// The question

fn question_id(repository: &str) -> String {
    format!("first-work-{repository}")
}

/// One question for each repository in which a task would start and nobody may work. It names every task
/// that waits, and has no point once none does.
pub(super) fn settle(c: &mut Change<'_>) {
    let tasks = &c.state.tasks;
    let still = |id: &u32| tasks.get(id).is_some_and(|t| t.card.state != TaskState::Done && !t.is_mirror());
    c.state.book.unplaced.retain(still);
    c.state.book.open_checks.retain(still);
    let ids: Vec<RepositoryId> = c.state.repositories.iter().map(|r| r.id.clone()).collect();
    for id in ids {
        let Some(r) = c.state.repository(Some(&id)) else { continue };
        let before = r.work;
        if matches!(before, RepositoryWork::Works | RepositoryWork::Preparing) {
            withdraw(c, &id);
            continue;
        }
        let waiting = waiting(c.state, &id);
        let asked = asks(c.state, &id, &waiting);
        let now = match asked {
            true => RepositoryWork::Asked,
            false if c.state.book.stopped_in.contains_key(&id) => RepositoryWork::Stopped,
            // Stopped before that was noted.
            false if before == RepositoryWork::Stopped => RepositoryWork::Stopped,
            false => RepositoryWork::ReadOnly,
        };
        if before != now
            && let Ok(r) = record_mut(c.state, &id)
        {
            r.work = now;
        }
        if asked { ask(c, &id, waiting) } else { withdraw(c, &id) }
    }
}

fn ask(c: &mut Change<'_>, id: &str, blocks: Vec<u32>) {
    let (Some(r), Some(first)) = (c.state.repository(Some(id)), blocks.first().copied()) else { return };
    let (name, trouble) = (r.name.clone(), r.trouble.clone());
    let known = question_id(id);
    let why = match trouble {
        Some(why) => format!("{name} is not ready: {}.", why.trim().trim_end_matches('.')),
        None => "Asked once. After this, work there starts by itself.".into(),
    };
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == known && d.state == DecisionState::Waiting) {
        d.why = Some(why);
        // The question stays the same one when a task comes or goes.
        if !d.task.is_some_and(|t| blocks.contains(&t)) {
            d.task = Some(first);
        }
        d.blocks = blocks;
        return;
    }
    let mut d =
        decide::blank(DecisionKind::FirstWork, Some(first), format!("First work in {name}. Let the team work there?"));
    d.id = known;
    d.why = Some(why);
    d.options = vec![
        decide::option(APPROVE, "Approve", "The team works there from now on.", true),
        decide::option(REFUSE, &format!("Not in {name}"), "You choose another repository for it.", false),
    ];
    d.blocks = blocks;
    d.repository = Some(id.to_owned());
    // The receipt names what was asked for, not this.
    let made = c.made.take();
    decide::ask_anew(c, d);
    c.made = made;
}

/// The question has no point any more.
fn withdraw(c: &mut Change<'_>, id: &str) {
    let (known, now) = (question_id(id), c.now_ms);
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == known && d.state == DecisionState::Waiting) {
        d.state = DecisionState::Withdrawn;
        d.answered_ms = Some(now);
        d.revision += 1;
    }
}

/// What the question is about has changed: an answer given before does not count.
fn read_again(c: &mut Change<'_>, id: &str) {
    let known = question_id(id);
    if let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == known && d.state == DecisionState::Waiting) {
        d.revision += 1;
    }
}

/// Records the answer, however it was given. Whether the question was open.
fn answered(c: &mut Change<'_>, id: &str, chosen: &str, note: Option<&str>) -> bool {
    let (known, now) = (question_id(id), c.now_ms);
    let Some(d) = c.state.decisions.iter_mut().find(|d| d.id == known && d.state == DecisionState::Waiting) else {
        return false;
    };
    d.state = DecisionState::Answered;
    d.answer = Some(chosen.into());
    d.answered_ms = Some(now);
    d.revision += 1;
    let label = d.options.iter().find(|o| o.id == chosen).map_or_else(String::new, |o| o.label.clone());
    let task = d.task;
    let text = match note {
        Some(note) => format!("{label}: {note}"),
        None => format!("{label}."),
    };
    let message = talk::say(c, task, MessageKind::Decision, "You", &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.decision = Some(known);
    }
    c.message = Some(message);
    true
}

/// The person answered the question itself: with the terms as they are, or that none of the tasks is there.
pub(super) fn decided(c: &mut Change<'_>, d: &Decision, chosen: &str, note: Option<&str>) -> IdeResult<()> {
    let id = d.repository.clone().ok_or_else(|| IdeError::internal("the question names no repository"))?;
    let r = beside(c.state, &id)?;
    match chosen {
        APPROVE => {
            let terms = r.terms.clone();
            agree(c, r, terms, note)
        }
        REFUSE => refuse_all(c, &r, note),
        _ => Err(IdeError::invalid(format!("Approve it, or say that it is not in {}.", r.name))),
    }
}

// ---------------------------------------------------------------------------------------------
// The person's agreement

/// How terms are changed.
#[derive(Clone, Copy, Default)]
struct Edit {
    /// It takes an earlier change back.
    undo: bool,
    /// Others are changed with it, so a refusal says which one it is about.
    several: bool,
}

/// `text` as the name of a branch, when it can be one.
pub(super) fn branch_name(text: &str) -> IdeResult<String> {
    let name = text.trim();
    let odd = |c: char| c.is_whitespace() || c.is_control() || "~^:?*[\\".contains(c);
    if name.is_empty() || name.starts_with(['-', '/']) || name.contains("..") || name.contains(odd) {
        return Err(IdeError::invalid(format!("`{name}` is not the name of a branch.")));
    }
    Ok(name.to_owned())
}

/// Terms somebody can work by.
fn checked(state: &State, r: &RepositoryRecord, mut terms: Terms, how: Edit) -> IdeResult<Terms> {
    let name = &r.name;
    if terms.branch.trim().is_empty() {
        return Err(IdeError::invalid(format!("Say which branch the work in {name} starts from.")));
    }
    terms.branch = branch_name(&terms.branch)?;
    let lowered = state.book.lowered.get(&r.id).cloned().unwrap_or_default();
    for (asked, had, most, before, one, more) in [
        (terms.builders, r.terms.builders, state.limits.builders.max(1), lowered.builders, "Builder", "Builders"),
        (terms.testers, r.terms.testers, state.limits.testers.max(1), lowered.testers, "Tester", "Testers"),
    ] {
        if asked == 0 {
            return Err(IdeError::invalid(format!("At least one {one} works in {name}. Stop the work there instead.")));
        }
        // One from before the machine's number went down stays: the machine's holds anyway.
        if asked > most && asked > had && !(how.undo && before.contains(&asked)) {
            let most = digits(most as usize, one, more);
            if how.several {
                return Err(IdeError::invalid(format!(
                    "This machine has {most} at most, and {name} would get {asked}. Change that in the limits first."
                )));
            }
            return Err(IdeError::invalid(format!(
                "This machine has {most} at most. Change that in the limits first."
            )));
        }
    }
    // Landing elsewhere is always a pull request into that branch.
    terms.landing = LandingMode::PullRequest { target: Some(terms.branch.clone()) };
    for command in [&mut terms.build, &mut terms.tests] {
        *command = command.take().map(|t| t.trim().to_owned()).filter(|t| !t.is_empty());
    }
    Ok(terms)
}

/// [`FactoryAction::ApproveWork`]. Also where the work was stopped, or before any task is there.
pub(super) fn approve(c: &mut Change<'_>, repository: &str, terms: Terms, revision: u32) -> IdeResult<()> {
    let r = beside(c.state, repository)?;
    is_current(&r, revision)?;
    agree(c, r, terms, None)
}

fn agree(c: &mut Change<'_>, r: RepositoryRecord, terms: Terms, note: Option<&str>) -> IdeResult<()> {
    match r.work {
        RepositoryWork::Works => return Err(IdeError::invalid(format!("The team works in {} already.", r.name))),
        RepositoryWork::Preparing => return Err(IdeError::unavailable(format!("{} is being prepared.", r.name))),
        RepositoryWork::ReadOnly | RepositoryWork::Asked | RepositoryWork::Stopped => {}
    }
    if let Some(RepositoryLanding::Nowhere { why }) = c.state.book.landing.get(&r.id) {
        return Err(IdeError::unavailable(format!("The team can't work in {}: {why}", r.name)));
    }
    let terms = checked(c.state, &r, terms, Edit::default())?;
    let (id, now) = (r.id.as_str(), c.now_ms);
    let record = record_mut(c.state, id)?;
    record.work = RepositoryWork::Preparing;
    record.terms = terms;
    record.trouble = None;
    record.approved_ms = Some(now);
    record.revision += 1;
    take_tried(record, Vec::new());
    c.state.book.stopped_in.remove(id);
    let waited = planned(c.state, id);
    c.state.book.prepared_for.insert(r.id.clone(), waited.iter().copied().collect());
    for task in waited {
        c.touch(task);
    }
    if !answered(c, id, APPROVE, note) {
        let text = format!("The team may work in {}.", r.name);
        c.message = Some(talk::say(c, None, MessageKind::Notice, "You", &text));
    }
    prepare(c, id);
    c.next = Some(format!("{} is prepared. Its tasks go on by themselves.", r.name));
    Ok(())
}

/// Has the host make the folder ready, unless it is at it.
fn prepare(c: &mut Change<'_>, id: &str) {
    if !c.pending(None, |k| is_preparing(k, id)) {
        c.effect(None, EffectKind::PrepareRepository { repository: id.to_owned() });
    }
}

fn is_preparing(kind: &EffectKind, id: &str) -> bool {
    matches!(kind, EffectKind::PrepareRepository { repository } if repository == id)
}

/// [`FactoryAction::EditTerms`], for each repository it names: all of them, or none when one is refused.
pub(super) fn edit_terms(c: &mut Change<'_>, changes: Vec<TermsChange>, undo: bool) -> IdeResult<()> {
    let how = Edit { undo, several: changes.len() > 1 };
    let mut names = Vec::new();
    for change in changes {
        names.extend(edit_one(c, change, how)?);
    }
    if !names.is_empty() {
        let text = format!("Changed how the team works in {}.", listed(&names));
        c.message = Some(talk::say(c, None, MessageKind::Notice, "You", &text));
    }
    Ok(())
}

/// The name of the repository, when something about it is another way now.
fn edit_one(c: &mut Change<'_>, change: TermsChange, how: Edit) -> IdeResult<Option<String>> {
    let TermsChange { repository, terms, revision } = change;
    let r = beside(c.state, &repository)?;
    is_current(&r, revision)?;
    if r.work == RepositoryWork::Preparing {
        return Err(IdeError::unavailable(format!("{} is being prepared.", r.name)));
    }
    let terms = checked(c.state, &r, terms, how)?;
    if terms == r.terms {
        return Ok(None);
    }
    let under_way = |t: &&TaskRecord| {
        t.repository() == Some(&r.id) && t.card.state != TaskState::Done && !t.is_mirror() && has_begun(t)
    };
    if terms.branch != r.terms.branch
        && let Some(t) = c.state.tasks.values().find(under_way)
    {
        return Err(IdeError::invalid(format!(
            "{} is worked on from `{}`. Change the branch when nothing is under way in {}.",
            outside::called(t),
            r.terms.branch,
            r.name
        )));
    }
    note_lowered(c.state, &r, &terms);
    let record = record_mut(c.state, &r.id)?;
    record.terms = terms;
    record.revision += 1;
    take_tried(record, Vec::new());
    read_again(c, &r.id);
    Ok(Some(r.name))
}

/// Keeps a count that was above the machine's number and goes down, so that this can be taken back.
fn note_lowered(state: &mut State, r: &RepositoryRecord, terms: &Terms) {
    let (builders, testers) = (state.limits.builders.max(1), state.limits.testers.max(1));
    let goes = |had: u32, now: u32, most: u32| (had > most && now < had).then_some(had);
    let was = (goes(r.terms.builders, terms.builders, builders), goes(r.terms.testers, terms.testers, testers));
    if was != (None, None) {
        let kept = state.book.lowered.entry(r.id.clone()).or_default();
        kept.builders.extend(was.0);
        kept.testers.extend(was.1);
    }
}

/// [`FactoryAction::RefuseWork`]: `task` is not in this repository, or none of those that wait is.
pub(super) fn refuse(c: &mut Change<'_>, repository: &str, task: Option<u32>) -> IdeResult<()> {
    let r = beside(c.state, repository)?;
    let Some(task) = task else { return refuse_all(c, &r, None) };
    c.task = Some(task);
    not_agreed(&r)?;
    let t = work::get(c.state, task)?;
    if t.repository() != Some(&r.id) {
        return Err(IdeError::invalid(format!("{} is not in {}.", outside::called(t), r.name)));
    }
    may_move(c.state, t, None)?;
    rule_out(c, &r, &[task], None)
}

fn refuse_all(c: &mut Change<'_>, r: &RepositoryRecord, note: Option<&str>) -> IdeResult<()> {
    not_agreed(r)?;
    let all = planned(c.state, &r.id);
    let mut tasks = all.clone();
    tasks.retain(|t| may_move(c.state, &c.state.tasks[t], None).is_ok());
    // One that goes on from work there stays. When that is all of them, the answer is another one.
    if let Some(first) = all.first().filter(|_| tasks.is_empty()) {
        may_move(c.state, &c.state.tasks[first], None)?;
    }
    rule_out(c, r, &tasks, note)
}

fn not_agreed(r: &RepositoryRecord) -> IdeResult<()> {
    match r.work {
        RepositoryWork::Works => Err(IdeError::invalid(format!(
            "The team works in {} already. Choose another repository for the task.",
            r.name
        ))),
        RepositoryWork::Preparing => Err(IdeError::unavailable(format!("{} is being prepared.", r.name))),
        RepositoryWork::ReadOnly | RepositoryWork::Asked | RepositoryWork::Stopped => Ok(()),
    }
}

/// Takes the tasks out of the repository. None of them starts before somebody says where it belongs.
fn rule_out(c: &mut Change<'_>, r: &RepositoryRecord, tasks: &[u32], note: Option<&str>) -> IdeResult<()> {
    let left: Vec<u32> = waiting(c.state, &r.id).into_iter().filter(|t| !tasks.contains(t)).collect();
    // The question goes on for the others.
    let over = !asks(c.state, &r.id, &left) && answered(c, &r.id, REFUSE, note);
    let told = if over { c.message.clone() } else { None };
    let told = told.and_then(|m| c.state.message(&m)).and_then(|m| m.task);
    for task in tasks {
        move_to(c, *task, None)?;
        c.state.book.unplaced.insert(*task);
        if told != Some(*task) {
            talk::say(c, Some(*task), MessageKind::Change, "You", &format!("Not in {}.", r.name));
        }
    }
    Ok(())
}

/// [`FactoryAction::StopWork`]: what is being built there is finished, and nothing new starts. The
/// folder and everything in it stay.
pub(super) fn stop(c: &mut Change<'_>, repository: &str) -> IdeResult<()> {
    let r = beside(c.state, repository)?;
    match r.work {
        RepositoryWork::Works | RepositoryWork::Preparing => {}
        RepositoryWork::Stopped => return Ok(()),
        RepositoryWork::ReadOnly | RepositoryWork::Asked => {
            return Err(IdeError::invalid(format!("The team does not work in {}.", r.name)));
        }
    }
    c.drop_pending(None, |k| is_preparing(k, &r.id));
    for task in planned(c.state, &r.id) {
        c.touch(task);
    }
    // Also what is under way: should it wait again, it does not ask.
    let waited: BTreeSet<u32> = open_there(c.state, &r.id).map(|t| t.card.id).collect();
    c.state.book.prepared_for.remove(&r.id);
    c.state.book.preparing.remove(&r.id);
    c.state.book.stopped_in.insert(r.id.clone(), waited);
    let record = record_mut(c.state, &r.id)?;
    record.work = RepositoryWork::Stopped;
    record.revision += 1;
    not_trying(record, None);
    let text = format!("Work in {} is stopped. What is under way there is finished.", r.name);
    c.message = Some(talk::say(c, None, MessageKind::Notice, "You", &text));
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// What the host found out

/// The host tells what it begins to do while it prepares the repository. `false`: it is not being
/// prepared any more, so the host can stop there. The result of a command comes with [`looked`] or at
/// the end.
pub fn began(c: &mut Change<'_>, id: &str, step: PrepareStep) -> IdeResult<bool> {
    let record = record_mut(c.state, id)?;
    if record.work != RepositoryWork::Preparing {
        return Ok(false);
    }
    let command = match &step {
        PrepareStep::Trying { command } => Some(command.clone()),
        PrepareStep::Cloning | PrepareStep::Fetching => None,
    };
    not_trying(record, command.as_deref());
    if let Some(command) = command {
        let from = record.tried.iter().find(|t| t.command.as_ref() == Some(&command)).and_then(|t| t.from.clone());
        let trying = TriedCommand {
            command: Some(command),
            from,
            state: TryState::Trying,
            ms: None,
            passed: None,
            total: None,
            failing: Vec::new(),
            missing: None,
            note: None,
        };
        take_tried(record, vec![trying]);
    }
    c.state.book.preparing.insert(id.to_owned(), step);
    Ok(true)
}

/// Nobody is at a command any more, but for `now`: one without a result was not tried.
fn not_trying(r: &mut RepositoryRecord, now: Option<&str>) {
    for t in r.tried.iter_mut().filter(|t| t.state == TryState::Trying && t.command.as_deref() != now) {
        t.state = TryState::NotTried;
    }
}

/// The folder is there, trusted, and its commands were tried.
pub(super) fn ready(
    c: &mut Change<'_>,
    id: &str,
    root: IpcPath,
    cloned: bool,
    tried: Vec<TriedCommand>,
) -> IdeResult<()> {
    let record = record_mut(c.state, id)?;
    record.root = Some(root);
    record.cloned = cloned;
    record.revision += 1;
    take_tried(record, tried);
    not_trying(record, None);
    // The person may have stopped it meanwhile: then the folder is known and nobody starts.
    if record.work != RepositoryWork::Preparing {
        return Ok(());
    }
    record.work = RepositoryWork::Works;
    record.trouble = None;
    let text = format!("{} is ready.", record.name);
    c.state.book.prepared_for.remove(id);
    c.state.book.preparing.remove(id);
    for task in planned(c.state, id) {
        talk::say(c, Some(task), MessageKind::Notice, "Factory", &text);
        c.touch(task);
    }
    Ok(())
}

/// It could not be made ready: the person is asked again, with the reason.
pub(super) fn failed(c: &mut Change<'_>, id: &str, reason: &str) -> IdeResult<()> {
    let record = record_mut(c.state, id)?;
    if record.work != RepositoryWork::Preparing {
        return Ok(());
    }
    let reason = reason.trim();
    record.work = RepositoryWork::ReadOnly;
    record.trouble = Some(reason.to_owned());
    record.revision += 1;
    not_trying(record, None);
    let name = record.name.clone();
    c.state.book.prepared_for.remove(id);
    c.state.book.preparing.remove(id);
    // With a task that waits, [`settle`] asks again.
    if waiting(c.state, id).is_empty() {
        let why = reason.trim_end_matches('.');
        decide::tell_person(c, &format!("{name} is not ready"), &format!("{name} is not ready: {why}."));
    }
    Ok(())
}

/// After a restart nothing stays in preparation without somebody at it.
pub(super) fn resume(c: &mut Change<'_>) {
    // The host tells again what it does.
    c.state.book.preparing.clear();
    for r in &mut c.state.repositories {
        not_trying(r, None);
    }
    let left: Vec<RepositoryId> =
        c.state.repositories.iter().filter(|r| r.work == RepositoryWork::Preparing).map(|r| r.id.clone()).collect();
    for id in left {
        prepare(c, &id);
    }
}
