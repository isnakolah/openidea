//! Takes what was read into what is known. Plain functions over a [`Network`]: the same readings end in
//! the same network, in whichever order the repositories were read.
//!
//! The person's word is never replaced. When the code says otherwise since, they are asked
//! ([`Dispute`]), once for each thing it says.

use super::*;
use crate::model::HOME;
use crate::policy::plain_path;
use crate::setup::{is_secret_file, short};
use std::collections::{BTreeMap, BTreeSet};

/// Changes the person has seen are kept this long.
const KEPT_MS: f64 = 30.0 * 24.0 * 3_600_000.0;
/// The longest name or sentence that is kept.
const LONGEST: usize = 200;
/// More things that went away at once are told in one line.
const TOLD: usize = 5;

/// What the person was asked about their own word.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Words {
    /// What the code said when the person spoke or was last asked, by [`Dispute::about`].
    pub heard: BTreeMap<String, String>,
    /// What waits for their answer, by the id of its [`NetworkChange`].
    pub disputes: BTreeMap<String, Dispute>,
    /// What they said is no connection, by [`key`], as it was.
    pub apart: BTreeMap<String, RepositoryLink>,
}

/// What the code says against the person's word.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Dispute {
    Owner {
        repository: RepositoryId,
        owner: Owner,
    },
    /// `key`: see [`key`]. `code`: the connection as the code has it, `None` when it is gone there.
    Connection {
        key: String,
        code: Option<Box<RepositoryLink>>,
    },
}

impl Dispute {
    pub(crate) fn about(&self) -> String {
        match self {
            Self::Owner { repository, .. } => about_owner(repository),
            Self::Connection { key, .. } => about_link(key),
        }
    }
}

pub(crate) fn about_owner(repository: &str) -> String {
    format!("owner {repository}")
}

pub(crate) fn about_link(key: &str) -> String {
    format!("connection {key}")
}

// ---------------------------------------------------------------------------------------------
// Names

fn word(kind: ConnectionKind) -> &'static str {
    match kind {
        ConnectionKind::Endpoint => "endpoint",
        ConnectionKind::Event => "event",
        ConnectionKind::Queue => "queue",
        ConnectionKind::Package => "package",
        ConnectionKind::Pipeline => "pipeline",
        ConnectionKind::Setting => "setting",
        ConnectionKind::Database => "database",
    }
}

fn hash(text: &str, length: usize) -> String {
    blake3::hash(text.as_bytes()).to_hex().chars().take(length).collect()
}

/// `POST /refunds` as `post-refunds`. A name that another one would share this with gets a mark of its
/// own at the end.
fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
        if out.len() >= 60 {
            break;
        }
    }
    let out = out.trim_end_matches('-').to_owned();
    let small = |t: &str| !t.is_empty() && t.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
    let route = |path: &str| path.strip_prefix('/').is_some_and(|p| p.split('/').all(small));
    let plain = small(name)
        || name.split_once(' ').is_some_and(|(method, path)| {
            method.chars().all(|c| c.is_ascii_uppercase()) && !method.is_empty() && route(path)
        });
    if plain && name.len() < 60 { out } else { format!("{out}-{}", hash(name, 8)) }
}

/// The id of a connection: the same one in each reading.
pub fn link_id(from: &str, to: Option<&str>, kind: ConnectionKind, name: &str) -> String {
    format!("{from}>{}:{}:{}", to.unwrap_or("?"), word(kind), slug(name))
}

/// What a connection is, whoever has its other end. Several may share it: every service has a
/// `GET /health`.
pub(crate) fn key(link: &RepositoryLink) -> String {
    format!("{}:{}:{}", link.from, word(link.kind), shape(link.kind, &link.name))
}

