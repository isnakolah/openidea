//! Joins what one repository uses with what another one provides. Plain functions over readings: no
//! network, no files, no model.
//!
//! A connection is only drawn to a repository that has the other end, or that the code names by its
//! address. Where two would fit none is chosen, and both are named.

use super::githost::NamedRepository;
use super::rules::is_open;
use ide_factory::network::merge::link_id;
use ide_factory::repositories::{id_for, remote_key, without_credentials};
use ide_factory::{
    CodePlace, ConnectionKind, HOME, KnownBy, LinkMark, Neighbour, Reading, RepositoryId, RepositoryLink, Use, secrets,
};
use std::collections::{BTreeMap, BTreeSet};

/// More repositories than these are counted, not named.
const NAMED: usize = 5;

/// Words that say what an address is for, not whose it is: `PAYMENTS_BASE_URL`.
const OF_ADDRESSES: [&str; 12] =
    ["url", "uri", "base", "host", "hostname", "address", "endpoint", "http", "https", "port", "root", "path"];
/// Words many services have in their names: `payments-api`, `payments-svc`.
const OF_SERVICES: [&str; 12] =
    ["api", "service", "svc", "server", "app", "client", "web", "www", "gateway", "services", "options", "settings"];
/// Routes every service has.
const EVERYWHERE: [&str; 14] = [
    "api", "health", "healthz", "live", "livez", "ready", "readyz", "ping", "status", "version", "metrics", "swagger",
    "v1", "v2",
];
/// Names of settings, queues and databases that say nothing about whose they are.
const COMMON: [&str; 14] = [
    "default",
    "connection",
    "connections",
    "string",
    "strings",
    "logging",
    "level",
    "log",
    "queue",
    "topic",
    "events",
    "db",
    "database",
    "environment",
];

// ---------------------------------------------------------------------------------------------
// Names

/// `PaymentsClient`, `payments-client` and `PAYMENTS_CLIENT` are all `payments`, `client`.
fn words(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut word = String::new();
    let mut before = ' ';
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if !c.is_alphanumeric() {
            out.push(std::mem::take(&mut word));
        } else {
            let next_is_small = chars.peek().is_some_and(|n| n.is_lowercase());
            if c.is_uppercase() && (before.is_lowercase() || before.is_uppercase() && next_is_small) {
                out.push(std::mem::take(&mut word));
            }
            word.extend(c.to_lowercase());
        }
        before = c;
    }
    out.push(word);
    out.retain(|w| !w.is_empty());
    out
}

fn without(words: &[String], these: &[&str]) -> Vec<String> {
    words.iter().filter(|w| !these.contains(&w.as_str())).cloned().collect()
}

fn only(words: &[String], these: &[&str]) -> bool {
    words.iter().all(|w| these.contains(&w.as_str()))
}

/// The host of `https://payments.internal:8080/refunds`, `payments:8080` or `payments.internal`.
fn host_of(hint: &str) -> Option<String> {
    let (scheme, rest) = hint.split_once("://").map_or((false, hint), |(_, rest)| (true, rest));
    let place = rest.split(['/', '?', '#']).next()?;
    let place = place.rsplit_once('@').map_or(place, |(_, host)| host);
    let (host, port) = place.split_once(':').map_or((place, None), |(host, port)| (host, Some(port)));
    let port_like = port.is_none_or(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()));
    // Without a scheme `Acme.Contracts` is a package, not a host.
    let written = scheme || !host.chars().any(|c| c.is_ascii_uppercase());
    let plain = host.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_'));
    let address = host.chars().all(|c| c.is_ascii_digit() || c == '.');
    (written && port_like && plain && !address && !host.is_empty() && !host.eq_ignore_ascii_case("localhost"))
        .then(|| host.to_ascii_lowercase())
}

/// A package without its version: `Acme.Contracts 4.2`, `@acme/contracts@4.2`.
fn package(name: &str) -> String {
    let name = name.split_whitespace().next().unwrap_or_default();
    let name = match name.rfind('@') {
        Some(at) if at > 0 => &name[..at],
        _ => name,
    };
    name.to_lowercase().replace('_', "-")
}

// ---------------------------------------------------------------------------------------------
// Routes

#[derive(Debug, PartialEq)]
enum Part {
    Word(String),
    /// `{id}`, `:id`, `<int:id>`, `${id}`.
    Any,
    /// `{*rest}`: whatever follows.
    Rest,
    /// Put together in the code (`points-{…}`): it can't be said what it fits.
    Open(String),
}

#[derive(Debug, PartialEq)]
struct Route {
    method: Option<String>,
    parts: Vec<Part>,
}

/// How well a call fits a route; the larger the better.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Fit {
    whole: bool,
    words: usize,
}

fn route(name: &str) -> Route {
    let name = name.trim();
    let (method, path) = match name.split_once(' ') {
        Some((method, path)) if method.chars().all(|c| c.is_ascii_alphabetic()) => (Some(method), path.trim()),
        _ => (None, name),
    };
    let path = path.split_once("://").map_or(path, |(_, rest)| rest.find('/').map_or("", |at| &rest[at..]));
    let path = path.split(['?', '#']).next().unwrap_or_default();
    let part = |p: &str| {
        if p.starts_with("{*") || p == "**" {
            Part::Rest
        } else if p == "*" || p.starts_with([':', '[', '<']) || is_parameter(p) {
            Part::Any
        } else if p.contains(['{', '…']) {
            Part::Open(p.to_lowercase())
        } else {
            Part::Word(p.to_lowercase())
        }
    };
    Route {
        method: method.map(str::to_uppercase).filter(|m| m != "ANY" && m != "ALL"),
        parts: path.split('/').filter(|p| !p.is_empty()).map(part).collect(),
    }
}

/// `{id}` and `${id}`, and not `{id}.json`.
fn is_parameter(part: &str) -> bool {
    let inside = part.trim_start_matches('$').strip_prefix('{').and_then(|p| p.strip_suffix('}'));
    inside.is_some_and(|name| !name.contains(['{', '}', '…']))
}

/// Whether a call of `used` is answered at `given`. `named`: the code says whose address it calls, so
/// the address may hold the beginning of the path.
fn fits(used: &Route, given: &Route, named: bool) -> Option<Fit> {
    if used.method.is_some() && given.method.is_some() && used.method != given.method {
        return None;
    }
    if let Some(words) = same_parts(&used.parts, &given.parts) {
        return Some(Fit { whole: true, words });
    }
    let more = given.parts.len().checked_sub(used.parts.len()).filter(|n| *n > 0 && named && !used.parts.is_empty())?;
    let (start, end) = given.parts.split_at(more);
    if !start.iter().all(|p| matches!(p, Part::Word(_))) {
        return None;
    }
    // `/{id}` is the end of everything.
    same_parts(&used.parts, end).filter(|words| *words > 0).map(|words| Fit { whole: false, words })
}

