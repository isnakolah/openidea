//! Settings: where the code reads one, what the settings files say, and what a repository of settings
//! gives to others. Only names and hosts are kept, never another value.

use super::plain::{Entry, Plain};
use super::source::{Call, Lang, Source, Span, last_word, placeholder};
use super::values::host_in;
use super::{Gathered, Place};
use ide_factory::ConnectionKind;
use std::collections::HashMap;

/// A place where the code asks for a setting.
#[derive(Debug)]
pub(super) struct Read {
    pub(super) key: String,
    /// The whole expression.
    pub(super) span: Span,
    /// What is taken without it.
    pub(super) fallback: Option<Span>,
}

/// Every setting a source reads, in order.
pub(super) fn reads(source: &Source) -> Vec<Read> {
    let mut out = Vec::new();
    for call in &source.calls {
        if let Some(read) = asked(source, call) {
            out.push(read);
        }
    }
    let end = source.code.len();
    for start in ["process.env.", "import.meta.env."] {
        for (at, _) in source.code.match_indices(start) {
            let from = at + start.len();
            let name: String = source.code[from..].chars().take_while(|c| super::source::is_word(*c)).collect();
            if !name.is_empty() {
                out.push(Read { span: (at, from + name.len()), key: name, fallback: None });
            }
        }
    }
    for literal in source.literals_in((0, end)) {
        // `config["Payments:BaseUrl"]`, `os.environ["PAYMENTS_URL"]`.
        let before = source.code[..literal.start].trim_end();
        let Some(owner) = before.strip_suffix('[').map(str::trim_end) else { continue };
        let after = &source.code[literal.end..];
        let Some(close) = after.find(|c: char| !c.is_whitespace()).filter(|n| after[*n..].starts_with(']')) else {
            continue;
        };
        let Some(key) = literal.text() else { continue };
        let (start, key) = if owner.ends_with(')') {
            let Some(call) = source.call_closing(owner.len() - 1) else { continue };
            let Some(section) = section(source, call) else { continue };
            (source.start(call), format!("{section}:{key}"))
        } else {
            let from = owner.rfind(|c: char| !(super::source::is_word(c) || c == '.'));
            let start = from.map_or(0, |n| n + owner[n..].chars().next().map_or(1, char::len_utf8));
            if !is_store(last_word(owner)) {
                continue;
            }
            (start, key)
        };
        out.push(Read { key, span: (start, literal.end + close + 1), fallback: None });
    }
    if matches!(source.lang, Lang::Java | Lang::Kotlin) {
        for mark in source.marked.iter().flat_map(|m| &m.marks).filter(|m| m.name == "Value") {
            let Some(args) = mark.args else { continue };
            if let Some(key) = source.string((args.0 + 1, args.1)).as_deref().and_then(placeholder) {
                out.push(Read { key, span: (mark.at, args.1 + 1), fallback: None });
            }
        }
    }
    out.retain(|r| is_key(&r.key));
    out.sort_by_key(|r| r.span);
    out
}

fn is_store(name: &str) -> bool {
    let name = name.trim_start_matches('_').to_ascii_lowercase();
    matches!(name.as_str(), "config" | "configuration" | "environ" | "env" | "settings" | "appsettings")
}

/// `GetSection("Payments")`.
fn section(source: &Source, call: &Call) -> Option<String> {
    matches!(source.name(call), "GetSection" | "GetRequiredSection")
        .then(|| source.string(*source.args_of(call).first()?))
        .flatten()
}

fn asked(source: &Source, call: &Call) -> Option<Read> {
    let (receiver, name) = (source.receiver(call), source.name(call));
    let asks = match name {
        "getenv" | "Getenv" | "LookupEnv" => matches!(receiver, "os" | "System" | "syscall" | ""),
        "GetEnvironmentVariable" => receiver == "Environment",
        "GetValue" => call.generic.is_some(),
        "getProperty" | "getRequiredProperty" => matches!(receiver, "env" | "environment"),
        "get" | "getOrThrow" => is_store(receiver) || receiver == "configService",
        _ => false,
    };
    if !asks {
        return None;
    }
    let args = source.args_of(call);
    let mut key = source.string(*args.first()?)?;
    let mut start = source.start(call);
    if let Some(on) = call.on {
        let before = source.call_closing(on)?;
        key = format!("{}:{key}", section(source, before)?);
        start = source.start(before);
    }
    Some(Read { key, span: (start, call.close + 1), fallback: args.get(1).copied() })
}