/// Two names with the same shape mean the same thing: `GET /refunds/{id}` and `get /Refunds/:refund/`.
fn shape(kind: ConnectionKind, name: &str) -> String {
    let name = name.trim();
    match kind {
        ConnectionKind::Endpoint => {
            let (method, path) = name.split_once(' ').unwrap_or(("", name));
            let path = path.trim().split(['?', '#']).next().unwrap_or_default().to_lowercase();
            let parts: Vec<&str> = path
                .split('/')
                .filter(|p| !p.is_empty())
                .map(|p| if p.starts_with(['{', ':', '<', '[']) { "{}" } else { p })
                .collect();
            format!("{} /{}", method.to_uppercase(), parts.join("/"))
        }
        // "Shop.Contracts 4.2"
        ConnectionKind::Package => name.split_whitespace().next().unwrap_or_default().to_lowercase(),
        _ => name.to_owned(),
    }
}

/// What the person calls the repository.
pub(crate) fn name_of(network: &Network, id: &str) -> String {
    network.repositories.iter().find(|r| r.id == id).map_or_else(|| id.to_owned(), |r| r.name.clone())
}

// ---------------------------------------------------------------------------------------------
// What may be kept

/// One line without secrets.
pub(crate) fn clean(text: &str) -> String {
    short(text, LONGEST)
}

/// `None` for a place outside the repository or in a file that holds secrets.
fn place(at: &CodePlace) -> Option<CodePlace> {
    let path = plain_path(&at.path).filter(|p| !is_secret_file(p))?;
    Some(CodePlace { path, ..at.clone() })
}

fn provided(all: &[Provided]) -> Vec<Provided> {
    let mut out: Vec<Provided> = all
        .iter()
        .map(|p| Provided { kind: p.kind, name: clean(&p.name), at: p.at.as_ref().and_then(place) })
        .filter(|p| !p.name.is_empty())
        .collect();
    let order = |p: &Provided| (p.kind, p.name.clone(), p.at.as_ref().map(|a| (a.path.clone(), a.line)));
    out.sort_by_key(order);
    out.dedup_by(|a, b| a.kind == b.kind && a.name == b.name);
    out
}

fn same_thing(a: &Provided, b: &Provided) -> bool {
    a.kind == b.kind && shape(a.kind, &a.name) == shape(b.kind, &b.name)
}

fn whereabouts(all: &[Whereabouts]) -> Vec<Whereabouts> {
    let kept = |w: &Whereabouts| {
        let at = plain_path(&w.at).filter(|p| !is_secret_file(p))?;
        // A folder keeps its `/`.
        let at = if w.at.trim().ends_with('/') { format!("{at}/") } else { at };
        Some(Whereabouts { text: clean(&w.text), at }).filter(|w| !w.text.is_empty())
    };
    all.iter().filter_map(kept).collect()
}

/// The person's word is theirs alone: nobody who reads may claim it.
fn reader(by: KnownBy) -> KnownBy {
    if by == KnownBy::You { KnownBy::Architect } else { by }
}

/// Whose words about what a repository is for count more.
fn describes(by: KnownBy) -> u8 {
    match by {
        KnownBy::You => 3,
        KnownBy::Architect => 2,
        KnownBy::Rules => 1,
        KnownBy::Reader => 0,
    }
}

/// Whose finding of an owner counts more: a file or the Git host names one, an agent only guesses.
fn owns(by: KnownBy) -> u8 {
    match by {
        KnownBy::You => 3,
        KnownBy::Rules => 2,
        KnownBy::Architect => 1,
        KnownBy::Reader => 0,
    }
}

/// How far a connection is trusted.
fn rank(link: &RepositoryLink) -> u8 {
    match (link.by, link.mark) {
        (KnownBy::You, _) => 5,
        (_, LinkMark::None) => 0,
        (KnownBy::Rules, LinkMark::Both) => 4,
        (KnownBy::Architect, _) => 3,
        (KnownBy::Rules, _) => 2,
        (KnownBy::Reader, _) => 1,
    }
}

/// `Both` only with a line at each end that the host has seen.
fn mark(link: &RepositoryLink) -> LinkMark {
    let seen = |at: &Option<CodePlace>| at.as_ref().is_some_and(|a| !a.digest.is_empty());
    match &link.to {
        _ if link.by == KnownBy::You => LinkMark::You,
        None => LinkMark::None,
        Some(_) if seen(&link.uses) && seen(&link.gives) => LinkMark::Both,
        Some(_) => LinkMark::Half,
    }
}