/// How many words are the same, when all of it fits.
fn same_parts(used: &[Part], given: &[Part]) -> Option<usize> {
    let mut words = 0;
    let mut used = used.iter();
    for given in given {
        if *given == Part::Rest {
            return Some(words);
        }
        match (used.next()?, given) {
            (Part::Word(a), Part::Word(b)) if a == b => words += 1,
            (Part::Word(_) | Part::Any, Part::Any) => {}
            // What is put in there is not known: a fixed word is not a fit.
            _ => return None,
        }
    }
    used.next().is_none().then_some(words)
}

// ---------------------------------------------------------------------------------------------
// The repositories

struct Known<'a> {
    id: RepositoryId,
    name: String,
    words: Vec<String>,
    remote: Option<String>,
    key: Option<String>,
    access: bool,
    /// `None`: not read.
    reading: Option<&'a Reading>,
}

/// Everything that was read or is known by name, each once, home by its own id.
fn known<'a>(readings: &'a [Reading], named: &[NamedRepository]) -> Vec<Known<'a>> {
    let mut out: Vec<Known<'a>> = Vec::new();
    // The order they were read in changes nothing that is said.
    let mut readings: Vec<&'a Reading> = readings.iter().collect();
    readings.sort_by(|a, b| a.repository.cmp(&b.repository));
    for r in readings {
        if out.iter().any(|k| k.id == r.repository) {
            continue;
        }
        let read = r.trouble.is_none() || !r.commit.is_empty();
        out.push(Known {
            id: r.repository.clone(),
            name: r.repository.clone(),
            words: words(&r.repository),
            remote: None,
            key: None,
            access: true,
            reading: read.then_some(r),
        });
    }
    for n in named {
        let key = remote_key(&n.remote);
        if key.is_some() && out.iter().any(|k| k.key == key) {
            continue;
        }
        let id = match &n.known {
            Some(id) => id.clone(),
            None => {
                let plain = id_for(&n.name, std::iter::empty());
                // One that was read, and that nobody said the address of.
                let read = out.iter().any(|k| k.id == plain && k.key.is_none());
                let taken = out.iter().map(|k| k.id.as_str()).chain(named.iter().filter_map(|n| n.known.as_deref()));
                if read { plain } else { id_for(&n.name, taken) }
            }
        };
        let (name, remote) = (n.name.clone(), Some(n.remote.clone()).filter(|r| !r.is_empty()));
        match out.iter_mut().find(|k| k.id == id) {
            Some(k) => (k.words, k.name, k.remote, k.key, k.access) = (words(&name), name, remote, key, n.access),
            None => out.push(Known { id, words: words(&name), name, remote, key, access: n.access, reading: None }),
        }
    }
    out
}

/// What `Acme.Payments` and `Acme.Orders` begin with says nothing about either.
fn shared_start(all: &[Known<'_>]) -> BTreeSet<String> {
    let mut starts: BTreeMap<&String, usize> = BTreeMap::new();
    for k in all.iter().filter(|k| k.words.len() > 1) {
        *starts.entry(&k.words[0]).or_default() += 1;
    }
    starts.into_iter().filter(|(_, n)| *n > 1).map(|(word, _)| word.clone()).collect()
}

struct Names<'a> {
    all: &'a [Known<'a>],
    shared: BTreeSet<String>,
}

impl Names<'_> {
    /// Those whose name `text` is, the closest way of writing it first. More than one: it can't be told.
    fn by_words(&self, text: &[String]) -> BTreeSet<usize> {
        let address = without(text, &OF_ADDRESSES);
        let bare = without(&address, &OF_SERVICES);
        let own = |k: &Known<'_>| match k.words.split_first() {
            Some((first, rest)) if !rest.is_empty() && self.shared.contains(first) => rest.to_vec(),
            _ => k.words.clone(),
        };
        let pick = |same: &dyn Fn(&Known<'_>) -> bool| -> BTreeSet<usize> {
            self.all.iter().enumerate().filter(|(_, k)| same(k)).map(|(i, _)| i).collect()
        };
        let mut ways: Vec<BTreeSet<usize>> = Vec::new();
        for text in [text, &address[..]].into_iter().filter(|t| !t.is_empty()) {
            ways.push(pick(&|k| k.words == *text));
            ways.push(pick(&|k| own(k) == *text));
        }
        if !bare.is_empty() {
            ways.push(pick(&|k| without(&own(k), &OF_SERVICES) == bare));
        }
        ways.into_iter().find(|found| !found.is_empty()).unwrap_or_default()
    }

    /// Those an address, a host or the name of a setting leads to.
    fn by_hint(&self, hint: &str) -> BTreeSet<usize> {
        let hint = hint.trim();
        if let Some(key) = remote_key(hint)
            && let Some(at) = self.all.iter().position(|k| k.key.as_ref() == Some(&key))
        {
            return BTreeSet::from([at]);
        }
        let Some(host) = host_of(hint) else {
            // The rest of an address on this machine says nothing.
            return if hint.contains("://") { BTreeSet::new() } else { self.by_words(&words(hint)) };
        };
        // `api.payments.example.org`: the first part that is a name.
        let parts: Vec<Vec<String>> = host.split('.').map(words).collect();
        let first = parts.iter().find(|w| !only(w, &OF_SERVICES));
        first.map(|w| self.by_words(w)).unwrap_or_default()
    }
}

// ---------------------------------------------------------------------------------------------
// Joining

/// What a use was found to be.
struct Found {
    to: Option<usize>,
    gives: Option<CodePlace>,
    steps: Vec<String>,
}

struct Join<'a> {
    names: Names<'a>,
    /// The routes each repository answers, beside its [`Reading::provides`].
    routes: Vec<Vec<Option<Route>>>,
}

/// The connections between the repositories in `readings`, and to those in `named` that the code names.
/// All by the rules: the places are those of the readings.
pub fn join(readings: &[Reading], named: &[NamedRepository]) -> Vec<RepositoryLink> {
    counted(&known(readings, named)).into_iter().map(|(link, _)| link).collect()
}

/// One for each repository beside home that a connection leads to, with why it is proposed.
pub fn neighbours(readings: &[Reading], named: &[NamedRepository]) -> Vec<Neighbour> {
    let all = known(readings, named);
    let links = counted(&all);
    let leads = |k: &&Known<'_>| k.id != HOME && links.iter().any(|(l, _)| l.to.as_ref() == Some(&k.id));
    let neighbour = |k: &Known<'_>| Neighbour {
        id: k.id.clone(),
        name: k.name.clone(),
        remote: k.remote.clone(),
        access: k.access,
        why: why(&all, &links, &k.id),
    };
    all.iter().filter(leads).map(neighbour).collect()
}

