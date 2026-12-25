//! What the factory knows about its repositories, as files in `.openidea/factory/repositories/`.
//!
//! They are written from the record like the agreement's other files. A person may write into them: what
//! is theirs to say is taken in as their word ([`edits`]); anything else leaves the file alone.

use super::merge::clean;
use super::*;
use crate::limits::day;
use crate::model::RepositoryWork;
use crate::policy::AGREEMENT;
use crate::repositories::remote_key;
use crate::state::State;
use std::collections::{BTreeMap, HashMap};
use std::fmt::Write as _;
use std::path::Path;

/// Below `.openidea/factory/`.
pub const FOLDER: &str = "repositories";
const FORMAT: u32 = 1;
const INDEX: &str = "index";
const CONNECTIONS: &str = "connections";
/// Begins the line that says which state of the record the file shows.
const STATE: &str = "# State ";

fn path(name: &str) -> String {
    format!("{FOLDER}/{name}.toml")
}

/// The file of one repository, by its path below `.openidea/factory/`. An id has no `_`.
pub(crate) fn path_of(id: &str) -> String {
    if id == INDEX || id == CONNECTIONS { path(&format!("{id}_")) } else { path(id) }
}

// ---------------------------------------------------------------------------------------------
// Writing

fn quoted(text: &str) -> String {
    toml::Value::String(clean(text)).to_string()
}

fn by(who: KnownBy) -> &'static str {
    match who {
        KnownBy::Rules => "rules",
        KnownBy::Architect => "architect",
        KnownBy::Reader => "reader",
        KnownBy::You => "you",
    }
}

fn kind(kind: ConnectionKind) -> &'static str {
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

fn mark(mark: LinkMark) -> &'static str {
    match mark {
        LinkMark::Both => "both",
        LinkMark::Half => "half",
        LinkMark::You => "you",
        LinkMark::None => "none",
    }
}

fn line(out: &mut String, name: &str, text: &str) {
    let _ = writeln!(out, "{name} = {}", quoted(text));
}

/// The line as an editor counts it.
fn at(place: &CodePlace) -> String {
    format!("{}:{}", place.path, place.line + 1)
}

/// `body` with what it is above it, and which state of the record it shows.
fn file(title: &str, body: &str) -> String {
    format!("# {title}\n{STATE}{}. Leave this line as it is.\nformat = {FORMAT}\n{body}", state_of(body))
}

fn state_of(body: &str) -> String {
    blake3::hash(body.as_bytes()).to_hex().chars().take(8).collect()
}

/// The repositories the files are about. Home alone needs none.
fn known(state: &State) -> Vec<&NetworkRepository> {
    if !state.has_others() {
        return Vec::new();
    }
    state.network.iter().filter(|r| r.state != ReadState::LeftOut).collect()
}

/// Every file, by its path below `.openidea/factory/`. `written`: the files that were written before.
/// None of them holds a line of code or a secret.
pub(crate) fn render(state: &State, written: &HashMap<String, Vec<String>>) -> BTreeMap<String, String> {
    let known = known(state);
    let mut out = BTreeMap::new();
    if known.is_empty() && !written.contains_key(&path(INDEX)) {
        return out;
    }
    out.insert(path(INDEX), index(state, &known));
    out.insert(path(CONNECTIONS), connections(state, &known));
    for r in &known {
        let path = path_of(&r.id);
        let said = r.what.is_some() || r.owner.is_some() || !r.good.is_empty();
        if r.commit.is_some() || said || written.contains_key(&path) {
            out.insert(path, about(r));
        }
    }
    // What was left out must not go on in its file.
    for r in state.network.iter().filter(|r| r.state == ReadState::LeftOut) {
        let path = path_of(&r.id);
        if written.contains_key(&path) {
            out.insert(path, file(&format!("{} is left out.", one_line(&r.name)), ""));
        }
    }
    out
}

/// For a comment: nothing can begin a line of its own in it.
fn one_line(text: &str) -> String {
    clean(text).chars().filter(|c| !c.is_control()).collect()
}

