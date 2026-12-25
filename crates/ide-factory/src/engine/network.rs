//! What the factory knows about its repositories: what the person says about it, the readings, and what
//! they bring in.
//!
//! The person says which neighbours are read; home is read by rules alone, which costs nothing. The host
//! reads one repository for each [`EffectKind::ReadRepository`] and asks here what it has to know besides:
//! [`anew`], [`closer`] and [`is_wanted`].

use super::outside;
use crate::change::Change;
use crate::limits;
use crate::model::*;
use crate::network::files::Edit;
use crate::network::merge::{self, Dispute, Words, about_link, about_owner, clean};
use crate::network::*;
use crate::repositories::{elsewhere, id_for, remote_key, without_credentials};
use crate::state::{Actor, EffectKind, State};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Repositories that are read at the same time.
pub const AT_ONCE: usize = 3;
/// One is not read again by itself before this has passed.
pub const REST_MS: f64 = 15.0 * 60_000.0;
/// Readings the estimate is made from.
const MEASURED: usize = 20;
/// What reading one takes when none was measured yet.
const ABOUT: Took = Took { ms: 90_000.0, usd: 0.55 };
/// Lines a task may add to what is good to know, and how long one is.
pub const LEARNED_A_TASK: usize = 3;
const LEARNED_LONGEST: usize = 200;
/// The only notice there is ([`NetworkNow::notice`]).
pub const NOTICE: &str = "repositories";
pub const AT_LIMIT: &str = "Stopped at the limit you set.";

/// The engine's own notes about it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Kept {
    pub run: Option<Run>,
    /// What the last readings took.
    pub took: Vec<Took>,
    pub words: Words,
    /// How to take a change back, by its id.
    pub undo: BTreeMap<String, Back>,
    /// Connections to look at closer when a repository is read next, by the repository.
    pub closer: BTreeMap<RepositoryId, BTreeSet<String>>,
    /// When each was left out.
    pub left: BTreeMap<RepositoryId, f64>,
    pub answered: BTreeSet<String>,
    /// The factory was started when it knew of this already: it has nothing to be told once.
    pub from_start: bool,
}

/// Readings that belong together.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Run {
    pub ids: Vec<RepositoryId>,
    pub done: BTreeSet<RepositoryId>,
    /// Those to read also when nothing changed in them.
    pub anew: BTreeSet<RepositoryId>,
    pub stopped: bool,
    pub at_limit: bool,
    /// No neighbour was read before it: what it finds is no news.
    pub first: bool,
    pub cost_usd: f64,
    /// What the host does in each now.
    pub steps: BTreeMap<RepositoryId, String>,
    pub since: BTreeMap<RepositoryId, f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Took {
    pub ms: f64,
    pub usd: f64,
}

/// The inverse of one change.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Back {
    Joined {
        repository: RepositoryId,
    },
    LeftOut {
        repository: RepositoryId,
    },
    What {
        repository: RepositoryId,
        what: Option<String>,
        by: KnownBy,
    },
    Owner {
        repository: RepositoryId,
        owner: Option<Owner>,
        by: KnownBy,
    },
    /// The connection the person spoke about, as it was; `None`: there was none.
    Connection {
        key: String,
        before: Option<Box<RepositoryLink>>,
    },
    Added {
        repository: RepositoryId,
        line: String,
    },
    TakenOut {
        repository: RepositoryId,
        line: Box<GoodToKnow>,
    },
    Reworded {
        repository: RepositoryId,
        line: Box<GoodToKnow>,
    },
}

fn unknown(id: &str) -> IdeError {
    IdeError::not_found(format!("The factory knows no repository “{id}”."))
}

fn entry<'a>(state: &'a State, id: &str) -> IdeResult<&'a NetworkRepository> {
    state.network.iter().find(|r| r.id == id).ok_or_else(|| unknown(id))
}

fn entry_mut<'a>(state: &'a mut State, id: &str) -> IdeResult<&'a mut NetworkRepository> {
    state.network.iter_mut().find(|r| r.id == id).ok_or_else(|| unknown(id))
}

fn new_entry(id: &str, name: &str) -> NetworkRepository {
    NetworkRepository {
        id: id.into(),
        name: name.into(),
        remote: None,
        home: id == HOME,
        depth: Depth::Name,
        state: ReadState::NotRead,
        what: None,
        what_by: KnownBy::Rules,
        owner: None,
        owner_by: KnownBy::Rules,
        built_with: Vec::new(),
        provides: Vec::new(),
        places: Vec::new(),
        good: Vec::new(),
        commit: None,
        read_ms: None,
        trouble: None,
        why: None,
    }
}

/// Works on the parts of the record as the one network they are, with the notes about the person's word.
fn on_network<R>(state: &mut State, f: impl FnOnce(&mut Network, &mut Words) -> R) -> R {
    let mut network = Network {
        repositories: std::mem::take(&mut state.network),
        connections: std::mem::take(&mut state.connections),
        changes: std::mem::take(&mut state.notices),
        run: None,
        estimate: None,
        unreadable: Vec::new(),
    };
    let out = f(&mut network, &mut state.book.network.words);
    state.network = network.repositories;
    state.connections = network.connections;
    state.notices = network.changes;
    out
}

fn note(c: &mut Change<'_>, change: NetworkChange, back: Option<Back>) {
    if let Some(back) = back {
        c.state.book.network.undo.insert(change.id.clone(), back);
    }
    c.made = Some(change.id.clone());
    c.state.notices.push(change);
}

/// What the person did themselves.
fn yours(c: &mut Change<'_>, repository: &str, text: String, was: Option<String>, back: Back) {
    let change = merge::change(NetworkChangeKind::You, repository, text, c.now_ms);
    note(c, NetworkChange { was, ..change }, Some(back));
}

fn name(state: &State, id: &str) -> String {
    entry(state, id).map_or_else(|_| state.repository_name(Some(id)), |r| r.name.clone())
}

// ---------------------------------------------------------------------------------------------
// Which repositories there are

fn home(state: &mut State) -> &mut NetworkRepository {
    if !state.network.iter().any(|r| r.home) {
        state.network.insert(0, new_entry(HOME, &state.title));
    }
    let at = state.network.iter().position(|r| r.home).unwrap_or_default();
    &mut state.network[at]
}

fn key_of(remote: Option<&str>) -> Option<String> {
    remote.and_then(remote_key)
}

/// Gives every repository the person knows its place in the network. Home alone needs none.
fn keep_in_line(state: &mut State) {
    if !state.has_others() && state.network.is_empty() {
        return;
    }
    let title = state.title.clone();
    let of_home = home(state);
    (of_home.name, of_home.depth) = (title, Depth::Full);
    for r in state.repositories.clone() {
        let key = key_of(r.remote.as_deref());
        let other = |n: &NetworkRepository| {
            let known = key_of(n.remote.as_deref());
            known.is_some() && key.is_some() && known != key
        };
        // Another one was met under the name this one has now.
        if state.network.iter().any(|n| n.id == r.id && other(n)) {
            let free = free_id(state, &r.name);
            rename(state, &r.id, &free);
        }
        let same = |n: &&NetworkRepository| !n.home && key.is_some() && key_of(n.remote.as_deref()) == key;
        if let Some(met) = state.network.iter().find(same).map(|n| n.id.clone()).filter(|id| *id != r.id) {
            rename(state, &met, &r.id);
        }
        if !state.network.iter().any(|n| n.id == r.id) {
            state.network.push(new_entry(&r.id, &r.name));
        }
        let left = state.book.network.left.get(&r.id).copied();
        let Ok(n) = entry_mut(state, &r.id) else { continue };
        n.name.clone_from(&r.name);
        n.depth = Depth::Full;
        if r.remote.is_some() {
            n.remote.clone_from(&r.remote);
        }
        // The person added it again.
        if n.state == ReadState::LeftOut && left.is_none_or(|at| r.added_ms > at) {
            n.state = ReadState::NotRead;
            state.book.network.left.remove(&r.id);
        }
    }
    // One that was known by its folder only, and turned out to be another.
    let mentioned: BTreeSet<&str> =
        state.connections.iter().flat_map(|l| [Some(l.from.as_str()), l.to.as_deref()]).flatten().collect();
    let gone: Vec<RepositoryId> = state
        .network
        .iter()
        .filter(|n| !n.home && n.remote.is_none() && n.commit.is_none() && n.state == ReadState::NotRead)
        .filter(|n| n.good.is_empty() && n.what.is_none() && n.why.is_none())
        .filter(|n| state.repository(Some(&n.id)).is_none() && !mentioned.contains(n.id.as_str()))
        .map(|n| n.id.clone())
        .collect();
    state.network.retain(|n| !gone.contains(&n.id));
}