/// The setting an expression is, as a whole.
pub(super) fn read_by(reads: &[Read], span: Span) -> Option<(String, Option<Span>)> {
    let n = reads.binary_search_by_key(&span, |r| r.span).ok()?;
    Some((reads[n].key.clone(), reads[n].fallback))
}

/// `PAYMENTS_URL` of `process.env.PAYMENTS_URL`.
pub(super) fn environment(written: &str) -> Option<String> {
    let name = written.strip_prefix("process.env.").or(written.strip_prefix("import.meta.env."))?;
    (!name.contains('.')).then(|| name.to_owned())
}

fn is_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= 120 && key.chars().all(|c| c.is_alphanumeric() || "_-.:$/".contains(c))
}

/// Whether a setting is where something is, by its last word.
pub(super) fn is_address(key: &str) -> bool {
    let last = key.rsplit([':', '.', '/']).next().unwrap_or(key).to_ascii_lowercase().replace(['_', '-'], "");
    ["url", "uri", "host", "hostname", "address", "endpoint", "origin", "server"].iter().any(|w| last.ends_with(w))
}

/// One spelling of a key for all ways to write it: `Payments__BaseUrl` is `Payments:BaseUrl`.
fn one_way(key: &str) -> String {
    key.replace("__", ":")
}

fn same(key: &str) -> String {
    one_way(key).to_lowercase().replace(['.', '-', '/'], ":")
}

/// What the settings files of the repository say, to know the host or the queue behind a name.
#[derive(Default)]
pub(super) struct Values {
    /// The values of a key in every file that has it. Values are used here and never kept.
    known: HashMap<String, Vec<String>>,
}

impl Values {
    /// The hosts a setting leads to, over all environments.
    pub(super) fn hosts(&self, key: &str) -> Vec<String> {
        let mut out: Vec<String> = self.all(key).iter().filter_map(|v| host_in(v)).collect();
        out.sort();
        out.dedup();
        out
    }

    /// The value of a setting when every file says the same, and it is a plain name.
    pub(super) fn name(&self, key: &str) -> Option<String> {
        let all = self.all(key);
        let first = all.first()?;
        let plain = first.len() <= 100 && first.chars().all(|c| c.is_alphanumeric() || "_-./".contains(c));
        (plain && !first.is_empty() && all.iter().all(|v| v == first)).then(|| first.clone())
    }

    fn all(&self, key: &str) -> &[String] {
        self.known.get(&same(key)).map_or(&[], Vec::as_slice)
    }
}

fn is_file(plain: &Plain) -> bool {
    let name = plain.name().to_ascii_lowercase();
    let spring = name.starts_with("application") || name.starts_with("bootstrap");
    (name.starts_with("appsettings") && name.ends_with(".json"))
        || (spring && [".yml", ".yaml", ".properties"].iter().any(|e| name.ends_with(e)))
        || (plain.path.split('/').rev().nth(1) == Some("config") && name.ends_with(".json"))
        || name.starts_with(".env")
}

fn entries(plain: &Plain) -> Vec<Entry> {
    let name = plain.name().to_ascii_lowercase();
    if name.ends_with(".json") {
        plain.json()
    } else if name.ends_with(".yml") || name.ends_with(".yaml") {
        plain.yaml()
    } else {
        plain.properties()
    }
}

/// `Payments:BaseUrl` in `appsettings.json`, `payments.base-url` in Spring's files, `PAYMENTS_URL` in `.env`.
fn written(plain: &Plain, entry: &Entry) -> String {
    let split = if plain.name().to_ascii_lowercase().starts_with("application") { "." } else { ":" };
    one_way(&entry.path.join(split))
}

/// Everything the settings files say, and the addresses among it as things the repository uses.
pub(super) fn files(plains: &[Plain], out: &mut Gathered<'_>) -> Values {
    let mut values = Values::default();
    for plain in plains.iter().filter(|p| is_file(p)) {
        for entry in entries(plain) {
            let key = written(plain, &entry);
            if !is_key(&key) || entry.path.iter().any(|p| p.starts_with('#')) {
                continue;
            }
            let place = Place::Plain(plain, entry.at);
            if let Some(name) = database(&entry) {
                let hints = database_host(&entry.value).into_iter().collect();
                out.uses(ConnectionKind::Database, &name, place, hints);
            } else if host_in(&entry.value).is_some() || (is_address(&key) && entry.value.contains("://")) {
                out.uses(ConnectionKind::Setting, &key, place, host_in(&entry.value).into_iter().collect());
            }
            values.known.entry(same(&key)).or_default().push(entry.value);
        }
    }
    values
}