fn index(state: &State, known: &[&NetworkRepository]) -> String {
    let mut body = String::new();
    line(&mut body, "home", &state.title);
    if let Some(read) = known.iter().filter_map(|r| r.read_ms).max_by(f64::total_cmp) {
        line(&mut body, "read_at", &day(read));
    }
    for r in known.iter().filter(|r| !r.home) {
        body.push_str("\n[[repository]]\n");
        line(&mut body, "id", &r.id);
        line(&mut body, "name", &r.name);
        // The path of a folder is only this computer's.
        if let Some(remote) = r.remote.as_deref().and_then(remote_key).filter(|k| !k.starts_with("file:")) {
            line(&mut body, "remote", &remote);
        }
        let works = state.repository(Some(&r.id)).is_some_and(|r| r.work == RepositoryWork::Works);
        let _ = writeln!(body, "works_here = {works}");
    }
    file("The repositories this factory knows. OpenIDEA writes this file; change them in the app.", &body)
}

fn about(r: &NetworkRepository) -> String {
    let mut body = String::new();
    if let Some(what) = &r.what {
        line(&mut body, "what", what);
        line(&mut body, "what_by", by(r.what_by));
    }
    if let Some(owner) = &r.owner {
        line(&mut body, "owner", &owner.name);
        line(&mut body, "owner_by", by(r.owner_by));
    }
    let built: Vec<String> = r.built_with.iter().map(|b| quoted(b)).collect();
    let _ = writeln!(body, "built_with = [{}]", built.join(", "));
    line(&mut body, "commit", r.commit.as_deref().unwrap_or_default());
    for p in &r.provides {
        let _ = writeln!(body, "\n[[provides]]\nkind = \"{}\"", kind(p.kind));
        line(&mut body, "name", &p.name);
        if let Some(place) = &p.at {
            line(&mut body, "at", &at(place));
        }
    }
    for p in &r.places {
        body.push_str("\n[[place]]\n");
        line(&mut body, "text", &p.text);
        line(&mut body, "at", &p.at);
    }
    for g in &r.good {
        body.push_str("\n[[good]]\n");
        line(&mut body, "id", &g.id);
        line(&mut body, "text", &g.text);
        line(&mut body, "by", if g.by == "You" { "you" } else { &g.by });
    }
    let title = format!(
        "What the factory knows about {}. What it is for, its owner and what is good to know are yours to change.",
        one_line(&r.name)
    );
    file(&title, &body)
}

fn connections(state: &State, known: &[&NetworkRepository]) -> String {
    let mut body = String::new();
    for link in listed(state, known) {
        body.push_str("\n[[connection]]\n");
        line(&mut body, "id", &link.id);
        line(&mut body, "from", &link.from);
        if let Some(to) = &link.to {
            line(&mut body, "to", to);
        }
        let _ = writeln!(body, "kind = \"{}\"", kind(link.kind));
        line(&mut body, "name", &link.name);
        let _ = writeln!(body, "mark = \"{}\"", mark(link.mark));
        for (end, place) in [("uses", &link.uses), ("gives", &link.gives)] {
            if let Some(place) = place {
                let _ = writeln!(
                    body,
                    "{end} = {{ at = {}, commit = {}, digest = {} }}",
                    quoted(&at(place)),
                    quoted(&place.commit),
                    quoted(&place.digest)
                );
            }
        }
        line(&mut body, "by", by(link.by));
    }
    let title = "How the repositories are connected. Take one out here to say that they are not; change \
                 where it leads with `to`.";
    file(title, &body)
}

/// The connections between repositories that are known, also those whose other end nobody has found.
fn listed<'a>(state: &'a State, known: &'a [&NetworkRepository]) -> impl Iterator<Item = &'a RepositoryLink> {
    let there = move |id: &str| known.iter().any(|r| r.id == id);
    state.connections.iter().filter(move |l| !l.unused && there(&l.from) && l.to.as_deref().is_none_or(there))
}

// ---------------------------------------------------------------------------------------------
// Reading what a person wrote