fn free_id(state: &State, name: &str) -> RepositoryId {
    let known = state.network.iter().map(|n| n.id.as_str()).chain(state.repositories.iter().map(|r| r.id.as_str()));
    let used = state.tasks.values().filter_map(|t| t.card.repository.as_deref());
    let landed = state.versions.iter().filter_map(|v| v.repository.as_deref());
    id_for(name, known.chain(used).chain(landed))
}

/// The repository is called `new` from now on, wherever it is named here.
fn rename(state: &mut State, old: &str, new: &str) {
    on_network(state, |n, _| merge::rename(n, old, new));
    // The newer of two readings stays.
    if state.readings.iter().any(|r| r.repository == new) {
        state.readings.retain(|r| r.repository != old);
    }
    for r in state.readings.iter_mut().filter(|r| r.repository == old) {
        r.repository = new.into();
    }
    let kept = &mut state.book.network;
    let id = |at: &mut RepositoryId| {
        if at.as_str() == old {
            *at = new.into();
        }
    };
    let renamed =
        |k: &str| k.strip_prefix(&format!("{old}:")).map_or_else(|| k.to_owned(), |rest| format!("{new}:{rest}"));
    let topic = |t: &str| match (t.strip_prefix("connection "), t == about_owner(old)) {
        (Some(k), _) => about_link(&renamed(k)),
        (None, true) => about_owner(new),
        (None, false) => t.to_owned(),
    };
    let link = |l: &mut RepositoryLink| {
        id(&mut l.from);
        l.to.as_mut().into_iter().for_each(&id);
        merge::finish(l);
    };
    let words = &mut kept.words;
    words.heard = std::mem::take(&mut words.heard)
        .into_iter()
        .map(|(t, said)| (topic(&t), if said == old { new.to_owned() } else { said }))
        .collect();
    words.apart = std::mem::take(&mut words.apart)
        .into_iter()
        .map(|(k, mut l)| {
            link(&mut l);
            (renamed(&k), l)
        })
        .collect();
    for d in words.disputes.values_mut() {
        match d {
            Dispute::Owner { repository, .. } => id(repository),
            Dispute::Connection { key: k, code } => {
                *k = renamed(k);
                code.iter_mut().for_each(|l| link(l));
            }
        }
    }
    for back in kept.undo.values_mut() {
        match back {
            Back::Joined { repository }
            | Back::LeftOut { repository }
            | Back::What { repository, .. }
            | Back::Owner { repository, .. }
            | Back::Added { repository, .. }
            | Back::TakenOut { repository, .. }
            | Back::Reworded { repository, .. } => id(repository),
            Back::Connection { key: k, before } => {
                *k = renamed(k);
                before.iter_mut().for_each(|l| link(l));
            }
        }
    }
    if let Some(at) = kept.left.remove(old) {
        kept.left.insert(new.into(), at);
    }
    if let Some(run) = &mut kept.run {
        let known = run.ids.iter().any(|i| i == new);
        run.ids.retain(|i| !known || i != old);
        run.ids.iter_mut().for_each(id);
        for named in [&mut run.done, &mut run.anew] {
            if named.remove(old) {
                named.insert(new.into());
            }
        }
    }
    if let Some(wanted) = kept.closer.remove(old) {
        kept.closer.entry(new.into()).or_default().extend(wanted.iter().map(|k| renamed(k)));
    }
}

/// Which of them home is connected with itself, and which are one step further.
fn measure(state: &mut State) {
    let mut near: BTreeSet<RepositoryId> = state.repositories.iter().map(|r| r.id.clone()).collect();
    near.insert(HOME.into());
    for l in state.connections.iter().filter(|l| !l.unused) {
        match &l.to {
            Some(to) if l.from == HOME => near.insert(to.clone()),
            Some(to) if to == HOME => near.insert(l.from.clone()),
            _ => false,
        };
    }
    for n in &mut state.network {
        n.depth = if n.commit.is_some() || near.contains(&n.id) { Depth::Full } else { Depth::Name };
    }
}

/// The person reads there from now on, and the team may be asked to work there. Nobody works there yet.
fn take_up(state: &mut State, id: &str, now: f64) {
    if elsewhere(Some(id)).is_none() || state.repository(Some(id)).is_some() {
        return;
    }
    let Ok(n) = entry(state, id) else { return };
    let record = RepositoryRecord {
        id: n.id.clone(),
        name: n.name.clone(),
        remote: n.remote.clone(),
        root: None,
        cloned: false,
        work: RepositoryWork::ReadOnly,
        terms: state.first_terms(""),
        reviewers: Vec::new(),
        tried: Vec::new(),
        trouble: None,
        added_ms: now,
        approved_ms: None,
        revision: 1,
    };
    state.repositories.push(record);
}

// ---------------------------------------------------------------------------------------------
// What is asked for

/// [`FactoryAction::ReadRepositories`].
pub(super) fn read(c: &mut Change<'_>, ids: Vec<RepositoryId>, anew: bool) -> IdeResult<()> {
    keep_in_line(c.state);
    home(c.state);
    let mut wanted: Vec<RepositoryId> = Vec::new();
    if ids.is_empty() {
        let known = |n: &&NetworkRepository| n.home || n.commit.is_some() && n.state != ReadState::LeftOut;
        wanted.extend(c.state.network.iter().filter(known).map(|n| n.id.clone()));
    }
    for id in ids {
        let n = entry(c.state, &id)?;
        if n.state == ReadState::LeftOut {
            return Err(IdeError::invalid(format!("{} is left out. Take it in first.", n.name)));
        }
        if !c.is_person() && !n.home && n.commit.is_none() {
            return Err(crate::policy::denied(format!(
                "{} was not read before. The person says which repositories are read; ask them.",
                n.name
            )));
        }
        if !wanted.contains(&id) {
            wanted.push(id);
        }
    }
    if entry(c.state, HOME)?.commit.is_none() && !wanted.iter().any(|id| id == HOME) {
        wanted.insert(0, HOME.into());
    }
    can_go_on(c.state, &wanted)?;
    for id in &wanted {
        take_up(c.state, id, c.now_ms);
    }
    begin(c, wanted, anew);
    Ok(())
}

/// Only home is free: rules alone read it.
fn can_go_on(state: &State, ids: &[RepositoryId]) -> IdeResult<()> {
    match limits::stop(state) {
        Some((_, why)) if ids.iter().any(|id| id != HOME) => {
            Err(IdeError::unavailable(format!("Nothing can be read now. {why}")))
        }
        _ => Ok(()),
    }
}

fn begin(c: &mut Change<'_>, ids: Vec<RepositoryId>, anew: bool) {
    let first = !c.state.network.iter().any(|n| !n.home && n.commit.is_some());
    let run = c.state.book.network.run.get_or_insert_with(|| Run { first, ..Run::default() });
    resumed(run);
    if anew {
        run.anew.extend(ids.iter().cloned());
    }
    for id in ids {
        run.done.remove(&id);
        if !run.ids.contains(&id) {
            run.ids.push(id);
        }
    }
}

/// [`FactoryAction::StopReading`]: what is known stays.
pub(super) fn stop(c: &mut Change<'_>) -> IdeResult<()> {
    if let Some(run) = &mut c.state.book.network.run {
        (run.stopped, run.at_limit) = (true, false);
        run.steps.clear();
        c.drop_pending(None, |k| matches!(k, EffectKind::ReadRepository { .. }));
    }
    Ok(())
}

pub(super) fn go_on(c: &mut Change<'_>) -> IdeResult<()> {
    let Some(run) = &c.state.book.network.run else {
        return Err(IdeError::invalid("Nothing is left to read."));
    };
    can_go_on(c.state, &run.ids)?;
    c.state.book.network.run.iter_mut().for_each(resumed);
    Ok(())
}

fn resumed(run: &mut Run) {
    (run.stopped, run.at_limit) = (false, false);
}