/// What a repository calls without a word of what it is or whose: `GET …`, as a helper has it. Nobody
/// could do anything with it as a connection without an owner; the Architect may find out what is called.
pub fn nameless(reading: &Reading) -> Vec<RepositoryLink> {
    let open = |used: &Use| RepositoryLink {
        id: link_id(&reading.repository, None, used.kind, &used.name),
        from: reading.repository.clone(),
        to: None,
        kind: used.kind,
        name: used.name.clone(),
        mark: LinkMark::None,
        uses: Some(used.at.clone()),
        gives: None,
        by: KnownBy::Rules,
        steps: Vec::new(),
        unused: false,
    };
    reading.uses.iter().filter(|u| is_nameless(u)).map(open).collect()
}

fn is_nameless(used: &Use) -> bool {
    let says_nothing = |part: &Part| match part {
        Part::Word(_) => false,
        Part::Open(text) => !text.chars().any(char::is_alphanumeric),
        Part::Any | Part::Rest => true,
    };
    used.kind == ConnectionKind::Endpoint
        && used.hints.is_empty()
        && is_open(&used.name)
        && route(&used.name).parts.iter().all(says_nothing)
}

fn why(all: &[Known<'_>], links: &[(RepositoryLink, usize)], id: &str) -> Option<String> {
    let to_it = || links.iter().filter(move |(l, _)| l.to.as_deref() == Some(id));
    let of_home = |kind: ConnectionKind| to_it().filter(move |(l, _)| l.from == HOME && l.kind == kind);
    let calls: usize = of_home(ConnectionKind::Endpoint).map(|(_, places)| places).sum();
    let has = |kind| of_home(kind).next().is_some();
    if calls > 0 {
        return Some(if calls == 1 { "Called in 1 place".into() } else { format!("Called in {calls} places") });
    }
    for (kind, text) in [
        (ConnectionKind::Pipeline, "Named in the pipeline"),
        (ConnectionKind::Package, "Its package is used"),
        (ConnectionKind::Event, "Its events are used"),
        (ConnectionKind::Queue, "Its queues are used"),
        (ConnectionKind::Setting, "Its settings are used"),
        (ConnectionKind::Database, "Its database is used"),
    ] {
        if has(kind) {
            return Some(text.into());
        }
    }
    let from = to_it().next().map(|(l, _)| l.from.as_str())?;
    all.iter().find(|k| k.id == from).map(|k| format!("Connected with {}", k.name))
}

/// Each connection once, with the number of places it is used in.
fn counted(all: &[Known<'_>]) -> Vec<(RepositoryLink, usize)> {
    let routes = |k: &Known<'_>| -> Vec<Option<Route>> {
        let provides = k.reading.map(|r| r.provides.as_slice()).unwrap_or_default();
        provides.iter().map(|p| (p.kind == ConnectionKind::Endpoint).then(|| route(&p.name))).collect()
    };
    let join = Join { routes: all.iter().map(routes).collect(), names: Names { all, shared: shared_start(all) } };
    // One name may be used of two repositories: every service has a `GET /health`.
    let mut out: BTreeMap<(RepositoryId, ConnectionKind, String), Vec<(RepositoryLink, usize)>> = BTreeMap::new();
    for (from, k) in all.iter().enumerate() {
        let mut uses: Vec<&Use> = k.reading.iter().flat_map(|r| &r.uses).collect();
        uses.sort_by(|a, b| (&a.at.path, a.at.line).cmp(&(&b.at.path, b.at.line)));
        for used in uses {
            let Some(found) = join.other_end(from, used) else { continue };
            let link = link(k, used, found, all);
            let same = out.entry((k.id.clone(), used.kind, shape(used))).or_default();
            match same.iter_mut().find(|(l, _)| l.to == link.to) {
                None => same.push((link, 1)),
                Some((known, places)) => {
                    *places += 1;
                    if sure(&link) > sure(known) {
                        *known = link;
                    }
                }
            }
        }
    }
    for same in out.values_mut() {
        let Some(at) = same.iter().position(|(l, _)| l.to.is_none()).filter(|_| same.len() > 1) else { continue };
        // Another place says whose it is.
        let (_, places) = same.remove(at);
        if let [(_, known)] = &mut same[..] {
            *known += places;
        }
    }
    out.into_values().flatten().collect()
}

/// What makes two uses the same: `GET /refunds/{id}` and `get /refunds/:refund` are.
fn shape(used: &Use) -> String {
    if used.kind != ConnectionKind::Endpoint {
        return used.name.clone();
    }
    let Route { method, parts } = route(&used.name);
    let parts = parts.iter().map(|p| match p {
        Part::Word(word) => word.as_str(),
        Part::Any => "{}",
        Part::Rest => "{*}",
        Part::Open(open) => open.as_str(),
    });
    format!("{} /{}", method.unwrap_or_default(), parts.collect::<Vec<_>>().join("/"))
}

fn sure(link: &RepositoryLink) -> u8 {
    match link.mark {
        LinkMark::Both | LinkMark::You => 2,
        LinkMark::Half => 1,
        LinkMark::None => 0,
    }
}

fn link(from: &Known<'_>, used: &Use, found: Found, all: &[Known<'_>]) -> RepositoryLink {
    let to = found.to.map(|i| all[i].id.clone());
    let seen = |at: &CodePlace| !at.digest.is_empty();
    let mark = match &to {
        None => LinkMark::None,
        Some(_) if seen(&used.at) && found.gives.as_ref().is_some_and(seen) => LinkMark::Both,
        Some(_) => LinkMark::Half,
    };
    RepositoryLink {
        id: link_id(&from.id, to.as_deref(), used.kind, &used.name),
        from: from.id.clone(),
        to,
        kind: used.kind,
        name: used.name.clone(),
        mark,
        uses: Some(used.at.clone()),
        gives: found.gives,
        by: KnownBy::Rules,
        steps: found.steps,
        unused: false,
    }
}