#[derive(Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct About {
    format: u32,
    what: Option<String>,
    what_by: Option<KnownBy>,
    owner: Option<String>,
    owner_by: Option<KnownBy>,
    #[serde(default)]
    built_with: Vec<String>,
    #[serde(default)]
    commit: String,
    #[serde(default)]
    provides: Vec<Item>,
    #[serde(default)]
    place: Vec<PlaceRow>,
    #[serde(default)]
    good: Vec<GoodRow>,
}

#[derive(Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct Item {
    kind: ConnectionKind,
    name: String,
    at: Option<String>,
}

#[derive(Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct PlaceRow {
    text: String,
    at: String,
}

/// A line somebody adds needs only its text.
#[derive(Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct GoodRow {
    id: Option<String>,
    text: String,
    by: Option<String>,
}

#[derive(Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct Connections {
    format: u32,
    #[serde(default)]
    connection: Vec<Row>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct Row {
    id: Option<String>,
    from: String,
    to: Option<String>,
    kind: ConnectionKind,
    name: String,
    mark: Option<LinkMark>,
    uses: Option<End>,
    gives: Option<End>,
    by: Option<KnownBy>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct End {
    at: String,
    commit: String,
    digest: String,
}

/// One thing a person said in a file.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Edit {
    What {
        repository: RepositoryId,
        what: String,
    },
    Owner {
        repository: RepositoryId,
        name: String,
    },
    /// `line`: the one whose words they changed.
    Good {
        repository: RepositoryId,
        line: Option<String>,
        text: String,
    },
    NotGood {
        repository: RepositoryId,
        line: String,
    },
    /// The connection with this id leads there.
    Is {
        connection: String,
        to: RepositoryId,
    },
    NotConnected {
        connection: String,
    },
    Connected {
        from: RepositoryId,
        to: RepositoryId,
        kind: ConnectionKind,
        name: String,
    },
}

fn parsed<T: serde::de::DeserializeOwned>(text: &str) -> Result<T, String> {
    toml::from_str(text).map_err(|e| e.message().to_owned())
}

/// The state a file says it shows.
fn shown_state(text: &str) -> Option<&str> {
    text.lines().find_map(|l| l.strip_prefix(STATE)).map(|l| l.split('.').next().unwrap_or(l).trim())
}

/// What the person said in the file at `path`, whose content is `disk` now. An error says why nothing of
/// it is taken in.
pub(crate) fn edits(state: &State, path: &str, disk: &str) -> Result<Vec<Edit>, String> {
    let disk = disk.replace("\r\n", "\n");
    let now = render(state, &HashMap::from([(path.to_owned(), Vec::new())]));
    let ours = now.get(path).ok_or("the factory knows nothing about it any more")?;
    if path == self::path(INDEX) {
        return Err("it is only a list; add and leave out repositories in OpenIDEA".into());
    }
    let same_state = || {
        // In an older one, what the factory found since would look like something they took out.
        if shown_state(&disk) == shown_state(ours) {
            return Ok(());
        }
        Err("the factory has found something new since it was opened".to_owned())
    };
    if path == self::path(CONNECTIONS) {
        let (was, is): (Connections, Connections) = (parsed(ours)?, parsed(&disk)?);
        same_state()?;
        format_is_known(is.format)?;
        return connection_edits(state, was.connection, is.connection);
    }
    let repository = state.network.iter().find(|r| path_of(&r.id) == path).ok_or("nobody knows this repository")?;
    let (was, is): (About, About) = (parsed(ours)?, parsed(&disk)?);
    same_state()?;
    format_is_known(is.format)?;
    if repository.state == ReadState::LeftOut {
        return Err(format!("{} is left out", repository.name));
    }
    about_edits(&repository.id, was, is)
}

fn format_is_known(format: u32) -> Result<(), String> {
    if format == FORMAT { Ok(()) } else { Err(format!("its format is {format}, and this OpenIDEA knows {FORMAT}")) }
}