/// Id and mark after something about the connection changed.
pub(crate) fn finish(link: &mut RepositoryLink) {
    link.mark = mark(link);
    link.id = link_id(&link.from, link.to.as_deref(), link.kind, &link.name);
}

/// In a fixed order, and none of them twice.
pub(crate) fn in_order(links: &mut Vec<RepositoryLink>) {
    links.sort_by(|a, b| a.id.cmp(&b.id).then_with(|| rank(b).cmp(&rank(a))));
    links.dedup_by(|a, b| a.id == b.id);
}

// ---------------------------------------------------------------------------------------------
// Changes

pub(crate) fn change(kind: NetworkChangeKind, repository: &str, text: String, now: f64) -> NetworkChange {
    NetworkChange {
        id: hash(&format!("{kind:?} {repository} {now} {text}"), 16),
        kind,
        repository: repository.to_owned(),
        text,
        was: None,
        at_ms: now,
        // What the person did themselves is no news to them.
        seen: kind == NetworkChangeKind::You,
        undone: false,
        conflict: false,
    }
}

/// Lets go of what was seen long ago.
pub(crate) fn forget_old(changes: &mut Vec<NetworkChange>, now: f64) {
    changes.retain(|ch| ch.conflict || !(ch.seen || ch.undone) || now - ch.at_ms < KEPT_MS);
}

/// The code says something else than the person did. They are asked once for each thing it says; a
/// newer question takes the place of the one that still waits.
fn dispute(network: &mut Network, words: &mut Words, about: Dispute, said: &str, text: String, now: f64) {
    let topic = about.about();
    if words.heard.get(&topic).is_some_and(|h| h == said) {
        return;
    }
    settled(network, words, &topic);
    words.heard.insert(topic, said.to_owned());
    let repository = match &about {
        Dispute::Owner { repository, .. } => repository.clone(),
        Dispute::Connection { key, .. } => key.split(':').next().unwrap_or(HOME).to_owned(),
    };
    let mut change = change(NetworkChangeKind::You, &repository, text, now);
    (change.seen, change.conflict) = (false, true);
    words.disputes.insert(change.id.clone(), about);
    network.changes.push(change);
}

/// An open question about this has no point any more.
pub(crate) fn settled(network: &mut Network, words: &mut Words, topic: &str) {
    let gone: BTreeSet<String> =
        words.disputes.iter().filter(|(_, d)| d.about() == topic).map(|(id, _)| id.clone()).collect();
    words.disputes.retain(|id, _| !gone.contains(id));
    network.changes.retain(|ch| !gone.contains(&ch.id));
}

// ---------------------------------------------------------------------------------------------
// One reading

/// Takes one reading of a repository in: what it does not name is not there any more, unless it was read
/// in part. `links`: what the rules make of all readings, this one included, and what an agent found
/// besides. Returns what is news. The questions about the person's own word are in [`Network::changes`]
/// already.
pub fn merge(
    network: &mut Network,
    words: &mut Words,
    reading: &Reading,
    links: Vec<RepositoryLink>,
    now: f64,
) -> Vec<NetworkChange> {
    let mut out = Vec::new();
    let Some(at) = network.repositories.iter().position(|r| r.id == reading.repository) else { return out };
    let before = network.repositories[at].clone();
    if before.state == ReadState::LeftOut {
        return out;
    }
    if reading.commit.is_empty() {
        // It could not be read, so nothing is known to be gone.
        unread(&mut network.repositories[at], reading.trouble.as_deref());
        return out;
    }
    // The first reading is no news: all of it is new.
    let tell = before.commit.is_some();
    network.repositories[at] = facts(&before, reading, now);
    out.extend(owner(network, words, at, reading, now).filter(|_| tell));

    let was = network.connections.clone();
    connect(network, words, reading, links, now);
    in_order(&mut network.connections);
    if tell {
        news(network, &was, &before.id, now, &mut out);
        if before.commit.as_ref() != Some(&reading.commit) {
            no_longer(network, &was, &before, now, &mut out);
        }
    }
    out
}