/// The host looks again by itself, after a branch moved or before a brief. Left alone is what was read a
/// moment ago, what the person never had read, and everything while they have stopped the reading. Home
/// may always be read.
pub fn refresh(c: &mut Change<'_>, ids: &[RepositoryId]) {
    if c.state.external == ExternalMode::Inspect || c.state.book.network.run.as_ref().is_some_and(|r| r.stopped) {
        return;
    }
    if ids.iter().any(|id| id == HOME) {
        home(c.state);
    }
    let now = c.now_ms;
    let rested = |n: &NetworkRepository| n.read_ms.is_none_or(|at| now - at >= REST_MS);
    let may = |n: &NetworkRepository| n.state != ReadState::LeftOut && (n.home || n.commit.is_some());
    let waits = |id: &str| c.state.book.network.run.as_ref().is_some_and(|r| r.ids.iter().any(|i| i == id));
    let due: Vec<RepositoryId> = c
        .state
        .network
        .iter()
        .filter(|n| ids.contains(&n.id) && may(n) && rested(n) && !waits(&n.id))
        .map(|n| n.id.clone())
        .collect();
    if !due.is_empty() && can_go_on(c.state, &due).is_ok() {
        begin(c, due, false);
    }
}

// ---------------------------------------------------------------------------------------------
// The run

fn is_reading(kind: &EffectKind, id: &str) -> bool {
    matches!(kind, EffectKind::ReadRepository { repository } if repository == id)
}

/// Hands out the next readings and shows where each repository is.
pub(super) fn settle(c: &mut Change<'_>) {
    keep_in_line(c.state);
    measure(c.state);
    run_on(c);
    merge::forget_old(&mut c.state.notices, c.now_ms);
    let State { notices, book, .. } = &mut *c.state;
    let there = |id: &String| notices.iter().any(|n| n.id == *id);
    book.network.undo.retain(|id, _| there(id));
    book.network.words.disputes.retain(|id, _| there(id));
}

fn run_on(c: &mut Change<'_>) {
    let Some(mut run) = c.state.book.network.run.take() else { return };
    let left: Vec<RepositoryId> = run
        .ids
        .iter()
        .filter(|id| !run.done.contains(*id))
        .filter(|id| entry(c.state, id).is_ok_and(|n| n.state != ReadState::LeftOut))
        .cloned()
        .collect();
    if left.is_empty() {
        return;
    }
    let (mut busy, waiting): (Vec<_>, Vec<_>) = left.into_iter().partition(|id| c.pending(None, |k| is_reading(k, id)));
    if !run.stopped && waiting.iter().any(|id| id != HOME) && limits::stop(c.state).is_some() {
        (run.stopped, run.at_limit) = (true, true);
    }
    // The names in the others mean something once home is known.
    let home_first = busy.iter().chain(&waiting).any(|id| id == HOME);
    let room = if home_first { 1 } else { AT_ONCE };
    let mut later = Vec::new();
    for id in waiting {
        let next = !run.stopped && !c.state.paused && busy.len() < room && (!home_first || id == HOME);
        if next {
            c.effect(None, EffectKind::ReadRepository { repository: id.clone() });
            run.since.insert(id.clone(), c.now_ms);
            busy.push(id);
        } else {
            later.push(id);
        }
    }
    for (ids, waits) in [(&busy, false), (&later, true)] {
        for id in ids {
            let Ok(n) = entry_mut(c.state, id) else { continue };
            n.state = match (waits, run.stopped) {
                (false, _) => ReadState::Reading,
                (true, false) => ReadState::Waiting,
                (true, true) => stands(n),
            };
        }
    }
    c.state.book.network.run = Some(run);
}

/// Where it is when nobody reads it.
fn stands(n: &NetworkRepository) -> ReadState {
    if n.commit.is_some() { ReadState::Read } else { ReadState::NotRead }
}

/// After a restart the effects are there still; how long they take can't be told any more.
pub(super) fn resume(c: &mut Change<'_>) {
    if let Some(run) = &mut c.state.book.network.run {
        run.since.clear();
        run.steps.clear();
    }
}

/// The host tells what it does there now, in a sentence for the person. `false`: nobody wants it any
/// more, so it can stop.
pub fn began(c: &mut Change<'_>, id: &str, step: &str) -> bool {
    let wanted = is_wanted(c.state, id);
    if let Some(run) = c.state.book.network.run.as_mut().filter(|_| wanted) {
        run.steps.insert(id.to_owned(), clean(step));
    }
    wanted
}

/// Whether the reading is still wanted. The person may have stopped it, or left the repository out.
pub fn is_wanted(state: &State, id: &str) -> bool {
    let run = state.book.network.run.as_ref();
    run.is_some_and(|r| !r.stopped && r.ids.iter().any(|i| i == id) && !r.done.contains(id))
        && entry(state, id).is_ok_and(|n| n.state != ReadState::LeftOut)
}

/// Whether it is read also when nothing changed since: the person asked for that.
pub fn anew(state: &State, id: &str) -> bool {
    state.book.network.run.as_ref().is_some_and(|r| r.anew.contains(id)) || state.book.network.closer.contains_key(id)
}

/// The connections of a repository the person wants looked at closer.
pub fn closer(state: &State, id: &str) -> Vec<RepositoryLink> {
    let Some(wanted) = state.book.network.closer.get(id) else { return Vec::new() };
    state.connections.iter().filter(|l| wanted.contains(&merge::key(l))).cloned().collect()
}

/// The host found out where home comes from. Others may call it by that name.
pub fn home_is(c: &mut Change<'_>, remote: Option<&str>) {
    if let Some(remote) = remote.map(without_credentials) {
        home(c.state).remote = Some(remote);
    }
}

// ---------------------------------------------------------------------------------------------
// What a reading brought

pub(super) struct Found {
    pub reading: Reading,
    pub links: Vec<RepositoryLink>,
    pub neighbours: Vec<Neighbour>,
    pub no_access: bool,
}

/// One reading ended. `id`: the repository it was asked for.
pub(super) fn found(c: &mut Change<'_>, id: &str, found: Found) -> IdeResult<()> {
    let Found { mut reading, links, neighbours, no_access } = found;
    let now = c.now_ms;
    reading.repository = id.into();
    let first = c.state.book.network.run.as_ref().is_some_and(|r| r.first);
    let cost = reading.cost_usd.max(0.0);
    let took = c.state.book.network.run.as_mut().and_then(|run| {
        run.cost_usd += cost;
        run.since.get(id).map(|since| Took { ms: now - since, usd: cost })
    });
    ended(c, id);
    // It may go by another id since: under that one it is read again.
    if !entry(c.state, id).is_ok_and(|n| n.state != ReadState::LeftOut) {
        return Ok(());
    }
    if no_access {
        let n = entry_mut(c.state, id)?;
        n.state = ReadState::NoAccess;
        n.trouble =
            Some(reading.trouble.as_deref().map(clean).unwrap_or_else(|| "Your account may not read it.".into()));
        return Ok(());
    }
    if reading.commit.is_empty() {
        let n = entry_mut(c.state, id)?;
        n.state = stands(n);
        merge::unread(n, reading.trouble.as_deref());
        return Ok(());
    }
    // Home is read by rules alone and says nothing about the others.
    if let Some(took) = took.filter(|_| id != HOME) {
        let all = &mut c.state.book.network.took;
        all.push(took);
        let old = all.len().saturating_sub(MEASURED);
        all.drain(..old);
    }
    c.state.book.network.closer.remove(id);

    let before = near(c.state);
    let home_was_known = entry(c.state, HOME).is_ok_and(|n| n.commit.is_some());
    let ids = meet(c.state, neighbours);
    let of = |id: &RepositoryId| ids.get(id).unwrap_or(id).clone();
    let links =
        links.into_iter().map(|l| RepositoryLink { from: of(&l.from), to: l.to.as_ref().map(of), ..l }).collect();
    match c.state.readings.iter_mut().find(|r| r.repository == id) {
        Some(old) => old.clone_from(&reading),
        None => c.state.readings.push(reading.clone()),
    }
    let news = on_network(c.state, |n, words| merge::merge(n, words, &reading, links, now));
    c.state.notices.extend(news.into_iter().map(|n| NetworkChange { seen: n.seen || first, ..n }));
    measure(c.state);

    // One home is connected with since joins by itself. Before the person has said yes to any, it is
    // proposed with the others.
    if c.state.has_others() && home_was_known && !first {
        for id in near(c.state).difference(&before) {
            let Ok(n) = entry(c.state, id) else { continue };
            if n.state == ReadState::LeftOut || c.state.repository(Some(id)).is_some() {
                continue;
            }
            let text = format!("`{}` joined, read only", n.name);
            take_up(c.state, id, now);
            let change = merge::change(NetworkChangeKind::New, id, text, now);
            note(c, change, Some(Back::Joined { repository: id.clone() }));
        }
    }
    Ok(())
}

fn near(state: &State) -> BTreeSet<RepositoryId> {
    state.network.iter().filter(|n| n.depth == Depth::Full).map(|n| n.id.clone()).collect()
}