fn about_edits(id: &str, was: About, is: About) -> Result<Vec<Edit>, String> {
    let read = |a: &About| (a.built_with.clone(), a.commit.clone());
    if read(&was) != read(&is) || was.provides != is.provides || was.place != is.place {
        return Err("what is read from the code can't be changed there".into());
    }
    let mut out = Vec::new();
    let repository = id.to_owned();
    if was.what != is.what {
        let what = is.what.filter(|w| !clean(w).is_empty()).ok_or("it no longer says what the repository is for")?;
        out.push(Edit::What { repository: repository.clone(), what });
    }
    if was.owner != is.owner {
        let name = is.owner.filter(|o| !clean(o).is_empty()).ok_or("it no longer names an owner")?;
        out.push(Edit::Owner { repository: repository.clone(), name });
    }
    for row in &was.good {
        if let Some(line) = row.id.clone().filter(|id| !is.good.iter().any(|g| g.id.as_ref() == Some(id))) {
            out.push(Edit::NotGood { repository: repository.clone(), line });
        }
    }
    let mut named = std::collections::BTreeSet::new();
    for row in is.good {
        let before = row.id.as_ref().and_then(|id| was.good.iter().find(|g| g.id.as_ref() == Some(id)));
        if before.is_some() && !named.insert(row.id.clone()) {
            return Err("two of its lines have the same id".into());
        }
        if clean(&row.text).is_empty() {
            return Err("one of its lines has no text".into());
        }
        if before.is_none_or(|b| b.text != row.text) {
            let line = before.and_then(|b| b.id.clone());
            out.push(Edit::Good { repository: repository.clone(), line, text: row.text });
        }
    }
    Ok(out)
}

fn connection_edits(state: &State, was: Vec<Row>, is: Vec<Row>) -> Result<Vec<Edit>, String> {
    let there = |id: &str| state.network.iter().any(|r| r.id == id && r.state != ReadState::LeftOut);
    let mut out = Vec::new();
    let of = |rows: &[Row], id: &Option<String>| rows.iter().filter(|r| r.id.is_some() && r.id == *id).count();
    for row in &was {
        match of(&is, &row.id) {
            0 => out.extend(row.id.clone().map(|connection| Edit::NotConnected { connection })),
            1 => {}
            _ => return Err("two of its connections have the same id".into()),
        }
    }
    for row in is {
        let known = was.iter().find(|w| w.id.is_some() && w.id == row.id);
        let to = row.to.clone().filter(|to| *to != row.from && there(to));
        let Some(before) = known else {
            let to = to.ok_or_else(|| format!("nobody knows where `{}` leads", row.name))?;
            if !there(&row.from) || clean(&row.name).is_empty() || row.uses.is_some() || row.gives.is_some() {
                return Err(format!("`{}` needs `from`, `to`, `kind` and `name`, and no more", row.name));
            }
            out.push(Edit::Connected { from: row.from, to, kind: row.kind, name: row.name });
            continue;
        };
        // Whoever changes where it leads may say that it is their word.
        let rest = |r: &Row| Row { to: None, mark: None, by: None, ..r.clone() };
        let (by, mark) = (row.by, row.mark);
        let claims =
            (by != before.by && by != Some(KnownBy::You)) || (mark != before.mark && mark != Some(LinkMark::You));
        if rest(&row) != rest(before) || claims {
            return Err(format!("only where `{}` leads can be changed there", row.name));
        }
        if row.to != before.to || by != before.by || mark != before.mark {
            let to = to.ok_or_else(|| format!("nobody knows where `{}` leads", row.name))?;
            out.extend(row.id.map(|connection| Edit::Is { connection, to }));
        }
    }
    Ok(out)
}

/// The files that are left as the person wrote them, by their path in the project. `written`: every digest
/// the factory wrote of each file. Reads files.
pub fn unreadable(root: &Path, state: &State, written: &HashMap<String, Vec<String>>) -> Vec<String> {
    let mut out = Vec::new();
    for (path, text) in render(state, written) {
        let Ok(disk) = std::fs::read(root.join(AGREEMENT).join(&path)) else { continue };
        let disk = String::from_utf8_lossy(&disk).replace("\r\n", "\n");
        // One that is only behind is written again by itself.
        if disk == text || written.get(&path).is_some_and(|w| w.contains(&crate::files::digest(&disk))) {
            continue;
        }
        if edits(state, &path, &disk).is_err() {
            out.push(format!("{AGREEMENT}/{path}"));
        }
    }
    out
}