/// It could not be read. What was known before stays.
pub(crate) fn unread(r: &mut NetworkRepository, why: Option<&str>) {
    r.trouble = Some(why.map(clean).filter(|t| !t.is_empty()).unwrap_or_else(|| "It could not be read.".into()));
    if r.state != ReadState::NoAccess {
        r.state = ReadState::Failed;
    }
}

fn facts(before: &NetworkRepository, reading: &Reading, now: f64) -> NetworkRepository {
    let mut r = before.clone();
    if let Some((what, by)) = &reading.what {
        let (what, by) = (clean(what), reader(*by));
        if !what.is_empty() && (r.what.is_none() || describes(by) >= describes(r.what_by)) {
            (r.what, r.what_by) = (Some(what), by);
        }
    }
    let built_with: Vec<String> = reading.built_with.iter().map(|b| clean(b)).filter(|b| !b.is_empty()).collect();
    if !built_with.is_empty() {
        r.built_with = built_with;
    }
    // Only an agent says where things are; the rules alone leave its words.
    let places = whereabouts(&reading.places);
    if !places.is_empty() {
        r.places = places;
    }
    r.trouble = reading.trouble.as_deref().map(clean).filter(|t| !t.is_empty());
    let mut provides = provided(&reading.provides);
    for p in &mut provides {
        if let Some(at) = &mut p.at {
            at.commit.clone_from(&reading.commit);
        }
    }
    if r.trouble.is_some() {
        let is_named = |p: &&Provided| provides.iter().any(|n| same_thing(n, p));
        let others: Vec<Provided> = before.provides.iter().filter(|p| !is_named(p)).cloned().collect();
        provides.extend(others);
        provides = provided(&provides);
    }
    r.provides = provides;
    r.commit = Some(reading.commit.clone());
    r.read_ms = Some(now);
    r.state = ReadState::Read;
    r.depth = Depth::Full;
    r
}

/// Returns the news that somebody else owns it.
fn owner(network: &mut Network, words: &mut Words, at: usize, reading: &Reading, now: f64) -> Option<NetworkChange> {
    let (found, by) = reading.owner.as_ref()?;
    let found = Owner {
        name: clean(&found.name),
        person: found.person,
        why: found.why.as_deref().map(clean).filter(|w| !w.is_empty()),
    };
    if found.name.is_empty() {
        return None;
    }
    let (id, name) = (network.repositories[at].id.clone(), network.repositories[at].name.clone());
    let r = &mut network.repositories[at];
    let theirs = r.owner.clone().filter(|_| r.owner_by == KnownBy::You);
    let Some(said) = theirs else {
        let by = reader(*by);
        if r.owner.is_some() && owns(by) < owns(r.owner_by) {
            return None;
        }
        r.owner_by = by;
        let was = r.owner.replace(found.clone()).map(|o| o.name).filter(|was| *was != found.name)?;
        let text = format!("{} owns `{name}` now", found.name);
        return Some(NetworkChange { was: Some(was), ..change(NetworkChangeKind::Edit, &id, text, now) });
    };
    let topic = about_owner(&id);
    if said.name == found.name {
        settled(network, words, &topic);
        words.heard.insert(topic, found.name);
        return None;
    }
    let text = format!("You said {} owns `{name}`. The code says {} now.", said.name, found.name);
    let named = found.name.clone();
    dispute(network, words, Dispute::Owner { repository: id, owner: found }, &named, text, now);
    None
}

// ---------------------------------------------------------------------------------------------
// Connections