/// Addresses the code reads from the environment, that no file of the repository has.
pub(super) fn read_in_code(source: &Source, reads: &[Read], out: &mut Gathered<'_>) {
    for read in reads.iter().filter(|r| is_address(&r.key)) {
        out.uses(ConnectionKind::Setting, &one_way(&read.key), Place::Code(source, read.span.0), Vec::new());
    }
}

/// What manifests set for services: `env` lists, the data of a ConfigMap, the settings of an app in Terraform
/// and Bicep. Only addresses.
pub(super) fn given(plain: &Plain, out: &mut Gathered<'_>) {
    let name = plain.name().to_ascii_lowercase();
    let mut give = |key: &str, value: &str, at: usize| {
        if is_key(key) && value.contains("://") && host_in(value).is_some() {
            out.provides(ConnectionKind::Setting, &one_way(key), Place::Plain(plain, at));
        }
    };
    if name.ends_with(".yml") || name.ends_with(".yaml") {
        if is_file(plain) || name.contains("compose") {
            return;
        }
        let entries = plain.yaml();
        let map = entries.iter().any(|e| e.key() == "kind" && e.value == "ConfigMap");
        for (n, entry) in entries.iter().enumerate() {
            let parent = entry.path.iter().rev().nth(1).map(String::as_str);
            if (map && entry.path.first().is_some_and(|p| p == "data") && entry.path.len() == 2)
                || parent == Some("env")
            {
                give(entry.name(), &entry.value, entry.at);
            } else if entry.name() == "name" && entry.path.iter().rev().nth(2).is_some_and(|p| p == "env") {
                // `- name: X` with `value: …` on the next line.
                let same_item = |e: &&Entry| {
                    e.name() == "value" && e.path[..e.path.len() - 1] == entry.path[..entry.path.len() - 1]
                };
                if let Some(value) = entries.get(n + 1).filter(same_item) {
                    give(&entry.value, &value.value, entry.at);
                }
            }
        }
    } else if name.ends_with(".tf") {
        for entry in plain.properties().iter().filter(|e| e.name().trim_matches('"').contains("__")) {
            give(entry.name().trim_matches('"'), &entry.value, entry.at);
        }
    } else if name.ends_with(".bicep") {
        // `{ name: 'Payments__BaseUrl', value: 'https://…' }`, on one line or on two.
        for (at, _) in plain.text.match_indices("name: '") {
            let rest = &plain.text[at + 7..];
            let Some((key, after)) = rest.split_once('\'') else { continue };
            let after = after.trim_start_matches([',', ' ', '\r', '\n', '\t']);
            if let Some((value, _)) = after.strip_prefix("value: '").and_then(|v| v.split_once('\'')) {
                give(key, value, at);
            }
        }
    }
}

/// The name of the database a connection string leads to. Nothing else of the string is kept.
fn database(entry: &Entry) -> Option<String> {
    let value = entry.value.trim();
    let of_url = |rest: &str| {
        let path = rest.split(['?', ';']).next()?.rsplit_once('/')?.1;
        Some(path.to_owned())
    };
    let name = if let Some(rest) = value.strip_prefix("jdbc:") {
        match rest.split_once("databaseName=") {
            Some((_, name)) => name.split(';').next()?.to_owned(),
            None => of_url(rest)?,
        }
    } else if let Some((scheme, rest)) = value.split_once("://") {
        let known = ["postgres", "postgresql", "mysql", "mongodb", "mongodb+srv", "mariadb", "sqlserver"];
        let known = known.contains(&scheme) || scheme.starts_with("postgresql+") || scheme.starts_with("mysql+");
        known.then(|| of_url(rest)).flatten()?
    } else {
        let part = |names: &[&str]| {
            value.split(';').filter_map(|p| p.split_once('=')).find_map(|(name, value)| {
                names.iter().any(|n| name.trim().eq_ignore_ascii_case(n)).then(|| value.trim().to_owned())
            })
        };
        part(&["server", "data source", "host"])?;
        part(&["database", "initial catalog"])?
    };
    let plain = name.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-'));
    (plain && !name.is_empty()).then_some(name)
}

fn database_host(value: &str) -> Option<String> {
    if value.contains("://") {
        return host_in(value.strip_prefix("jdbc:").unwrap_or(value));
    }
    let server = value.split(';').filter_map(|p| p.split_once('=')).find_map(|(name, value)| {
        ["server", "data source", "host"].iter().any(|n| name.trim().eq_ignore_ascii_case(n)).then_some(value.trim())
    })?;
    let server = server.trim_start_matches("tcp:").split([',', '\\']).next()?;
    host_in(&format!("sql://{server}"))
}