impl Join<'_> {
    /// `None` when it is no connection: the repository has it itself, or it is something of nobody here,
    /// as most packages and settings are.
    fn other_end(&self, from: usize, used: &Use) -> Option<Found> {
        if is_nameless(used) {
            return None;
        }
        let all = self.names.all;
        let (mut named, hints) = self.named_by(used);
        // Its own name near the call, beside another one, is no reason to think it calls itself.
        if named.remove(&from) && named.is_empty() {
            return None;
        }
        let certain = (named.len() == 1).then(|| named.iter().next().copied()).flatten();
        let mut fitting: BTreeMap<usize, (Fit, Option<CodePlace>)> = BTreeMap::new();
        for at in 0..all.len() {
            if let Some(best) = self.provided(at, used, named.contains(&at)) {
                fitting.insert(at, best);
            }
        }
        if fitting.contains_key(&from) && named.is_empty() {
            return None;
        }
        fitting.remove(&from);

        let name = |i: usize| all[i].name.clone();
        let says = |i: usize| {
            let of_it = hints.iter().filter(|(names, _)| names.contains(&i));
            let hint = of_it.min_by_key(|(names, _)| names.len());
            hint.map(|(_, h)| format!("`{}` leads to {}.", shown(h), name(i)))
        };
        if let Some(to) = certain {
            let mut steps: Vec<String> = says(to).into_iter().collect();
            let gives = match fitting.remove(&to) {
                Some((fit, gives)) => {
                    steps.push(same_at_both(used, fit).into());
                    gives
                }
                // A package of the same name from outside.
                None if used.kind == ConnectionKind::Package && all[to].reading.is_some() => return None,
                None => {
                    if used.kind == ConnectionKind::Package {
                        steps.push(format!("The package is named like {}.", name(to)));
                    }
                    steps.push(not_seen(&all[to]));
                    None
                }
            };
            return Some(Found { to: Some(to), gives, steps });
        }
        // The code names two or more: only one of them can be it.
        if !named.is_empty() {
            fitting.retain(|i, _| named.contains(i));
        } else if fitting.len() > 1 {
            let near = self.near(used);
            if fitting.keys().filter(|i| near.contains(i)).count() == 1 {
                fitting.retain(|i, _| near.contains(i));
            }
        }
        if named.is_empty() && too_common(used) {
            fitting.clear();
        }
        let mut left = fitting.into_iter();
        match (left.next(), left.next()) {
            (Some((to, (fit, gives))), None) => {
                Some(Found { to: Some(to), gives, steps: vec![same_at_both(used, fit).into()] })
            }
            (Some((a, _)), Some((b, _))) => {
                let names: Vec<String> = [a, b].into_iter().chain(left.map(|(i, _)| i)).map(name).collect();
                Some(Found {
                    to: None,
                    gives: None,
                    steps: vec![format!("More than one has it: {}", names.join(", "))],
                })
            }
            _ if named.len() > 1 => {
                let names: Vec<String> = named.iter().map(|i| name(*i)).collect();
                Some(Found { to: None, gives: None, steps: vec![format!("It may be in {}.", names.join(", "))] })
            }
            _ if is_owned(used.kind) => Some(Found { to: None, gives: None, steps: self.not_found(from) }),
            _ => None,
        }
    }

    /// The repositories the code says it is in, and what says it. A setting or an event is named after
    /// what it is about, so its own words prove nothing.
    fn named_by(&self, used: &Use) -> (BTreeSet<usize>, Vec<(BTreeSet<usize>, String)>) {
        let mut hints: Vec<&str> = Vec::new();
        match used.kind {
            ConnectionKind::Endpoint => {
                hints.extend(used.name.split_whitespace().filter(|w| w.contains("://")));
                hints.extend(used.hints.iter().map(String::as_str).filter(|h| !self.is_package(h)));
            }
            // `shop/infra-config` is a project and its repository.
            ConnectionKind::Pipeline => hints.extend(used.hints.iter().map(|h| match h.rsplit_once('/') {
                Some((_, last)) if remote_key(h).is_none() => last,
                _ => h.as_str(),
            })),
            ConnectionKind::Package => return (self.named_like_package(&used.name), Vec::new()),
            ConnectionKind::Event | ConnectionKind::Queue | ConnectionKind::Setting | ConnectionKind::Database => {}
        }
        let found = hints.into_iter().map(|hint| (self.names.by_hint(hint), hint.trim().to_owned()));
        let found: Vec<(BTreeSet<usize>, String)> = found.filter(|(names, _)| !names.is_empty()).collect();
        // Those that say most count. Two of them may disagree.
        let least = found.iter().map(|(names, _)| names.len()).min().unwrap_or(0);
        let all = found.iter().filter(|(names, _)| names.len() == least).flat_map(|(names, _)| names).copied();
        (all.collect(), found)
    }

    /// Those a package seems to come from: `@acme/shared-contracts` and `Acme.Shared.Contracts` are of
    /// `shared-contracts`. One plain word is what packages of the whole world are called.
    fn named_like_package(&self, name: &str) -> BTreeSet<usize> {
        // `package` makes its letters small, and the words of `SharedContracts` are lost in that.
        let name = name.split_whitespace().next().unwrap_or_default();
        let scoped = name.starts_with('@');
        let own = name.trim_start_matches('@').split('@').next().unwrap_or_default();
        let own = words(own.rsplit('/').next().unwrap_or_default());
        let like =
            |k: &Known<'_>| k.words == own && (scoped || own.len() > 1) || k.words.len() > 1 && own.ends_with(&k.words);
        self.names.all.iter().enumerate().filter(|(_, k)| like(k)).map(|(i, _)| i).collect()
    }

    /// Whose names or packages are written near it. It helps to choose, and proves nothing alone.
    fn near(&self, used: &Use) -> BTreeSet<usize> {
        let mut out = BTreeSet::new();
        for hint in &used.hints {
            out.extend(self.names.by_hint(hint));
            let wanted = package(hint);
            let has = |k: &Known<'_>| {
                let mut provides = k.reading.iter().flat_map(|r| &r.provides);
                provides.any(|p| p.kind == ConnectionKind::Package && package(&p.name) == wanted)
            };
            out.extend(self.names.all.iter().enumerate().filter(|(_, k)| has(k)).map(|(i, _)| i));
        }
        out
    }

    fn is_package(&self, hint: &str) -> bool {
        let wanted = package(hint);
        let mut provides = self.names.all.iter().filter_map(|k| k.reading).flat_map(|r| &r.provides);
        provides.any(|p| p.kind == ConnectionKind::Package && package(&p.name) == wanted)
    }

    /// The best of what the repository provides for this use.
    fn provided(&self, at: usize, used: &Use, named: bool) -> Option<(Fit, Option<CodePlace>)> {
        let reading = self.names.all[at].reading?;
        let wanted = (used.kind == ConnectionKind::Endpoint).then(|| route(&used.name));
        let mut best: Option<(Fit, Option<CodePlace>)> = None;
        for (given, given_route) in reading.provides.iter().zip(&self.routes[at]) {
            if given.kind != used.kind {
                continue;
            }
            let fit = match (&wanted, given_route) {
                (Some(wanted), Some(given)) => fits(wanted, given, named),
                _ => same_name(used.kind, &used.name, &given.name),
            };
            let Some(fit) = fit else { continue };
            // Of two that fit alike the one with a line.
            let better = |(known, place): &(Fit, Option<CodePlace>)| {
                fit > *known || fit == *known && place.is_none() && given.at.is_some()
            };
            if best.as_ref().is_none_or(better) {
                best = Some((fit, given.at.clone()));
            }
        }
        best
    }

    /// Nobody was found. What could not be looked at is said, so that it does not read as "there is none".
    fn not_found(&self, from: usize) -> Vec<String> {
        let others = || self.names.all.iter().enumerate().filter(move |(i, _)| *i != from).map(|(_, k)| k);
        let mut out = Vec::new();
        let mut say = |which: Vec<&str>, few: &str, many: &str| match which.len() {
            0 => {}
            n if n > NAMED => out.push(many.replace("{n}", &n.to_string())),
            _ => out.push(few.replace("{names}", &which.join(", "))),
        };
        let shut = others().filter(|k| !k.access).map(|k| k.name.as_str()).collect();
        say(shut, "It may be in {names}, where you have no access.", "You have no access to {n} repositories.");
        let unread = others().filter(|k| k.access && k.reading.is_none()).map(|k| k.name.as_str()).collect();
        say(unread, "It may be in {names}, not read yet.", "{n} repositories are not read yet.");
        out
    }
}