/// Brings the connections in line with `links`.
fn connect(network: &mut Network, words: &mut Words, reading: &Reading, links: Vec<RepositoryLink>, now: f64) {
    let mut found: BTreeMap<String, Vec<RepositoryLink>> = BTreeMap::new();
    let mut links: Vec<RepositoryLink> = links.into_iter().filter_map(|l| tidy(network, l)).collect();
    in_order(&mut links);
    // The strongest first, whichever order they came in.
    links.sort_by_key(|l| std::cmp::Reverse(rank(l)));
    for link in links {
        found.entry(key(&link)).or_default().push(link);
    }

    let mut kept = Vec::new();
    let mut asked: Vec<(RepositoryLink, Option<RepositoryLink>)> = Vec::new();
    let mut known = std::mem::take(&mut network.connections);
    // Those the code still has like this come first, so that none of the others takes their place.
    let same = |found: &BTreeMap<String, Vec<RepositoryLink>>, k: &RepositoryLink| {
        found.get(&key(k)).and_then(|all| all.iter().position(|l| l.to == k.to))
    };
    known.sort_by_key(|k| same(&found, k).is_none());
    for known in known {
        let key = key(&known);
        let heard = words.heard.get(&about_link(&key));
        let at = same(&found, &known).or_else(|| {
            let all = found.get(&key).filter(|all| !all.is_empty())?;
            // What the person spoke about is the one they were told of.
            let told = |l: &RepositoryLink| known.by == KnownBy::You && l.to.is_some() && l.to.as_ref() == heard;
            Some(all.iter().position(told).unwrap_or_default())
        });
        let link = at.and_then(|at| found.get_mut(&key).map(|all| all.remove(at)));
        match link {
            Some(link) if known.by == KnownBy::You => {
                asked.push((known.clone(), Some(link.clone())));
                kept.push(seen_again(known, link));
            }
            Some(link) => kept.push(one_of(network, known, link)),
            None => {
                let moved = |id: &str, at: &Option<CodePlace>| at.as_ref().is_none_or(|at| has_moved(network, id, at));
                let here = known.from == reading.repository;
                let stays = match known.by {
                    _ if read_in_part(network, &known.from) => true,
                    KnownBy::You => {
                        if here && known.uses.is_some() && moved(&known.from, &known.uses) && !known.unused {
                            asked.push((known.clone(), None));
                        }
                        true
                    }
                    // `links` has all of theirs, once the repository was read.
                    KnownBy::Rules => !was_read(network, &known.from),
                    // The rules never saw what an agent found.
                    KnownBy::Architect | KnownBy::Reader => {
                        !moved(&known.from, &known.uses)
                            || known.to.as_ref().is_some_and(|to| known.gives.is_some() && !moved(to, &known.gives))
                    }
                };
                if stays {
                    kept.push(known);
                }
            }
        }
    }
    let mut again = Vec::new();
    for (key, link) in found.into_iter().flat_map(|(key, all)| all.into_iter().map(move |l| (key.clone(), l))) {
        match words.apart.get(&key) {
            // The person said that these two are not connected. Another one may be.
            Some(apart) if apart.to == link.to || link.mark != LinkMark::Both => {}
            Some(_) => again.push((key, link)),
            None => kept.push(link),
        }
    }
    network.connections = kept;
    for (said, code) in asked {
        against(network, words, &said, code, now);
    }
    for (key, link) in again {
        let to = link.to.clone().unwrap_or_default();
        let (user, giver) = (name_of(network, &link.from), name_of(network, &to));
        let text = format!(
            "You said `{}` in `{user}` is no connection. The code says it belongs to `{giver}` now.",
            link.name
        );
        dispute(network, words, Dispute::Connection { key, code: Some(Box::new(link)) }, &to, text, now);
    }
}

/// What the code says of a connection the person has spoken about.
fn against(network: &mut Network, words: &mut Words, said: &RepositoryLink, code: Option<RepositoryLink>, now: f64) {
    if said.unused {
        return;
    }
    let (key, mine) = (key(said), said.to.clone().unwrap_or_default());
    let topic = about_link(&key);
    let Some(code) = code else {
        let text = format!(
            "You said `{}` in `{}` belongs to `{}`. The code no longer uses it.",
            said.name,
            name_of(network, &said.from),
            name_of(network, &mine)
        );
        return dispute(network, words, Dispute::Connection { key, code: None }, "gone", text, now);
    };
    let Some(to) = code.to.clone() else { return };
    if to == mine {
        settled(network, words, &topic);
        words.heard.insert(topic, to);
        return;
    }
    let text = format!(
        "You said `{}` belongs to `{}`. The code says `{}` now.",
        said.name,
        name_of(network, &mine),
        name_of(network, &to)
    );
    dispute(network, words, Dispute::Connection { key, code: Some(Box::new(code)) }, &to, text, now);
}