fn ended(c: &mut Change<'_>, id: &str) {
    if let Some(run) = &mut c.state.book.network.run {
        run.done.insert(id.into());
        run.anew.remove(id);
        run.steps.remove(id);
        run.since.remove(id);
    }
}

/// It could not be read, for the last time.
pub(super) fn failed(c: &mut Change<'_>, id: &str, why: &str) {
    if c.state.book.network.run.as_ref().is_some_and(|r| r.stopped) {
        return let_go(c, id);
    }
    ended(c, id);
    if let Ok(n) = entry_mut(c.state, id)
        && n.state != ReadState::LeftOut
    {
        n.state = stands(n);
        merge::unread(n, Some(why));
    }
}

/// The host stopped in the middle, since nobody wanted it any more or the app was closing. That is no
/// failure: what is still wanted is read later.
pub(super) fn let_go(c: &mut Change<'_>, id: &str) {
    if let Some(run) = &mut c.state.book.network.run {
        run.steps.remove(id);
        run.since.remove(id);
    }
    if let Ok(n) = entry_mut(c.state, id)
        && n.state == ReadState::Reading
    {
        n.state = stands(n);
    }
}

/// Takes in what is known of the repositories a reading leads to. Answers with the ids they have here,
/// where those are others.
fn meet(state: &mut State, neighbours: Vec<Neighbour>) -> BTreeMap<RepositoryId, RepositoryId> {
    let mut ids = BTreeMap::new();
    for met in neighbours {
        let remote = met.remote.as_deref().map(without_credentials);
        if met.id == HOME {
            let of_home = home(state);
            of_home.remote = remote.or(of_home.remote.take());
            continue;
        }
        let key = key_of(remote.as_deref());
        let by_remote = |n: &&NetworkRepository| key.is_some() && key_of(n.remote.as_deref()) == key;
        let by_id = |n: &&NetworkRepository| n.id == met.id && (key.is_none() || n.remote.is_none() || by_remote(n));
        let known = state.network.iter().find(by_remote).or_else(|| state.network.iter().find(by_id));
        let id = match known.map(|n| n.id.clone()) {
            Some(id) => id,
            None => {
                let taken = state.network.iter().any(|n| n.id == met.id);
                let id = if taken || met.id.is_empty() { free_id(state, &met.name) } else { met.id.clone() };
                let mut new = new_entry(&id, &clean(&met.name));
                if new.name.is_empty() {
                    new.name.clone_from(&id);
                }
                state.network.push(new);
                id
            }
        };
        if let Ok(n) = entry_mut(state, &id) {
            n.remote = n.remote.take().or(remote);
            n.why = met.why.as_deref().map(clean).or(n.why.take());
            n.state = match n.state {
                ReadState::NotRead if !met.access => ReadState::NoAccess,
                ReadState::NoAccess if met.access && !n.home => stands(n),
                other => other,
            };
        }
        if id != met.id {
            ids.insert(met.id, id);
        }
    }
    ids
}

// ---------------------------------------------------------------------------------------------
// The person's word

fn sentence(text: &str, what: &str) -> IdeResult<String> {
    let text = clean(text);
    if text.is_empty() { Err(IdeError::invalid(format!("Say {what}."))) } else { Ok(text) }
}

/// [`FactoryAction::CorrectRepository`].
pub(super) fn correct(c: &mut Change<'_>, id: &str, what: Option<String>, owner: Option<Owner>) -> IdeResult<()> {
    keep_in_line(c.state);
    let n = entry(c.state, id)?.clone();
    if let Some(what) = what {
        let what = sentence(&what, "what it is for")?;
        let back = Back::What { repository: id.into(), what: n.what.clone(), by: n.what_by };
        let r = entry_mut(c.state, id)?;
        (r.what, r.what_by) = (Some(what.clone()), KnownBy::You);
        yours(c, id, format!("You said what `{}` is for: {what}", n.name), n.what.clone(), back);
    }
    if let Some(owner) = owner {
        let owner = Owner { name: sentence(&owner.name, "who owns it")?, person: owner.person, why: None };
        let back = Back::Owner { repository: id.into(), owner: n.owner.clone(), by: n.owner_by };
        let r = entry_mut(c.state, id)?;
        (r.owner, r.owner_by) = (Some(owner.clone()), KnownBy::You);
        let topic = about_owner(id);
        settle_words(c.state, &topic);
        // They know what the code says now, and are asked when it says something else.
        let read = c.state.readings.iter().find(|r| r.repository == id);
        if let Some((code, _)) = read.and_then(|r| r.owner.clone()) {
            c.state.book.network.words.heard.insert(topic, clean(&code.name));
        }
        let was = n.owner.as_ref().map(|o| o.name.clone());
        yours(c, id, format!("You said {} owns `{}`", owner.name, n.name), was, back);
    }
    Ok(())
}

fn settle_words(state: &mut State, topic: &str) {
    on_network(state, |n, words| merge::settled(n, words, topic));
}

/// [`FactoryAction::CorrectConnection`].
pub(super) fn correct_link(c: &mut Change<'_>, id: &str, answer: ConnectionAnswer) -> IdeResult<()> {
    let known = c.state.connections.iter().find(|l| l.id == id).cloned();
    let known = known.ok_or_else(|| IdeError::not_found("This connection is not known any more."))?;
    let (key, from) = (merge::key(&known), name(c.state, &known.from));
    let mut now = known.clone();
    let text = match &answer {
        ConnectionAnswer::LookCloser => {
            can_go_on(c.state, std::slice::from_ref(&known.from))?;
            c.state.book.network.closer.entry(known.from.clone()).or_default().insert(key);
            begin(c, vec![known.from], false);
            return Ok(());
        }
        ConnectionAnswer::Is { repository } => {
            let to = entry(c.state, repository)?;
            if *repository == known.from || to.state == ReadState::LeftOut {
                return Err(IdeError::invalid(format!("`{}` can't belong to {}.", known.name, to.name)));
            }
            let given = to.provides.iter().find(|p| p.kind == known.kind && p.name == known.name);
            now.gives = given.and_then(|p| p.at.clone());
            now.to = Some(repository.clone());
            now.unused = false;
            now.steps = vec!["You said so.".into()];
            format!("You said `{}` in `{from}` belongs to `{}`", known.name, to.name)
        }
        ConnectionAnswer::NotUsed => {
            now.unused = true;
            format!("You said `{}` in `{from}` is not used any more", known.name)
        }
        ConnectionAnswer::NotConnected => format!("You said `{}` in `{from}` is no connection", known.name),
    };
    let topic = about_link(&key);
    settle_words(c.state, &topic);
    if let Some(code) = &known.to {
        c.state.book.network.words.heard.insert(topic, code.clone());
    }
    c.state.connections.retain(|l| l.id != known.id);
    if answer == ConnectionAnswer::NotConnected {
        c.state.book.network.words.apart.insert(key.clone(), known.clone());
    } else {
        now.by = KnownBy::You;
        put_link(c.state, now);
    }
    let at = known.from.clone();
    yours(c, &at, text, None, Back::Connection { key, before: Some(Box::new(known)) });
    Ok(())
}

fn put_link(state: &mut State, mut link: RepositoryLink) {
    merge::finish(&mut link);
    state.connections.push(link);
    merge::in_order(&mut state.connections);
}

/// [`FactoryAction::LeaveOut`].
pub(super) fn leave_out(c: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let name = left_out(c, id)?;
    let text = format!("You left `{name}` out");
    yours(c, id, text, None, Back::LeftOut { repository: id.into() });
    Ok(())
}

fn left_out(c: &mut Change<'_>, id: &str) -> IdeResult<String> {
    let n = entry(c.state, id)?.clone();
    if n.home {
        return Err(IdeError::invalid("The factory works in this one. It can't be left out."));
    }
    let record = c.state.repository(Some(id)).cloned();
    if let Some(r) = &record
        && matches!(r.work, RepositoryWork::Works | RepositoryWork::Preparing)
    {
        return Err(IdeError::invalid(format!("The team works in {}. Stop the work there first.", r.name)));
    }
    let used = c.state.tasks.values().any(|t| t.repository() == Some(id))
        || c.state.versions.iter().any(|v| v.repository.as_deref() == Some(id));
    // One nothing is about needs no record. With the last of them home is alone again.
    if record.is_some_and(|r| r.approved_ms.is_none()) && !used {
        c.state.repositories.retain(|r| r.id != id);
        c.state.book.landing.remove(id);
        c.state.book.lowered.remove(id);
        c.state.book.stopped_in.remove(id);
    }
    c.drop_pending(None, |k| is_reading(k, id));
    c.state.readings.retain(|r| r.repository != id);
    // What it uses is read again when it comes back; what others use of it is theirs.
    c.state.connections.retain(|l| l.from != id || l.by == KnownBy::You);
    let kept = &mut c.state.book.network;
    kept.left.insert(id.into(), c.now_ms);
    kept.closer.remove(id);
    ended(c, id);
    let name = n.name.clone();
    let left = NetworkRepository {
        remote: n.remote,
        state: ReadState::LeftOut,
        good: n.good,
        what: n.what,
        what_by: n.what_by,
        owner: n.owner,
        owner_by: n.owner_by,
        why: n.why,
        ..new_entry(id, &n.name)
    };
    *entry_mut(c.state, id)? = left;
    Ok(name)
}