/// The kinds somebody has to have the other end of. A package or a setting nobody here has is from
/// outside.
fn is_owned(kind: ConnectionKind) -> bool {
    matches!(kind, ConnectionKind::Endpoint | ConnectionKind::Event | ConnectionKind::Queue | ConnectionKind::Pipeline)
}

/// A hint as it is told: an address without a sign-in and without what follows its `?`.
fn shown(hint: &str) -> String {
    let plain = without_credentials(hint);
    secrets::mask(plain.split(['?', '#']).next().unwrap_or_default())
}

fn same_name(kind: ConnectionKind, used: &str, given: &str) -> Option<Fit> {
    // What is put together in the code may be anything.
    if is_open(used) || is_open(given) {
        return None;
    }
    let same = match kind {
        ConnectionKind::Package => package(used) == package(given),
        ConnectionKind::Event => event(used) == event(given),
        // The file may be written with more or less of its folder.
        ConnectionKind::Pipeline => {
            let file =
                |name: &str| name.split('@').next().unwrap_or_default().trim_start_matches(['.', '/']).to_lowercase();
            let (a, b) = (file(used), file(given));
            a == b || a.ends_with(&format!("/{b}")) || b.ends_with(&format!("/{a}"))
        }
        _ => words(used) == words(given),
    };
    let named = !used.trim().is_empty() && !given.trim().is_empty();
    (same && named).then_some(Fit { whole: true, words: 1 })
}

/// `Acme.Contracts.OrderPlaced`, `OrderPlacedEvent` and `order-placed` are one event.
fn event(name: &str) -> Vec<String> {
    let last = name.trim().rsplit(['.', ':', '/']).next().unwrap_or_default();
    let mut out = words(last);
    if out.len() > 1 && out.last().is_some_and(|w| w == "event") {
        out.pop();
    }
    out
}

/// Every service could have it, so having it proves nothing.
fn too_common(used: &Use) -> bool {
    match used.kind {
        ConnectionKind::Endpoint => {
            route(&used.name).parts.iter().all(|p| !matches!(p, Part::Word(w) if !EVERYWHERE.contains(&w.as_str())))
        }
        ConnectionKind::Setting | ConnectionKind::Database | ConnectionKind::Queue => only(&words(&used.name), &COMMON),
        // Every repository has an `azure-pipelines.yml`.
        ConnectionKind::Pipeline => true,
        ConnectionKind::Event | ConnectionKind::Package => false,
    }
}

fn same_at_both(used: &Use, fit: Fit) -> &'static str {
    match used.kind {
        ConnectionKind::Endpoint if !fit.whole => "The path ends the same at both ends. The address has the rest.",
        ConnectionKind::Endpoint if route(&used.name).method.is_none() => "The path is the same at both ends.",
        ConnectionKind::Endpoint => "The path and the method are the same at both ends.",
        _ => "The name is the same at both ends.",
    }
}