/// The person's connection with the lines as they are now.
fn seen_again(mut mine: RepositoryLink, link: RepositoryLink) -> RepositoryLink {
    if link.to == mine.to && link.gives.is_some() {
        mine.gives = link.gives;
    }
    mine.uses = link.uses.or(mine.uses);
    mine
}

fn one_of(network: &Network, mut known: RepositoryLink, mut link: RepositoryLink) -> RepositoryLink {
    let both_rules = known.by == KnownBy::Rules && link.by == KnownBy::Rules;
    let better = known.to.is_none() || link.to.is_some() && (rank(&link) >= rank(&known) || !still(network, &known));
    // The other end was read in part: that nobody saw it there this time says nothing.
    let unseen = known.to.as_deref().is_some_and(|to| read_in_part(network, to))
        && (link.to.is_none() || link.to == known.to)
        && rank(&link) < rank(&known);
    if !unseen && (both_rules || better) {
        link.uses = link.uses.or(known.uses);
        finish(&mut link);
        return link;
    }
    known.uses = link.uses.or(known.uses);
    finish(&mut known);
    known
}

/// One that can be kept, or `None`.
fn tidy(network: &Network, mut link: RepositoryLink) -> Option<RepositoryLink> {
    let there = |id: &str| network.repositories.iter().any(|r| r.id == id);
    link.name = clean(&link.name);
    if link.name.is_empty() || !there(&link.from) {
        return None;
    }
    link.by = reader(link.by);
    link.uses = link.uses.as_ref().and_then(place);
    link.gives = link.gives.as_ref().and_then(place);
    link.steps = link.steps.iter().map(|s| clean(s)).filter(|s| !s.is_empty()).collect();
    if link.to.as_ref() == Some(&link.from) {
        return None;
    }
    link.to = link.to.filter(|to| there(to));
    if link.to.is_none() {
        link.gives = None;
    }
    link.unused = false;
    finish(&mut link);
    Some(link)
}

fn was_read(network: &Network, id: &str) -> bool {
    network.repositories.iter().any(|r| r.id == id && r.commit.is_some())
}

/// Whether something is known of it, and the last look did not see all of it. Then nothing is known to be
/// gone there.
fn read_in_part(network: &Network, id: &str) -> bool {
    network.repositories.iter().any(|r| r.id == id && r.commit.is_some() && r.trouble.is_some())
}

/// Whether the repository was read at another commit than the place is from.
fn has_moved(network: &Network, id: &str, at: &CodePlace) -> bool {
    network.repositories.iter().any(|r| r.id == id && r.commit.as_ref().is_some_and(|c| *c != at.commit))
}

/// Whether what the connection leads to is still there, as far as anybody can tell.
fn still(network: &Network, link: &RepositoryLink) -> bool {
    let Some(to) = link.to.as_deref() else { return false };
    let (Some(r), Some(at)) = (network.repositories.iter().find(|r| r.id == to), &link.gives) else { return true };
    if r.state == ReadState::LeftOut || r.commit.is_none() || r.commit.as_ref() == Some(&at.commit) {
        return true;
    }
    let wanted = shape(link.kind, &link.name);
    r.provides.iter().any(|p| {
        let same_line = p.at.as_ref().is_some_and(|a| a.path == at.path && a.digest == at.digest);
        p.kind == link.kind && (same_line || shape(p.kind, &p.name) == wanted)
    })
}