/// [`FactoryAction::TakeIn`]: it is in the list again, to be read.
pub(super) fn take_in(c: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let n = entry_mut(c.state, id)?;
    if n.state == ReadState::LeftOut {
        n.state = ReadState::NotRead;
        c.state.book.network.left.remove(id);
        take_up(c.state, id, c.now_ms);
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Good to know

/// [`FactoryAction::AddKnowledge`], by the person or by a member that learned it at work.
pub(super) fn add_knowledge(c: &mut Change<'_>, id: &str, text: &str) -> IdeResult<()> {
    let text = crate::setup::short(text, LEARNED_LONGEST);
    let text = sentence(&text, "what is good to know")?;
    if id == HOME {
        home(c.state);
    }
    keep_in_line(c.state);
    let n = entry(c.state, id)?;
    if n.state == ReadState::LeftOut {
        return Err(IdeError::invalid(format!("{} is left out. Take it in first.", n.name)));
    }
    if n.good.iter().any(|g| g.text == text) {
        c.next = Some("That is known already.".into());
        return Ok(());
    }
    let name = n.name.clone();
    let mut line = GoodToKnow { id: line_id(&n.good, &text), text, by: "You".into(), task: None, at_ms: c.now_ms };
    let mut learned = None;
    if let Actor::Member { name: member, .. } = c.actor {
        let holds = |t: &&crate::state::TaskRecord| t.holder() == Some(member);
        let task = c.state.member(member).and_then(|m| m.task);
        let task = task.or_else(|| c.state.tasks.values().find(holds).map(|t| t.card.id));
        line.by = c.state.label(member);
        if let Some(t) = task.and_then(|t| c.state.tasks.get(&t)) {
            if t.repository().unwrap_or(HOME) != id {
                return Err(IdeError::invalid(format!("{} is not in {name}.", outside::called(t))));
            }
            line.by = outside::called(t);
        }
        let mine = |g: &&GoodToKnow| if task.is_some() { g.task == task } else { g.by == line.by };
        if c.state.network.iter().flat_map(|n| &n.good).filter(mine).count() >= LEARNED_A_TASK {
            return Err(IdeError::invalid(format!(
                "{LEARNED_A_TASK} lines are kept from one task, and there are as many. Leave it at those."
            )));
        }
        line.task = task;
        learned = Some(line.by.clone());
    }
    let back = Back::Added { repository: id.into(), line: line.id.clone() };
    let text = line.text.clone();
    entry_mut(c.state, id)?.good.push(line);
    match learned {
        Some(by) => {
            let text = format!("Learned in {by}: {text}");
            let change = merge::change(NetworkChangeKind::Learned, id, text, c.now_ms);
            note(c, change, Some(back));
        }
        None => yours(c, id, format!("You added to `{name}`: {text}"), None, back),
    }
    Ok(())
}

/// Short, and not used in the repository yet.
fn line_id(there: &[GoodToKnow], text: &str) -> String {
    let hash = blake3::hash(text.as_bytes()).to_hex();
    let free = |length: usize| format!("g{}", &hash.as_str()[..length]);
    (6..64).map(free).find(|id| !there.iter().any(|g| g.id == *id)).unwrap_or_else(|| free(64))
}

/// [`FactoryAction::TakeOutKnowledge`].
pub(super) fn take_out_knowledge(c: &mut Change<'_>, id: &str, line: &str) -> IdeResult<()> {
    let n = entry_mut(c.state, id)?;
    let Some(at) = n.good.iter().position(|g| g.id == line) else { return Ok(()) };
    let (name, line) = (n.name.clone(), n.good.remove(at));
    let text = format!("You took out of `{name}`: {}", line.text);
    yours(c, id, text, None, Back::TakenOut { repository: id.into(), line: Box::new(line) });
    Ok(())
}

/// What whoever works on a task should know of its repository, in the order it was learned. The prompts
/// have it; nothing of it is an order.
pub fn good_to_know(state: &State, task: u32) -> Vec<String> {
    let id = state.tasks.get(&task).and_then(|t| t.repository()).unwrap_or(HOME);
    entry(state, id).map(|n| n.good.iter().map(|g| g.text.clone()).collect()).unwrap_or_default()
}

// ---------------------------------------------------------------------------------------------
// What changed

/// [`FactoryAction::KnowledgeSeen`].
pub(super) fn seen(c: &mut Change<'_>, change: Option<&str>) {
    for n in c.state.notices.iter_mut().filter(|n| change.is_none_or(|id| n.id == id)) {
        n.seen = true;
    }
}

/// [`FactoryAction::UndoKnowledge`]. `keep` counts where the code says something else than the person.
pub(super) fn undo(c: &mut Change<'_>, id: &str, keep: Keep) -> IdeResult<()> {
    let at = c.state.notices.iter().position(|n| n.id == id);
    let at = at.ok_or_else(|| IdeError::not_found("This change is not kept any more."))?;
    if c.state.notices[at].undone {
        return Ok(());
    }
    if c.state.notices[at].conflict {
        let dispute = c.state.book.network.words.disputes.remove(id);
        let change = &mut c.state.notices[at];
        (change.conflict, change.seen) = (false, true);
        if let Some(dispute) = dispute.filter(|_| keep == Keep::Code) {
            by_the_code(c.state, dispute);
        }
        return Ok(());
    }
    let back = c.state.book.network.undo.get(id).cloned();
    let back =
        back.ok_or_else(|| IdeError::invalid("This can't be taken back. Correct what is wrong in the repository."))?;
    take_back(c, back)?;
    c.state.book.network.undo.remove(id);
    if let Some(change) = c.state.notices.iter_mut().find(|n| n.id == id) {
        (change.undone, change.seen) = (true, true);
    }
    Ok(())
}

fn by_the_code(state: &mut State, dispute: Dispute) {
    match dispute {
        Dispute::Owner { repository, owner } => {
            if let Ok(n) = entry_mut(state, &repository) {
                (n.owner, n.owner_by) = (Some(owner), KnownBy::Rules);
            }
        }
        Dispute::Connection { key, code } => {
            state.connections.retain(|l| l.by != KnownBy::You || merge::key(l) != key);
            state.book.network.words.apart.remove(&key);
            if let Some(code) = code {
                put_link(state, *code);
            }
        }
    }
}

fn take_back(c: &mut Change<'_>, back: Back) -> IdeResult<()> {
    match back {
        Back::Joined { repository } => {
            if entry(c.state, &repository).is_ok_and(|n| n.state != ReadState::LeftOut) {
                left_out(c, &repository)?;
            }
        }
        Back::LeftOut { repository } => take_in(c, &repository)?,
        Back::What { repository, what, by } => {
            let n = entry_mut(c.state, &repository)?;
            (n.what, n.what_by) = (what, by);
        }
        Back::Owner { repository, owner, by } => {
            settle_words(c.state, &about_owner(&repository));
            c.state.book.network.words.heard.remove(&about_owner(&repository));
            let n = entry_mut(c.state, &repository)?;
            (n.owner, n.owner_by) = (owner, by);
        }
        Back::Connection { key, before } => {
            settle_words(c.state, &about_link(&key));
            let words = &mut c.state.book.network.words;
            words.heard.remove(&about_link(&key));
            words.apart.remove(&key);
            c.state.connections.retain(|l| l.by != KnownBy::You || merge::key(l) != key);
            if let Some(before) = before {
                put_link(c.state, *before);
            }
        }
        Back::Added { repository, line } => entry_mut(c.state, &repository)?.good.retain(|g| g.id != line),
        Back::TakenOut { repository, line } => {
            let good = &mut entry_mut(c.state, &repository)?.good;
            if !good.iter().any(|g| g.id == line.id) {
                good.push(*line);
            }
        }
        Back::Reworded { repository, line } => {
            let n = entry_mut(c.state, &repository)?;
            if let Some(now) = n.good.iter_mut().find(|g| g.id == line.id) {
                *now = *line;
            }
        }
    }
    Ok(())
}

/// [`FactoryAction::NoticeAnswered`]. It does not come again.
pub(super) fn answered(c: &mut Change<'_>, notice: String) -> IdeResult<()> {
    if notice != NOTICE {
        return Err(IdeError::invalid(format!("There is no notice “{notice}”.")));
    }
    c.state.book.network.answered.insert(notice);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// What the person wrote into the files

/// Takes over what is theirs to say in a file about the repositories. `false`: nothing of it was, and
/// the file is left alone.
pub(crate) fn adopt_file(c: &mut Change<'_>, path: &str, disk: &str) -> bool {
    let edits = match files::edits(c.state, path, disk) {
        Ok(edits) => edits,
        Err(why) => {
            tracing::info!("factory: {path} is left as it was written: {why}");
            return false;
        }
    };
    // All of it or nothing.
    let before = c.state.clone();
    for edit in edits {
        if let Err(e) = carry_out(c, edit) {
            tracing::info!("factory: {path} is left as it was written: {}", e.message);
            *c.state = before;
            return false;
        }
    }
    true
}

fn carry_out(c: &mut Change<'_>, edit: Edit) -> IdeResult<()> {
    match edit {
        Edit::What { repository, what } => correct(c, &repository, Some(what), None),
        Edit::Owner { repository, name } => {
            let known = c.state.network.iter().filter_map(|n| n.owner.as_ref()).find(|o| o.name == name.trim());
            let person = known.is_none_or(|o| o.person);
            correct(c, &repository, None, Some(Owner { name, person, why: None }))
        }
        Edit::Good { repository, line: None, text } => {
            let text = sentence(&text, "what is good to know")?;
            let n = entry_mut(c.state, &repository)?;
            let line = GoodToKnow {
                id: line_id(&n.good, &text),
                text: text.clone(),
                by: "You".into(),
                task: None,
                at_ms: 0.0,
            };
            let (name, id) = (n.name.clone(), line.id.clone());
            n.good.push(GoodToKnow { at_ms: c.now_ms, ..line });
            let back = Back::Added { repository: repository.clone(), line: id };
            yours(c, &repository, format!("You added to `{name}`: {text}"), None, back);
            Ok(())
        }
        Edit::Good { repository, line: Some(line), text } => {
            let text = sentence(&text, "what is good to know")?;
            let n = entry_mut(c.state, &repository)?;
            let name = n.name.clone();
            let known = n.good.iter_mut().find(|g| g.id == line);
            let known = known.ok_or_else(|| IdeError::not_found("This line is not known any more."))?;
            let before = known.clone();
            (known.text, known.by, known.task) = (text.clone(), "You".into(), None);
            let was = Some(before.text.clone());
            let back = Back::Reworded { repository: repository.clone(), line: Box::new(before) };
            yours(c, &repository, format!("You changed in `{name}`: {text}"), was, back);
            Ok(())
        }
        Edit::NotGood { repository, line } => take_out_knowledge(c, &repository, &line),
        Edit::Is { connection, to } => correct_link(c, &connection, ConnectionAnswer::Is { repository: to }),
        Edit::NotConnected { connection } => correct_link(c, &connection, ConnectionAnswer::NotConnected),
        Edit::Connected { from, to, kind, name: called } => {
            let called = sentence(&called, "what is used")?;
            let link = RepositoryLink {
                id: String::new(),
                from: from.clone(),
                to: Some(to.clone()),
                kind,
                name: called.clone(),
                mark: LinkMark::You,
                uses: None,
                gives: None,
                by: KnownBy::You,
                steps: vec!["You said so.".into()],
                unused: false,
            };
            let key = merge::key(&link);
            // Beside others of the same name, but not beside itself or one that led nowhere.
            let same = |l: &RepositoryLink| merge::key(l) == key && l.to.as_ref().is_none_or(|t| *t == to);
            let before = c.state.connections.iter().position(same).map(|at| c.state.connections.remove(at));
            let before = before.map(Box::new);
            c.state.book.network.words.apart.remove(&key);
            put_link(c.state, link);
            let text = format!("You said `{called}` in `{}` belongs to `{}`", name(c.state, &from), name(c.state, &to));
            yours(c, &from, text, None, Back::Connection { key, before });
            Ok(())
        }
    }
}

// ---------------------------------------------------------------------------------------------
// What is shown

/// What the pages show: without what leads to a repository that was left out. The files that can't be
/// read are the host's to add ([`crate::network::files::unreadable`]).
pub fn network(state: &State) -> Network {
    Network {
        repositories: state.network.clone(),
        connections: shown(state).cloned().collect(),
        changes: state.notices.clone(),
        run: running(state),
        estimate: estimate(state),
        unreadable: Vec::new(),
    }
}

fn shown(state: &State) -> impl Iterator<Item = &RepositoryLink> {
    let out: BTreeSet<&str> =
        state.network.iter().filter(|n| n.state == ReadState::LeftOut).map(|n| n.id.as_str()).collect();
    state
        .connections
        .iter()
        .filter(move |l| !out.contains(l.from.as_str()) && l.to.as_deref().is_none_or(|to| !out.contains(to)))
}

/// The same in short. All of it is 0 as long as nothing was read.
pub fn now(state: &State) -> NetworkNow {
    let (joined, lost): (Vec<_>, Vec<_>) = shown(state).filter(|l| !l.unused).partition(|l| l.to.is_some());
    let near = |n: &&NetworkRepository| n.depth == Depth::Full && n.state != ReadState::LeftOut;
    NetworkNow {
        repositories: state.network.iter().filter(near).count() as u32,
        connections: joined.len() as u32,
        no_owner: lost.len() as u32,
        unseen: state.notices.iter().filter(|n| !n.undone && (n.conflict || !n.seen)).count() as u32,
        reading: running(state),
        notice: has_notice(state).then(|| NOTICE.to_owned()),
    }
}

/// Once, for a factory that is older than this, when home leads to others.
fn has_notice(state: &State) -> bool {
    let kept = &state.book.network;
    let home_read = state.network.iter().any(|n| n.home && n.commit.is_some());
    let leads = |n: &NetworkRepository| !n.home && n.depth == Depth::Full && n.state != ReadState::LeftOut;
    let asked_already = state.network.iter().any(|n| !n.home && n.read_ms.is_some());
    !kept.from_start
        && !kept.answered.contains(NOTICE)
        && kept.run.is_none()
        && home_read
        && !asked_already
        && state.network.iter().any(leads)
}

fn average(state: &State) -> (Took, bool) {
    let all = &state.book.network.took;
    if all.is_empty() {
        return (ABOUT, false);
    }
    let n = all.len() as f64;
    let sum = |f: fn(&Took) -> f64| all.iter().map(f).sum::<f64>() / n;
    (Took { ms: sum(|t| t.ms), usd: sum(|t| t.usd) }, true)
}

/// What reading the neighbours would take that were not read yet.
fn estimate(state: &State) -> Option<ReadingEstimate> {
    let waits = |n: &&NetworkRepository| !n.home && n.depth == Depth::Full && n.state == ReadState::NotRead;
    let repositories = state.network.iter().filter(waits).count() as u32;
    if repositories == 0 || state.book.network.run.is_some() {
        return None;
    }
    let (each, measured) = average(state);
    let n = f64::from(repositories);
    Some(ReadingEstimate { repositories, ms: each.ms * n, cost_usd: each.usd * n, measured })
}

fn running(state: &State) -> Option<ReadingRun> {
    let run = state.book.network.run.as_ref()?;
    let is = |id: &RepositoryId, s: ReadState| entry(state, id).is_ok_and(|n| n.state == s);
    let now: Vec<RepositoryId> = run.ids.iter().filter(|id| is(id, ReadState::Reading)).cloned().collect();
    let left = run.ids.iter().filter(|id| *id != HOME && !run.done.contains(*id)).count();
    let left_ms = (left > 0 && !run.stopped).then(|| {
        let rounds = left as f64 / left.min(AT_ONCE) as f64;
        average(state).0.ms * rounds
    });
    let step = if run.at_limit {
        AT_LIMIT.to_owned()
    } else {
        now.first().and_then(|id| run.steps.get(id)).cloned().unwrap_or_default()
    };
    Some(ReadingRun {
        ids: run.ids.clone(),
        done: run.ids.iter().filter(|id| run.done.contains(*id)).count() as u32,
        now,
        stopped: run.stopped,
        cost_usd: run.cost_usd,
        left_ms,
        step,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::{check, lead, member, new_task, project};
    use crate::engine::{apply, outcome, settle as settle_all};
    use crate::network::tests::{link, neighbour, reading};
    use crate::policy;
    use crate::state::{Effect, EffectOutcome};

    struct World {
        state: State,
        now: f64,
        effects: Vec<Effect>,
        count: u32,
    }

    impl World {
        fn new() -> Self {
            Self { state: project(1, 1), now: 1e12, effects: Vec::new(), count: 0 }
        }

        fn change(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) -> IdeResult<()> {
            self.now += 1000.0;
            let mut after = self.state.clone();
            let mut c = Change::new(&mut after, actor, self.now);
            c.open.clone_from(&self.effects);
            f(&mut c)?;
            settle_all(&mut c);
            let (effects, dropped) = (std::mem::take(&mut c.effects), std::mem::take(&mut c.dropped));
            self.effects.retain(|e| !dropped.contains(&e.id));
            for (task, kind) in effects {
                self.count += 1;
                self.effects.push(Effect {
                    id: format!("e{}", self.count),
                    kind,
                    task,
                    at_ms: self.now,
                    attempts: 0,
                    started_ms: None,
                    interrupted: false,
                    due_ms: 0.0,
                });
            }
            self.state = after;
            check(&self.state);
            let mut again = self.state.clone();
            let mut c = Change::new(&mut again, &Actor::Host, self.now);
            c.open.clone_from(&self.effects);
            settle_all(&mut c);
            assert!(c.effects.is_empty(), "settling again caused {:?}", c.effects);
            assert_eq!(again, self.state, "settling again changed something");
            Ok(())
        }

        fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<()> {
            policy::check(&self.state, actor, &action)?;
            self.change(actor, |c| apply(c, action))
        }

        fn you(&mut self, action: FactoryAction) -> IdeResult<()> {
            self.act(&Actor::Person, action)
        }

        fn read(&mut self, ids: &[&str]) {
            let ids = ids.iter().map(|id| (*id).to_owned()).collect();
            self.you(FactoryAction::ReadRepositories { ids, anew: false }).unwrap();
        }

        /// The repositories that are read now.
        fn reads(&self) -> Vec<String> {
            let id = |e: &Effect| match &e.kind {
                EffectKind::ReadRepository { repository } => Some(repository.clone()),
                _ => None,
            };
            self.effects.iter().filter_map(id).collect()
        }

        fn end(&mut self, id: &str, end: EffectOutcome) {
            let at = self.effects.iter().position(|e| is_reading(&e.kind, id)).expect("it is not read");
            let effect = self.effects.remove(at);
            let gave_up = matches!(end, EffectOutcome::Failed { .. });
            self.change(&Actor::Host, |c| outcome(c, &effect, end, gave_up)).unwrap();
        }

        fn found(&mut self, id: &str, commit: &str, cost: f64, links: Vec<RepositoryLink>, met: Vec<Neighbour>) {
            let reading = Reading { cost_usd: cost, ..reading(id, commit) };
            self.end(
                id,
                EffectOutcome::RepositoryRead { reading: Box::new(reading), links, neighbours: met, no_access: false },
            );
        }

        fn is(&self, id: &str) -> ReadState {
            entry(&self.state, id).unwrap().state
        }

        /// Home was read, and leads to these.
        fn with_neighbours(names: &[&str]) -> Self {
            let mut w = Self::new();
            w.change(&Actor::Host, |c| {
                refresh(c, &[HOME.into()]);
                Ok(())
            })
            .unwrap();
            let links = names.iter().map(|n| link(HOME, n, &format!("GET /{n}"))).collect();
            w.found(HOME, "h1", 0.0, links, names.iter().map(|n| neighbour(n)).collect());
            w
        }

        fn last(&self) -> &NetworkChange {
            self.state.notices.last().unwrap()
        }

        fn undo(&mut self, keep: Keep) {
            let change = self.last().id.clone();
            self.you(FactoryAction::UndoKnowledge { change, keep }).unwrap();
        }
    }

    #[test]
    fn home_alone_knows_nothing_and_asks_nothing() {
        let mut w = World::new();
        w.change(&Actor::Host, |_| Ok(())).unwrap();
        assert!(w.state.network.is_empty() && w.effects.is_empty());
        assert_eq!(now(&w.state), NetworkNow::default());
        assert_eq!(estimate(&w.state), None);
    }

    #[test]
    fn home_is_read_first_and_three_at_a_time_after_it() {
        let mut w = World::new();
        for name in ["payments", "notify", "customer-data", "shared-contracts"] {
            let url = format!("https://git.example.com/acme/{name}");
            w.you(FactoryAction::AddRepository { source: RepositorySource::Address { url }, name: None }).unwrap();
        }
        assert!(w.reads().is_empty(), "nothing is read before the person says so");
        w.read(&["payments", "notify", "customer-data", "shared-contracts"]);
        assert_eq!(w.reads(), ["home"]);
        assert_eq!((w.is(HOME), w.is("payments")), (ReadState::Reading, ReadState::Waiting));
        w.found(HOME, "h1", 0.0, vec![], vec![]);
        assert_eq!(w.reads(), ["payments", "notify", "customer-data"]);
        w.found("notify", "n1", 0.2, vec![], vec![]);
        assert_eq!(w.reads(), ["payments", "customer-data", "shared-contracts"]);
        let run = now(&w.state).reading.unwrap();
        assert_eq!((run.done, run.ids.len(), run.cost_usd), (2, 5, 0.2));
        for id in ["payments", "customer-data", "shared-contracts"] {
            w.found(id, "c1", 0.2, vec![], vec![]);
        }
        assert!(w.reads().is_empty() && now(&w.state).reading.is_none());
        assert!(w.state.notices.is_empty(), "a first reading is no news");
    }

    #[test]
    fn stopping_keeps_what_is_known_and_going_on_reads_the_rest() {
        let mut w = World::with_neighbours(&["payments", "notify"]);
        w.read(&["payments", "notify"]);
        w.found("payments", "p1", 0.3, vec![], vec![]);
        w.you(FactoryAction::StopReading).unwrap();
        assert!(w.reads().is_empty());
        assert_eq!((w.is("payments"), w.is("notify")), (ReadState::Read, ReadState::NotRead));
        assert!(now(&w.state).reading.unwrap().stopped && !is_wanted(&w.state, "notify"));
        w.you(FactoryAction::GoOnReading).unwrap();
        assert_eq!(w.reads(), ["notify"]);
        // The app closed in the middle: it is read again, and that is no failure.
        w.end("notify", EffectOutcome::Done);
        assert_eq!((w.reads(), w.is("notify")), (vec!["notify".to_owned()], ReadState::Reading));
        w.end("notify", EffectOutcome::Failed { reason: "The disk is full".into() });
        assert_eq!(w.is("notify"), ReadState::Failed);
        assert_eq!(entry(&w.state, "notify").unwrap().trouble.as_deref(), Some("The disk is full"));
        assert!(now(&w.state).reading.is_none());
    }

    #[test]
    fn a_limit_stops_it_and_says_so() {
        let mut w = World::with_neighbours(&["payments"]);
        w.state.alive_ms = 2.0;
        w.state.limits.review_ms = Some(1.0);
        let read = FactoryAction::ReadRepositories { ids: vec!["payments".into()], anew: false };
        assert!(w.you(read.clone()).is_err());
        w.state.limits.review_ms = None;
        w.state.paused = true;
        // While all of it is paused nothing is handed out.
        w.you(read).unwrap();
        assert!(w.reads().is_empty());
        w.state.paused = false;
        w.state.limits.review_ms = Some(1.0);
        w.change(&Actor::Host, |_| Ok(())).unwrap();
        let run = now(&w.state).reading.unwrap();
        assert_eq!((run.stopped, run.step.as_str(), run.left_ms), (true, AT_LIMIT, None));
        assert!(w.you(FactoryAction::GoOnReading).is_err());
    }

    #[test]
    fn the_estimate_is_measured_once_there_is_something_to_measure() {
        let mut w = World::with_neighbours(&["payments", "notify"]);
        let first = estimate(&w.state).unwrap();
        assert_eq!((first.repositories, first.measured, first.ms), (2, false, 2.0 * ABOUT.ms));
        w.read(&["payments"]);
        assert_eq!(estimate(&w.state), None, "it is being read");
        let links = vec![link(HOME, "payments", "GET /payments"), link(HOME, "notify", "GET /notify")];
        w.found("payments", "p1", 0.4, links, vec![]);
        let then = estimate(&w.state).unwrap();
        assert_eq!((then.repositories, then.measured, then.ms, then.cost_usd), (1, true, 1000.0, 0.4));
    }

    #[test]
    fn a_new_neighbour_joins_by_itself_and_stays_out_after_undo() {
        let mut w = World::with_neighbours(&["payments"]);
        assert!(w.state.repositories.is_empty(), "before the first yes it is only proposed");
        w.read(&["payments"]);
        w.found("payments", "p1", 0.1, vec![], vec![]);
        assert_eq!(w.state.repository(Some("payments")).unwrap().work, RepositoryWork::ReadOnly);

        let both = || vec![link(HOME, "payments", "GET /payments"), link(HOME, "notify", "OrderPlaced")];
        w.read(&[HOME]);
        w.found(HOME, "h2", 0.0, both(), vec![neighbour("payments"), neighbour("notify")]);
        assert_eq!((w.last().text.as_str(), w.last().seen), ("`notify` joined, read only", false));
        assert_eq!(w.state.repository(Some("notify")).unwrap().work, RepositoryWork::ReadOnly);
        w.undo(Keep::Mine);
        assert!(w.last().undone && w.state.repository(Some("notify")).is_none());
        w.read(&[HOME]);
        w.found(HOME, "h3", 0.0, both(), vec![neighbour("payments"), neighbour("notify")]);
        assert_eq!(w.is("notify"), ReadState::LeftOut);
        assert!(w.state.repository(Some("notify")).is_none());
        assert_eq!(super::network(&w.state).connections.len(), 1, "what leads there is not shown");
        w.you(FactoryAction::TakeIn { repository: "notify".into() }).unwrap();
        assert_eq!(w.is("notify"), ReadState::NotRead);
    }

    #[test]
    fn an_older_factory_is_told_once() {
        let mut w = World::with_neighbours(&["payments"]);
        assert_eq!(now(&w.state).notice, None, "a new one has nothing to be told");
        w.state.book.network.from_start = false;
        assert_eq!(now(&w.state).notice.as_deref(), Some(NOTICE));
        w.you(FactoryAction::NoticeAnswered { notice: NOTICE.into() }).unwrap();
        assert_eq!(now(&w.state).notice, None);
        assert!(w.you(FactoryAction::NoticeAnswered { notice: "other".into() }).is_err());
    }

    #[test]
    fn the_persons_words_can_be_taken_back() {
        let mut w = World::with_neighbours(&["payments"]);
        w.read(&["payments"]);
        w.found("payments", "p1", 0.1, vec![link(HOME, "payments", "GET /payments")], vec![]);
        let before = (w.state.network.clone(), w.state.connections.clone());
        let id = w.state.connections[0].id.clone();
        let correct = |what: Option<&str>, owner: Option<&str>| FactoryAction::CorrectRepository {
            repository: "payments".into(),
            what: what.map(Into::into),
            owner: owner.map(|name| Owner { name: name.into(), person: false, why: None }),
        };
        let answer = |answer| FactoryAction::CorrectConnection { connection: id.clone(), answer };
        for action in [
            correct(Some("Takes payments"), None),
            correct(None, Some("Team Harbour")),
            answer(ConnectionAnswer::NotUsed),
            answer(ConnectionAnswer::NotConnected),
        ] {
            w.you(action).unwrap();
            assert_ne!((&w.state.network, &w.state.connections), (&before.0, &before.1));
            assert_eq!(w.last().kind, NetworkChangeKind::You);
            w.undo(Keep::Code);
            assert_eq!((&w.state.network, &w.state.connections), (&before.0, &before.1));
        }
        assert!(w.you(correct(Some("  "), None)).is_err());
        assert!(w.you(FactoryAction::LeaveOut { repository: HOME.into() }).is_err());
    }

    #[test]
    fn looking_closer_reads_the_one_that_uses_it() {
        let mut w = World::with_neighbours(&["payments"]);
        let connection = w.state.connections[0].id.clone();
        w.you(FactoryAction::CorrectConnection { connection, answer: ConnectionAnswer::LookCloser }).unwrap();
        assert_eq!((w.reads(), closer(&w.state, HOME).len()), (vec![HOME.to_owned()], 1));
        assert!(anew(&w.state, HOME));
        w.found(HOME, "h1", 0.1, vec![link(HOME, "payments", "GET /payments")], vec![]);
        assert!(closer(&w.state, HOME).is_empty() && !anew(&w.state, HOME));
    }

    #[test]
    fn a_task_teaches_three_things_at_most_and_the_person_takes_them_out() {
        let mut w = World::new();
        w.act(&lead(), FactoryAction::AddTask { task: new_task("Refunds") }).unwrap();
        let builder = member(&w.state, "Builder-1");
        let learned = |text: &str| FactoryAction::AddKnowledge { repository: HOME.into(), text: text.into() };
        for text in ["Amounts are in cents.", "Dates are in UTC.", "Tests need a clock."] {
            w.act(&builder, learned(text)).unwrap();
        }
        w.act(&builder, learned("Dates are in UTC.")).unwrap();
        assert!(w.act(&builder, learned("One more.")).is_err());
        let good = |w: &World| entry(&w.state, HOME).unwrap().good.clone();
        assert_eq!(good(&w).len(), 3);
        assert!(w.last().kind == NetworkChangeKind::Learned && !w.last().seen);
        w.undo(Keep::Code);
        assert_eq!(good(&w).len(), 2);
        let line = good(&w)[0].clone();
        w.you(FactoryAction::TakeOutKnowledge { repository: HOME.into(), line: line.id.clone() }).unwrap();
        assert_eq!(good(&w).len(), 1);
        w.undo(Keep::Mine);
        assert!(good(&w).contains(&line), "with its task");
        w.you(learned("Refunds need a reason.")).unwrap();
        assert_eq!(good(&w).last().unwrap().by, "You");
    }

    #[test]
    fn a_repository_the_person_adds_is_the_one_that_was_met() {
        let mut w = World::with_neighbours(&["payments"]);
        let url = "https://git.example.com/acme/payments.git".to_owned();
        let source = RepositorySource::Address { url };
        w.you(FactoryAction::AddRepository { source, name: Some("Money".into()) }).unwrap();
        let id = w.state.repositories[0].id.clone();
        assert_eq!(w.state.network.iter().filter(|n| !n.home).count(), 1);
        assert_eq!(entry(&w.state, &id).unwrap().name, w.state.repositories[0].name);
        assert_eq!(w.state.connections[0].to.as_deref(), Some(id.as_str()));
    }

    #[test]
    fn what_was_read_a_moment_ago_is_not_read_again_by_itself() {
        let mut w = World::with_neighbours(&["payments"]);
        let look = |w: &mut World| {
            w.change(&Actor::Host, |c| {
                refresh(c, &[HOME.into(), "payments".into()]);
                Ok(())
            })
            .unwrap();
        };
        look(&mut w);
        assert!(w.reads().is_empty());
        w.now += REST_MS;
        look(&mut w);
        assert_eq!(w.reads(), [HOME], "the other one was never read");
    }

    #[test]
    fn a_line_in_a_file_becomes_the_persons_word() {
        let mut w = World::with_neighbours(&["payments"]);
        w.read(&["payments"]);
        w.found("payments", "p1", 0.1, vec![link(HOME, "payments", "GET /payments")], vec![]);
        let path = "repositories/payments.toml";
        let text = files::render(&w.state, &Default::default())[path].clone();
        let mine = format!("{text}\n[[good]]\ntext = \"Amounts are in cents.\"\n");
        let odd = format!("{text}\ncolour = \"red\"\n");
        w.change(&Actor::Host, |c| {
            assert!(!adopt_file(c, path, &odd), "an unknown field leaves the file alone");
            assert!(adopt_file(c, path, &mine));
            Ok(())
        })
        .unwrap();
        let good = &entry(&w.state, "payments").unwrap().good;
        assert_eq!((good.len(), good[0].text.as_str(), good[0].by.as_str()), (1, "Amounts are in cents.", "You"));
    }

    #[test]
    fn a_record_from_before_opens_as_it_was() {
        let mut state = serde_json::to_value(project(1, 1)).unwrap();
        state["book"].as_object_mut().unwrap().remove("network");
        state.as_object_mut().unwrap().remove("readings");
        let state: State = serde_json::from_value(state).unwrap();
        assert!(!state.book.network.from_start && state.readings.is_empty());
        let mut w = World { state: state.clone(), ..World::new() };
        w.change(&Actor::Host, |_| Ok(())).unwrap();
        assert!(w.state.network.is_empty() && files::render(&w.state, &Default::default()).is_empty());
    }
}