fn not_seen(there: &Known<'_>) -> String {
    let name = &there.name;
    if !there.access {
        format!("You have no access to {name}.")
    } else if there.reading.is_none() {
        format!("{name} is not read yet.")
    } else {
        format!("It was not seen in {name}.")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_factory::Provided;

    fn place(path: &str, line: u32) -> CodePlace {
        CodePlace { path: path.into(), line, commit: "4e1c09b".into(), digest: "00112233aabbccdd".into() }
    }

    fn reading(id: &str) -> Reading {
        Reading {
            repository: id.into(),
            commit: "4e1c09b".into(),
            what: None,
            owner: None,
            built_with: vec![],
            provides: vec![],
            uses: vec![],
            places: vec![],
            cost_usd: 0.0,
            trouble: None,
        }
    }

    fn uses(mut r: Reading, kind: ConnectionKind, name: &str, hints: &[&str]) -> Reading {
        let at = place("src/Client.cs", 10 + r.uses.len() as u32);
        r.uses.push(Use { kind, name: name.into(), at, hints: hints.iter().map(|h| (*h).into()).collect() });
        r
    }

    fn gives(mut r: Reading, kind: ConnectionKind, name: &str) -> Reading {
        let at = Some(place("src/Controller.cs", 40 + r.provides.len() as u32));
        r.provides.push(Provided { kind, name: name.into(), at });
        r
    }

    fn named(name: &str, access: bool) -> NamedRepository {
        let known = (name == "orders").then(|| HOME.to_owned());
        NamedRepository {
            name: name.into(),
            remote: format!("https://dev.azure.com/acme/shop/_git/{name}"),
            access,
            known,
        }
    }

    use ConnectionKind::{Database, Endpoint, Event, Package, Pipeline, Queue, Setting};

    fn one(readings: &[Reading], all: &[NamedRepository]) -> RepositoryLink {
        let links = join(readings, all);
        assert_eq!(links.len(), 1, "{links:?}");
        links.into_iter().next().unwrap()
    }

    #[test]
    fn a_route_is_known_by_its_shape() {
        for (used, given, fit) in [
            ("GET /refunds/{id}", "GET /refunds/{refundId}", true),
            ("GET /refunds/{id}", "get /Refunds/:id/", true),
            ("GET refunds/42?full=1", "GET /refunds/<int:id>", true),
            ("/refunds/${id}", "GET /refunds/{id}", true),
            ("GET https://payments/refunds/1", "GET /refunds/{id}", true),
            ("GET /files/a/b", "GET /files/{*path}", true),
            ("GET /refunds/{id}", "POST /refunds/{id}", false),
            ("GET /refunds/{id}", "GET /refunds", false),
            ("GET /refunds", "GET /refunds/{id}", false),
            // The variable may be anything.
            ("GET /refunds/{id}", "GET /refunds/open", false),
            ("GET /refunds", "GET /api/refunds", false),
            // Put together in the code.
            ("GET /points/{…}", "GET /points/{id}", false),
            ("GET /points-{kind}/1", "GET /{any}/1", false),
        ] {
            assert_eq!(fits(&route(used), &route(given), false).is_some(), fit, "{used} at {given}");
        }
        // Only when the code says whose address it is.
        assert_eq!(
            fits(&route("GET /refunds"), &route("GET /api/refunds"), true),
            Some(Fit { whole: false, words: 1 })
        );
        assert_eq!(fits(&route("GET /{id}"), &route("GET /refunds/{id}"), true), None);
    }

    #[test]
    fn both_ends_are_joined_by_the_shape_of_the_route() {
        let orders = uses(reading(HOME), Endpoint, "GET /refunds/{id}", &[]);
        let payments =
            gives(gives(reading("payments"), Endpoint, "POST /refunds"), Endpoint, "GET /refunds/{refundId}");
        let link = one(&[orders, payments], &[]);
        assert_eq!((link.from.as_str(), link.to.as_deref(), link.mark), (HOME, Some("payments"), LinkMark::Both));
        assert_eq!((link.uses.unwrap().line, link.gives.unwrap().line), (10, 41));
        assert_eq!(link.id, link_id(HOME, Some("payments"), Endpoint, "GET /refunds/{id}"));
        assert_eq!(
            (link.by, link.steps),
            (KnownBy::Rules, vec!["The path and the method are the same at both ends.".to_owned()])
        );
    }

    #[test]
    fn both_needs_a_line_at_both_ends() {
        let orders = uses(reading(HOME), Endpoint, "POST /refunds", &["http://payments:8080"]);
        let whole = gives(reading("payments"), Endpoint, "POST /refunds");
        let mark = |orders: &Reading, payments: &Reading| one(&[orders.clone(), payments.clone()], &[]).mark;
        assert_eq!(mark(&orders, &whole), LinkMark::Both);
        let mut no_line = whole.clone();
        no_line.provides[0].at = None;
        assert_eq!(mark(&orders, &no_line), LinkMark::Half);
        let mut not_seen = whole.clone();
        not_seen.provides[0].at.as_mut().unwrap().digest.clear();
        assert_eq!(mark(&orders, &not_seen), LinkMark::Half);
        let mut unsure = orders.clone();
        unsure.uses[0].at.digest.clear();
        assert_eq!(mark(&unsure, &whole), LinkMark::Half);
        assert_eq!(mark(&orders, &reading("payments")), LinkMark::Half);
    }

    #[test]
    fn a_host_or_a_setting_says_whose_it_is() {
        let all = ["orders", "payments", "customer-data"].map(|n| named(n, true));
        let names = known(&[], &all);
        let names = Names { shared: shared_start(&names), all: &names };
        for (hint, to) in [
            ("http://payments", Some(1)),
            ("https://payments.internal:8443/api", Some(1)),
            ("payments:8080", Some(1)),
            ("payments-api", Some(1)),
            ("api.payments.example.org", Some(1)),
            ("Payments:BaseUrl", Some(1)),
            ("PAYMENTS_API_URL", Some(1)),
            ("PaymentsClient", Some(1)),
            ("CustomerData__BaseUrl", Some(2)),
            ("https://dev.azure.com/acme/shop/_git/customer-data", Some(2)),
            ("git@ssh.dev.azure.com:v3/acme/shop/payments", Some(1)),
            ("http://localhost:5000", None),
            ("http://10.0.0.4/payments", None),
            ("Maps:BaseUrl", None),
            ("https://maps.example.org", None),
            ("BASE_URL", None),
            ("", None),
        ] {
            assert_eq!(names.by_hint(hint).into_iter().next(), to, "{hint}");
        }
    }

    #[test]
    fn what_all_names_begin_with_is_left_out() {
        let all = ["Acme.Orders.Api", "Acme.Payments.Api", "Acme.Notify"].map(|n| named(n, true));
        let names = known(&[], &all);
        let names = Names { shared: shared_start(&names), all: &names };
        assert_eq!(names.by_hint("http://payments"), BTreeSet::from([1]));
        assert_eq!(names.by_hint("Notify:Url"), BTreeSet::from([2]));
        assert!(names.by_hint("http://acme").is_empty());
    }

    #[test]
    fn the_host_wins_over_a_route_somebody_else_has() {
        let orders = uses(reading(HOME), Endpoint, "GET /points/{id}", &["http://loyalty"]);
        let menu = gives(reading("menu"), Endpoint, "GET /points/{id}");
        let link = one(&[orders, reading("loyalty"), menu], &[]);
        assert_eq!((link.to.as_deref(), link.mark), (Some("loyalty"), LinkMark::Half));
        assert_eq!(link.steps, ["`http://loyalty` leads to loyalty.", "It was not seen in loyalty."]);
    }

    #[test]
    fn of_two_that_fit_none_is_chosen_and_both_are_named() {
        let route = "GET /menu/{id}";
        let readings = |hints: &[&str]| {
            [
                uses(reading(HOME), Endpoint, route, hints),
                gives(reading("menu"), Endpoint, route),
                gives(reading("kitchen-screen"), Endpoint, route),
            ]
        };
        let link = one(&readings(&[]), &[]);
        assert_eq!((link.to, link.gives, link.mark), (None, None, LinkMark::None));
        assert_eq!(link.steps, ["More than one has it: kitchen-screen, menu"]);
        // A name in the code settles it.
        let link = one(&readings(&["Menu:BaseUrl"]), &[]);
        assert_eq!((link.to.as_deref(), link.mark), (Some("menu"), LinkMark::Both));
    }

    #[test]
    fn two_addresses_that_disagree_choose_nobody() {
        let orders = uses(reading(HOME), Endpoint, "GET /points/{id}", &["http://loyalty", "http://menu"]);
        let link = one(&[orders, reading("loyalty"), reading("menu")], &[]);
        assert_eq!((link.to, link.steps), (None, vec!["It may be in loyalty, menu.".to_owned()]));
        // One of them again is no majority.
        let hints = ["http://loyalty", "http://menu", "http://loyalty/points"];
        let orders = uses(reading(HOME), Endpoint, "GET /points/{id}", &hints);
        assert_eq!(one(&[orders, reading("loyalty"), reading("menu")], &[]).to, None);
    }

    #[test]
    fn a_route_everybody_has_joins_nobody() {
        for name in ["GET /health", "GET /", "GET /{id}", "GET /api/v1/status"] {
            let orders = uses(reading(HOME), Endpoint, name, &[]);
            let link = one(&[orders, gives(reading("payments"), Endpoint, name)], &[]);
            assert_eq!(link.to, None, "{name}");
            let orders = uses(reading(HOME), Endpoint, name, &["http://payments"]);
            let link = one(&[orders, gives(reading("payments"), Endpoint, name)], &[]);
            assert_eq!(link.to.as_deref(), Some("payments"), "{name}");
        }
    }

    #[test]
    fn events_queues_and_packages_are_joined_by_name() {
        for (kind, used, given) in [
            (Event, "OrderPlaced", "Acme.Contracts.OrderPlaced"),
            (Event, "order-placed", "OrderPlacedEvent"),
            (Queue, "orders-events", "orders-events"),
            (Package, "Acme.Contracts 4.2", "Acme.Contracts"),
            (Package, "@acme/contracts@4.2.0", "@acme/contracts"),
            (Setting, "Payments:BaseUrl", "Payments__BaseUrl"),
            (Database, "guests", "guests"),
        ] {
            let kitchen = uses(reading("kitchen-screen"), kind, used, &[]);
            let link = one(&[kitchen, gives(reading(HOME), kind, given)], &[]);
            assert_eq!((link.to.as_deref(), link.mark), (Some(HOME), LinkMark::Both), "{used}");
            assert_eq!(link.steps, ["The name is the same at both ends."]);
        }
        // Another kind with the same name is another thing.
        let link =
            one(&[uses(reading(HOME), Event, "invoices", &[]), gives(reading("notify"), Queue, "invoices")], &[]);
        assert_eq!(link.to, None);
    }

    #[test]
    fn a_package_near_it_only_helps_to_choose() {
        let contracts = gives(gives(reading("contracts"), Package, "Acme.Contracts"), Event, "OrderPlaced");
        let orders = gives(reading(HOME), Event, "OrderPlaced");
        let kitchen = |hints: &[&str]| uses(reading("kitchen-screen"), Event, "OrderPlaced", hints);
        assert_eq!(one(&[kitchen(&[]), contracts.clone(), orders.clone()], &[]).to, None);
        assert_eq!(one(&[kitchen(&["Acme.Contracts"]), contracts, orders], &[]).to.as_deref(), Some("contracts"));
        // It is no address: a call beside it does not go there.
        let contracts = gives(reading("contracts"), Package, "Acme.Contracts");
        let caller = uses(reading(HOME), Endpoint, "POST /refunds", &["Acme.Contracts"]);
        let payments = gives(reading("payments"), Endpoint, "POST /refunds");
        assert_eq!(one(&[caller, contracts, payments], &[]).to.as_deref(), Some("payments"));
    }

    #[test]
    fn a_package_or_setting_of_nobody_here_is_no_connection() {
        let mut orders = uses(reading(HOME), Package, "Serilog 4.0", &[]);
        orders = uses(orders, Setting, "Logging:Level", &[]);
        orders = uses(orders, Database, "Default", &[]);
        assert!(join(&[orders, reading("payments")], &[]).is_empty());
    }

    #[test]
    fn what_a_repository_has_itself_is_no_connection() {
        let orders = gives(uses(reading(HOME), Endpoint, "GET /orders/{id}", &[]), Endpoint, "GET /orders/{id}");
        let archive = gives(reading("archive"), Endpoint, "GET /orders/{id}");
        assert!(join(&[orders.clone(), archive], &[]).is_empty());
        let own = uses(reading(HOME), Endpoint, "GET /orders/{id}", &["http://orders"]);
        assert!(join(&[own], &[named("orders", true)]).is_empty());
        // Named as somebody else's, it is theirs.
        let mut elsewhere = orders;
        elsewhere.uses[0].hints.push("http://archive".into());
        let link = one(&[elsewhere, reading("archive")], &[]);
        assert_eq!((link.to.as_deref(), link.mark), (Some("archive"), LinkMark::Half));
    }

    #[test]
    fn home_is_found_by_its_name() {
        let payments = uses(reading("payments"), Endpoint, "GET /orders/{id}", &["Orders:BaseUrl"]);
        let link = one(&[reading(HOME), payments], &[named("orders", true)]);
        assert_eq!(link.to.as_deref(), Some(HOME));
        assert!(neighbours(&[reading(HOME)], &[named("orders", true)]).is_empty());
    }

    #[test]
    fn no_access_is_said_and_is_not_no_owner() {
        let orders = uses(reading(HOME), Endpoint, "GET /customers/{id}", &["CustomerData:BaseUrl"]);
        let all = [named("orders", true), named("customer-data", false)];
        let link = one(std::slice::from_ref(&orders), &all);
        assert_eq!((link.to.as_deref(), link.mark), (Some("customer-data"), LinkMark::Half));
        assert_eq!(
            link.steps,
            ["`CustomerData:BaseUrl` leads to customer-data.", "You have no access to customer-data."]
        );
        let found = neighbours(&[orders], &all);
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].id.as_str(), found[0].access), ("customer-data", false));

        // Without an address it may still be there.
        let orders = uses(reading(HOME), Queue, "invoices", &[]);
        let link = one(&[orders], &[named("orders", true), named("customer-data", false), named("menu", true)]);
        assert_eq!((link.to, link.mark), (None, LinkMark::None));
        assert_eq!(
            link.steps,
            ["It may be in customer-data, where you have no access.", "It may be in menu, not read yet."]
        );
    }

    #[test]
    fn many_that_were_not_read_are_counted() {
        let all: Vec<_> = (0..7).map(|i| named(&format!("shop-{i}"), true)).collect();
        let link = one(&[uses(reading(HOME), Queue, "invoices", &[])], &all);
        assert_eq!(link.steps, ["7 repositories are not read yet."]);
    }

    #[test]
    fn a_failed_reading_proves_nothing() {
        let mut payments = reading("payments");
        (payments.commit, payments.trouble) = (String::new(), Some("It could not be read.".into()));
        let orders = uses(reading(HOME), Endpoint, "POST /refunds", &["http://payments"]);
        assert_eq!(one(&[orders, payments], &[]).steps[1], "payments is not read yet.");
    }

    #[test]
    fn a_pipeline_is_joined_by_the_repository_it_names() {
        let address = "https://dev.azure.com/acme/shop/_git/infra-config";
        let orders = uses(reading(HOME), Pipeline, "templates/build.yml@infra", &[address]);
        let infra = gives(reading("infra-config"), Pipeline, "templates/build.yml");
        let all = [named("infra-config", true)];
        assert_eq!(one(&[orders.clone(), infra.clone()], &all).mark, LinkMark::Both);
        assert_eq!(neighbours(std::slice::from_ref(&orders), &all)[0].why.as_deref(), Some("Named in the pipeline"));
        let unnamed = uses(reading(HOME), Pipeline, "templates/build.yml", &[]);
        assert_eq!(one(&[unnamed, infra], &all).to, None);
    }

    #[test]
    fn several_places_are_one_connection() {
        let mut orders = uses(reading(HOME), Endpoint, "POST /refunds", &[]);
        for hints in [&["http://payments"][..], &[]] {
            orders = uses(orders, Endpoint, "POST /refunds", hints);
        }
        let all = [named("payments", true)];
        let link = one(std::slice::from_ref(&orders), &all);
        assert_eq!((link.to.as_deref(), link.uses.unwrap().line), (Some("payments"), 11));
        let found = neighbours(std::slice::from_ref(&orders), &all);
        assert_eq!(found[0].why.as_deref(), Some("Called in 3 places"));
        assert_eq!(found[0].remote.as_deref(), Some("https://dev.azure.com/acme/shop/_git/payments"));
    }

    #[test]
    fn one_route_of_two_repositories_is_two_connections() {
        let mut orders = reading(HOME);
        for hint in ["http://payments", "http://loyalty", "http://payments"] {
            orders = uses(orders, Endpoint, "GET /health", &[hint]);
        }
        let all = [named("payments", true), named("loyalty", true)];
        let mut to: Vec<_> = join(&[orders.clone()], &all).into_iter().map(|l| l.to.unwrap()).collect();
        to.sort();
        assert_eq!(to, ["loyalty", "payments"]);
        let found = neighbours(&[orders], &all);
        assert_eq!(found.iter().find(|n| n.id == "payments").unwrap().why.as_deref(), Some("Called in 2 places"));
    }

    #[test]
    fn a_parameter_may_have_another_name_in_each_place() {
        let orders = uses(reading(HOME), Endpoint, "GET /refunds/{id}", &[]);
        let orders = uses(orders, Endpoint, "GET /refunds/{refundId}", &[]);
        let payments = gives(reading("payments"), Endpoint, "GET /refunds/{id}");
        assert_eq!(one(&[orders, payments], &[]).name, "GET /refunds/{id}");
    }

    #[test]
    fn a_package_leads_to_the_repository_it_is_named_after() {
        let all = ["orders", "shared-contracts", "notify"].map(|n| named(n, true));
        for name in ["@acme/shared-contracts@4.2.0", "Acme.Shared.Contracts 4.2", "SharedContracts", "@acme/notify"] {
            let link = one(&[uses(reading(HOME), Package, name, &[])], &all);
            assert_eq!(link.mark, LinkMark::Half, "{name}");
            assert!(link.steps[0].starts_with("The package is named like "), "{name}");
        }
        // One of the whole world with the name of a repository.
        assert!(join(&[uses(reading(HOME), Package, "notify 6.1", &[])], &all).is_empty());
        // It was read, and has no such package.
        let orders = uses(reading(HOME), Package, "@acme/notify", &[]);
        assert!(join(&[orders, reading("notify")], &all).is_empty());
    }

    #[test]
    fn its_own_name_beside_another_one_hides_nothing() {
        let orders = uses(reading(HOME), Endpoint, "POST /refunds", &["OrdersClient", "http://payments"]);
        let link = one(&[orders], &[named("orders", true), named("payments", true)]);
        assert_eq!(link.to.as_deref(), Some("payments"));
        assert_eq!(link.steps[0], "`http://payments` leads to payments.");
    }

    #[test]
    fn a_pipeline_names_a_project_and_its_repository() {
        let orders = uses(reading(HOME), Pipeline, "build.yml@templates", &["shop/infra-config"]);
        let link = one(&[orders], &[named("shop", true), named("infra-config", true)]);
        assert_eq!(link.to.as_deref(), Some("infra-config"));
    }

    #[test]
    fn a_call_that_says_nothing_is_only_an_open_end() {
        for name in ["GET …", "GET /…/{id}", "…"] {
            let orders = uses(reading(HOME), Endpoint, name, &[]);
            assert!(join(std::slice::from_ref(&orders), &[]).is_empty(), "{name}");
            let open = nameless(&orders);
            assert_eq!((open.len(), open[0].name.as_str(), open[0].mark), (1, name, LinkMark::None));
            assert_eq!(open[0].uses, Some(orders.uses[0].at.clone()));
        }
        // One word of the path, or a name near it, is something to go by.
        for (name, hints) in [("GET /points-…/{id}", &[][..]), ("GET …", &["http://payments"][..])] {
            let orders = uses(reading(HOME), Endpoint, name, hints);
            assert_eq!(join(std::slice::from_ref(&orders), &[named("payments", true)]).len(), 1, "{name}");
            assert!(nameless(&orders).is_empty(), "{name}");
        }
    }

    #[test]
    fn names_that_are_put_together_are_never_the_same() {
        for (kind, used, given) in [(Queue, "shop-…", "shop"), (Queue, "shop-…", "shop-…"), (Event, "Order…", "Order")]
        {
            let link = one(&[uses(reading(HOME), kind, used, &[]), gives(reading("notify"), kind, given)], &[]);
            assert_eq!(link.to, None, "{used}");
        }
    }

    #[test]
    fn no_sign_in_of_an_address_is_told() {
        let orders = uses(reading(HOME), Endpoint, "POST /refunds", &["https://noor:pa55word@payments/refunds?key=1"]);
        let link = one(&[orders], &[named("payments", true)]);
        assert_eq!(link.steps[0], "`https://payments/refunds` leads to payments.");
    }

    #[test]
    fn one_step_further_says_through_whom() {
        let payments = uses(reading("payments"), Endpoint, "GET /points/{id}", &["http://loyalty"]);
        let found = neighbours(&[reading(HOME), payments], &[named("payments", true), named("loyalty", true)]);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].why.as_deref(), Some("Connected with payments"));
    }

    #[test]
    fn ids_are_given_as_the_factory_gives_them() {
        let read = reading("payments-api");
        let mut other = named("Payments API", true);
        other.remote = "https://dev.azure.com/acme/web/_git/payments-api".into();
        let all = [
            named("Payments API", true),
            other,
            NamedRepository { known: Some("pay".into()), ..named("pay-old", true) },
        ];
        let ids: Vec<_> = known(&[read], &all).iter().map(|k| (k.id.clone(), k.reading.is_some())).collect();
        assert_eq!(ids, [("payments-api".into(), true), ("payments-api-2".into(), false), ("pay".into(), false)]);
    }

    #[test]
    fn the_order_of_the_readings_does_not_matter() {
        let mut readings = vec![
            uses(uses(reading(HOME), Endpoint, "POST /refunds", &[]), Queue, "invoices", &[]),
            gives(
                uses(reading("payments"), Endpoint, "GET /orders/{id}", &["http://orders"]),
                Endpoint,
                "POST /refunds",
            ),
            uses(reading("kitchen-screen"), Event, "OrderPlaced", &[]),
        ];
        let all = [named("orders", true)];
        let first = join(&readings, &all);
        assert_eq!(first.len(), 4);
        readings.reverse();
        assert_eq!(join(&readings, &all), first);
    }
}