/// Connections that are new, or gone, since `was`, where the repository is one of the ends.
fn news(network: &Network, was: &[RepositoryLink], id: &str, now: f64, out: &mut Vec<NetworkChange>) {
    let out_of_it = |id: &str| network.repositories.iter().any(|r| r.id == id && r.state == ReadState::LeftOut);
    let shown = |l: &&RepositoryLink| {
        !l.unused && l.by != KnownBy::You && l.to.as_ref().is_some_and(|to| !out_of_it(to)) && !out_of_it(&l.from)
    };
    let had = |all: &[RepositoryLink], l: &RepositoryLink| all.iter().any(|o| o.id == l.id);
    for link in network.connections.iter().filter(shown).filter(|l| !had(was, l)) {
        // What was read at last in the other one is no news either.
        let to = link.to.as_deref().unwrap_or_default();
        if link.from == id || to == id {
            let (user, giver) = (name_of(network, &link.from), name_of(network, to));
            let text = format!("`{user}` uses `{}` of `{giver}` now", link.name);
            out.push(change(NetworkChangeKind::New, &link.from, text, now));
        }
    }
    let held = |l: &RepositoryLink| network.connections.iter().any(|o| key(o) == key(l));
    for link in was.iter().filter(shown).filter(|l| l.from == id && !held(l)) {
        let (user, giver) = (name_of(network, &link.from), name_of(network, link.to.as_deref().unwrap_or_default()));
        let text = format!("`{user}` no longer uses `{}` of `{giver}`", link.name);
        out.push(change(NetworkChangeKind::Gone, &link.from, text, now));
    }
}

/// What the repository no longer provides, and whether somebody still uses it.
fn no_longer(
    network: &Network,
    was: &[RepositoryLink],
    before: &NetworkRepository,
    now: f64,
    out: &mut Vec<NetworkChange>,
) {
    let Some(after) = network.repositories.iter().find(|r| r.id == before.id) else { return };
    let there = |p: &&Provided| after.provides.iter().any(|a| same_thing(a, p));
    let gone: Vec<&Provided> = before.provides.iter().filter(|p| !there(p)).collect();
    let user = |p: &Provided| {
        let same = |l: &&RepositoryLink| {
            !l.unused
                && l.to.as_deref() == Some(before.id.as_str())
                && l.kind == p.kind
                && shape(l.kind, &l.name) == shape(p.kind, &p.name)
        };
        // Who stopped using it at the same time doesn't need it.
        was.iter().find(same).filter(|l| network.connections.iter().any(|o| key(o) == key(l)))
    };
    let (used, idle): (Vec<_>, Vec<_>) = gone.into_iter().map(|p| (p, user(p))).partition(|(_, u)| u.is_some());
    let name = &before.name;
    let mut say = |text: String| out.push(change(NetworkChangeKind::Gone, &before.id, text, now));
    for (p, link) in used {
        let from = link.map(|l| name_of(network, &l.from)).unwrap_or_default();
        say(format!("`{name}` no longer has `{}`. `{from}` still uses it", p.name));
    }
    if idle.len() > TOLD {
        say(format!("`{name}` no longer has {} things it provided. Nothing here used them", idle.len()));
        return;
    }
    for (p, _) in idle {
        say(format!("`{name}` no longer has `{}`. Nothing here used it", p.name));
    }
}

/// The repository goes by another id from now on. Of two entries the one that knows more stays.
pub(crate) fn rename(network: &mut Network, old: &str, new: &str) {
    if old == new {
        return;
    }
    let knows = |r: &NetworkRepository| (r.commit.is_some(), r.read_ms.unwrap_or_default());
    if let Some(at) = network.repositories.iter().position(|r| r.id == old) {
        match network.repositories.iter().position(|r| r.id == new) {
            Some(other) => {
                let gone = network.repositories[at].clone();
                let kept = &mut network.repositories[other];
                let mut good = std::mem::take(&mut kept.good);
                good.extend(
                    gone.good.iter().filter(|g| !good.iter().any(|k| k.id == g.id)).cloned().collect::<Vec<_>>(),
                );
                if knows(&gone) > knows(kept) {
                    *kept = NetworkRepository { id: new.to_owned(), name: kept.name.clone(), ..gone };
                }
                kept.good = good;
                network.repositories.remove(at);
            }
            None => network.repositories[at].id = new.to_owned(),
        }
    }
    for link in &mut network.connections {
        let named = link.from == old || link.to.as_deref() == Some(old);
        if link.from == old {
            link.from = new.to_owned();
        }
        if link.to.as_deref() == Some(old) {
            link.to = Some(new.to_owned());
        }
        if named {
            finish(link);
        }
    }
    network.connections.retain(|l| l.to.as_ref() != Some(&l.from));
    in_order(&mut network.connections);
    for ch in network.changes.iter_mut().filter(|ch| ch.repository == old) {
        ch.repository = new.to_owned();
    }
}
