//! What a person watches: the output of commands, conversations and diffs of a member of the team.
//! Nothing is held up by a wrong guess here, so more is hidden than in a commit: short passwords
//! beside their name, whole login headers, every password in an address, and the values of the
//! secret files of the worktree wherever they stand.
//!
//! What still comes through: a password that looks like any other word, stands without a name and
//! is in no secret file; and a value that was cut in two by a line break.

use super::{
    DEFAULTS, Form, Found, Known, Says, bare_end, bare_key, by_name, find_in, is_expression, is_guid, is_humped,
    is_key_text, is_label, is_name, is_path, is_quote, is_random, mask_sections, masked, past_spaces, redact, says,
    stands_for,
};
use crate::model::SecretKind;
use serde_json::Value;
use std::borrow::Cow;
use std::collections::VecDeque;
use std::io::Read;
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Secret files read in one folder, and how much of each.
const FILES: usize = 20;
const FILE_SIZE: u64 = 64 * 1024;
/// Entries looked at to find them.
const LOOKED: usize = 20_000;
/// A value of a secret file is hidden from this length on.
const SHORTEST_KNOWN: usize = 8;

/// Values that are hidden wherever they stand, also without their name. In memory only: it can
/// be neither printed nor stored.
#[derive(Clone, Default)]
pub struct Hidden {
    known: Vec<Arc<Known>>,
}

impl Hidden {
    /// The values of the secret files in `folder`, the nearest first. Reads files: not for a
    /// thread that must not wait.
    pub fn of_folder(folder: &Path) -> Self {
        let mut known = Known::default();
        for text in secret_files(folder).iter().filter_map(|path| read(path)) {
            learn_file(&text, &mut known);
        }
        Self { known: if known.is_empty() { Vec::new() } else { vec![Arc::new(known)] } }
    }

    /// The values of both.
    #[must_use]
    pub fn and(mut self, other: &Hidden) -> Self {
        for known in &other.known {
            if !self.known.iter().any(|own| Arc::ptr_eq(own, known)) {
                self.known.push(known.clone());
            }
        }
        self
    }

    pub(super) fn known(&self) -> Vec<&Known> {
        self.known.iter().map(Arc::as_ref).collect()
    }
}

/// A text with its secrets hidden.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Masked {
    pub text: String,
    /// The lines in which something was hidden, 0-based.
    pub lines: Vec<u32>,
}

/// `text` without terminal codes, every secret in its masked form. The number of lines stays.
///
/// Give it a whole text, never a chunk of one, and [`settled`] of one that still grows.
pub fn mask_output(text: &str, hidden: &Hidden) -> Masked {
    let text = without_codes(text);
    let hits = find_in(&text, true);
    let mut known = Known::default();
    known.learn(&text, &hits);
    let mut all = hidden.known();
    all.push(&known);
    redact(&text, &hits, &all)
}

/// [`super::mask_diff_knowing`] for a diff that a person watches. Of a file that is secret by its
/// name no line is left.
pub fn mask_diff_hiding(diff: &str, texts: &[&str], hidden: &Hidden) -> Masked {
    mask_sections(&without_codes(diff), texts, Some(hidden))
}

/// [`mask_output`], or `None` when `text` can be shown as it is.
pub fn hide(text: &str, hidden: &Hidden) -> Option<String> {
    Some(mask_output(text, hidden).text).filter(|clean| clean != text)
}

/// The part of a growing text that can be masked for good. A secret is only known as one when it is
/// there to its end, so the word that is still being written is left out, and all of the line from
/// the first sign after which a value may have spaces. The words before it were shown already.
pub fn settled(text: &str) -> &str {
    /// The lines of a private key are longer, but for the last one.
    const KEY_LINE: usize = 40;
    let line = text.rfind('\n').map_or(0, |n| n + 1);
    let last = &text[line..];
    let sign = last.find(['=', ':', '"', '`', '<', '(', '\u{1b}', '\u{9b}']);
    let sure = if last.trim_start().starts_with('-') { "" } else { &last[..sign.unwrap_or(last.len())] };
    if let Some((n, space)) = sure.char_indices().rev().find(|(_, c)| c.is_whitespace()) {
        return &text[..line + n + space.len_utf8()];
    }
    // These lines may turn out to be the end of a private key whose beginning is not there.
    let (mut held, mut end) = (line, line);
    while end > 0 {
        let start = text[..end - 1].rfind('\n').map_or(0, |n| n + 1);
        let above = bare_key(&text[start..end]);
        if above.is_empty() || !is_key_text(above) || (above.len() < KEY_LINE && end != line) {
            break;
        }
        if above.len() >= KEY_LINE {
            held = start;
        }
        end = start;
    }
    &text[..held]
}

/// `text` without colours, titles, links and other control characters. Line ends and tabs stay.
fn without_codes(text: &str) -> Cow<'_, str> {
    fn sequence(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) {
        while chars.next_if(|c| ('\u{20}'..='\u{3f}').contains(c)).is_some() {}
        chars.next_if(|c| ('\u{40}'..='\u{7e}').contains(c));
    }
    let is_code = |c: char| c.is_control() && !matches!(c, '\n' | '\r' | '\t');
    if !text.contains(is_code) {
        return Cow::Borrowed(text);
    }
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\u{9b}' => sequence(&mut chars),
            '\u{1b}' => match chars.next_if(|c| *c != '\n') {
                Some('[') => sequence(&mut chars),
                // A title or a link, up to its end mark.
                Some(']' | 'P' | 'X' | '^' | '_') => {
                    while let Some(c) = chars.next_if(|c| *c != '\n') {
                        if c == '\u{1b}' {
                            chars.next_if_eq(&'\\');
                        }
                        if matches!(c, '\u{7}' | '\u{1b}' | '\u{9c}') {
                            break;
                        }
                    }
                }
                // Chooses a set of characters.
                Some('(' | ')' | '*' | '+' | '#' | '%' | ' ') => {
                    chars.next_if(|c| *c != '\n');
                }
                _ => {}
            },
            c if is_code(c) => {}
            c => out.push(c),
        }
    }
    Cow::Owned(out)
}

// ---------------------------------------------------------------------------------------------
// The values of secret files

fn secret_files(folder: &Path) -> Vec<PathBuf> {
    const SKIPPED: &[&str] = &[
        ".git",
        ".gradle",
        ".hg",
        ".idea",
        ".next",
        ".svn",
        ".tox",
        ".venv",
        "bin",
        "build",
        "dist",
        "node_modules",
        "obj",
        "out",
        "target",
        "vendor",
        "venv",
    ];
    let mut folders = VecDeque::from([folder.to_path_buf()]);
    let mut out = Vec::new();
    let mut looked = 0;
    while let Some(folder) = folders.pop_front() {
        let Ok(entries) = std::fs::read_dir(&folder) else { continue };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(std::fs::DirEntry::file_name);
        for entry in entries {
            looked += 1;
            if looked > LOOKED {
                return out;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
            if is_folder {
                if !SKIPPED.contains(&&*name) {
                    folders.push_back(entry.path());
                }
            } else if by_name(&name) && entry.path().is_file() {
                // Also through a link: many worktrees have one to the `.env` of the main folder.
                out.push(entry.path());
                if out.len() == FILES {
                    return out;
                }
            }
        }
    }
    out
}

fn read(path: &Path) -> Option<String> {
    let mut bytes = Vec::new();
    std::fs::File::open(path).ok()?.take(FILE_SIZE).read_to_end(&mut bytes).ok()?;
    let text = (!bytes.contains(&0)).then(|| String::from_utf8_lossy(&bytes).into_owned())?;
    Some(text.strip_prefix('\u{feff}').map(str::to_owned).unwrap_or(text))
}

fn learn_file(text: &str, known: &mut Known) {
    known.learn(text, &find_in(text, true));
    if let Ok(json) = serde_json::from_str::<Value>(text) {
        learn_json("", &json, known);
        return;
    }
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with(['#', ';', '[']) || line.starts_with("-----") {
            continue;
        }
        let line = line.strip_prefix("export ").unwrap_or(line);
        let sign = [line.find('='), line.find(": ")].into_iter().flatten().min().or_else(|| line.find(':'));
        // The `=` at the end of a value alone on its line only fills it up.
        match sign.filter(|at| !line[at + 1..].trim_matches('=').is_empty()) {
            Some(at) => learn_value(&line[..at], unquoted(&line[at + 1..]), known),
            None if line.contains(char::is_whitespace) => {
                // machine … login … password …
                let words: Vec<&str> = line.split_whitespace().collect();
                for pair in words.windows(2).filter(|pair| matches!(pair[0], "password" | "account")) {
                    learn_value(pair[0], pair[1], known);
                }
            }
            None => learn_value("", unquoted(line), known),
        }
    }
}

fn learn_json(name: &str, value: &Value, known: &mut Known) {
    match value {
        Value::Object(fields) => fields.iter().for_each(|(name, value)| learn_json(name, value, known)),
        Value::Array(values) => values.iter().for_each(|value| learn_json(name, value, known)),
        Value::String(value) => learn_value(name, value, known),
        Value::Number(value) => learn_value(name, &value.to_string(), known),
        Value::Bool(_) | Value::Null => {}
    }
}

/// The value of a settings file without its quotes and what follows them.
fn unquoted(value: &str) -> &str {
    let value = value.trim();
    if let Some(quote) = value.chars().next().filter(|c| matches!(c, '"' | '\'' | '`')) {
        let inner = &value[1..];
        let mut escaped = false;
        let end = inner.find(|c: char| {
            let ends = c == quote && !escaped;
            escaped = c == '\\' && !escaped;
            ends
        });
        return &inner[..end.unwrap_or(inner.len())];
    }
    let end = value.find(" #").or_else(|| value.find("\t#")).unwrap_or(value.len());
    value[..end].trim().trim_end_matches(',')
}

fn learn_value(name: &str, value: &str, known: &mut Known) {
    let name = name.trim_matches([' ', '\t', '"', '\'']);
    // `//registry.example.org/:_authToken`
    let name = name.rsplit(|c: char| !u8::try_from(c).is_ok_and(is_name)).next().unwrap_or(name);
    let named = says(name).is_some();
    for value in value.lines().map(str::trim) {
        if value.chars().count() < SHORTEST_KNOWN || stands_for(value) || (!named && is_ordinary(value)) {
            continue;
        }
        known.add(value, masked(value));
        // As it stands in an address, and in JSON.
        let encoded: String = value
            .bytes()
            .map(|c| {
                let plain = c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.' | b'~');
                if plain { char::from(c).to_string() } else { format!("%{c:02X}") }
            })
            .collect();
        let json = Value::from(value).to_string();
        for form in [encoded.as_str(), &json[1..json.len() - 1]] {
            if form != value {
                known.add(form, masked(form));
            }
        }
    }
}

/// Settings that open nothing and stand in every output. Only for a value without a telling name.
fn is_ordinary(value: &str) -> bool {
    const WORDS: &[&str] = &["127.0.0.1", "debugging", "development", "localhost", "production", "undefined"];
    let low = value.to_ascii_lowercase();
    let host = low.split(':').next().unwrap_or(&low);
    if WORDS.contains(&host) || is_path(value) {
        return true;
    }
    // An address without a login, a query, or a part that a machine made.
    low.contains("://")
        && !value.contains(['@', '?', '#'])
        && !value.split(['/', '.', ':']).any(|part| part.len() >= 24 || is_random(part))
}

// ---------------------------------------------------------------------------------------------
// Finding more

/// Whether a value is hidden also where it stands without what told it: never an ordinary word.
pub(super) fn is_telling(value: &str) -> bool {
    let digit = value.bytes().any(|c| c.is_ascii_digit());
    let letter = value.bytes().any(|c| c.is_ascii_alphabetic());
    !is_plain(value) && (value.len() >= 6 && digit && letter || value.len() >= 16 || is_humped(value))
}

/// Words that stand where a value could, in code and in messages.
fn is_plain(value: &str) -> bool {
    const WORDS: &[&str] = &[
        "any",
        "await",
        "bool",
        "boolean",
        "char",
        "default",
        "disabled",
        "empty",
        "enabled",
        "expired",
        "false",
        "hidden",
        "invalid",
        "missing",
        "never",
        "none",
        "null",
        "number",
        "object",
        "optional",
        "required",
        "self",
        "str",
        "string",
        "text",
        "this",
        "true",
        "undefined",
        "unknown",
        "valid",
        "varchar",
    ];
    let low = value.trim_end_matches([';', ',', '.']).to_ascii_lowercase();
    WORDS.contains(&low.as_str()) || DEFAULTS.contains(&low.as_str())
}

/// A variable, a gap, or stars and dots in place of a value.
fn is_unfilled(value: &str) -> bool {
    stands_for(value) || value.bytes().all(|c| matches!(c, b'*' | b'.' | b'-' | b'x' | b'X'))
}

/// Whether a value beside a telling name is hidden although [`super::is_secret`] lets it through,
/// most of all because it is short.
pub(super) fn is_shown(says: Says, value: &str, form: Form) -> bool {
    let password = says.kind == SecretKind::Password;
    let count = value.chars().count();
    if !says.sure
        || count < 4
        || is_plain(value)
        || is_unfilled(value)
        || value.contains(char::is_whitespace)
        || value.contains("://")
        || is_path(value)
    {
        return false;
    }
    let digit = value.bytes().any(|c| c.is_ascii_digit());
    let letter = value.bytes().any(|c| c.is_ascii_alphabetic());
    let lowercase = value.bytes().all(|c| c.is_ascii_lowercase());
    match form {
        Form::Setting | Form::Connection => true,
        _ if is_label(value) => false,
        Form::Quoted => {
            digit || password && (count >= 6 && lowercase || value.bytes().any(|c| c.is_ascii_punctuation()))
        }
        Form::Bare if is_expression(value) => false,
        Form::Bare => digit && (letter || password) || password && count >= 8 && lowercase,
    }
}

/// What is only hidden where a person watches.
pub(super) fn more(line: &str, found: &mut Found<'_>) {
    if line.len() < SHORTEST_KNOWN {
        return;
    }
    let low = line.to_ascii_lowercase();
    addresses(line, found);
    headers(line, &low, found);
    bearers(line, &low, found);
    logins(line, &low, found);
    whole_line(line, found);
}

/// `https://user:password@host`, also with a password that every manual writes, and a user that is
/// a token.
fn addresses(line: &str, found: &mut Found<'_>) {
    for (at, _) in line.match_indices("://") {
        let from = at + 3;
        let rest = &line[from..line.floor_char_boundary(from + 512)];
        let end = rest.find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '`' | '<' | '>'));
        let address = &rest[..end.unwrap_or(rest.len())];
        let host = &address[..address.find(['/', '?', '#', '\\']).unwrap_or(address.len())];
        let login = host.rfind('@').or_else(|| {
            // A password with a `/` that nobody encoded. After a host there is only a port.
            let (_, port) = host.split_once(':').filter(|(name, _)| !name.starts_with('['))?;
            let is_port = port.bytes().all(|c| c.is_ascii_digit()) || port.contains(['{', '$']);
            if is_port { None } else { address.rfind('@') }
        });
        let Some(login) = login.map(|n| &address[..n]) else { continue };
        let (user, password) = login.split_once(':').unwrap_or((login, ""));
        if !password.is_empty() && !is_unfilled(password) {
            let start = from + user.len() + 1;
            found.push_weak(SecretKind::Password, start..start + password.len());
        }
        if user.len() >= 12 && !is_unfilled(user) && (is_random(user) || is_humped(user)) {
            found.push_weak(SecretKind::Token, from..from + user.len());
        }
    }
}

/// Headers that carry a login, in what `curl -v` prints, in a command, or in a settings file.
fn headers(line: &str, low: &str, found: &mut Found<'_>) {
    const NAMES: &[&str] = &["authorization", "cookie", "api-key", "auth-token", "security-token"];
    for name in NAMES {
        let mut at = 0;
        while let Some(start) = low[at..].find(name).map(|n| at + n) {
            at = start + name.len();
            if start.checked_sub(1).is_some_and(|before| line.as_bytes()[before].is_ascii_alphanumeric()) {
                continue;
            }
            let Some(header) = header(line, start, at) else { continue };
            at = header.value.end;
            if *name == "cookie" { cookies(line, &header, found) } else { credential(line, &header, found) }
        }
    }
}

struct Header {
    value: Range<usize>,
    /// It is all that stands on the line, or its value is in quotes.
    clear: bool,
    /// `Set-Cookie`: what comes after the first pair says how to keep it.
    sets: bool,
}

/// The header whose name has `start..end` in it, when a value follows.
fn header(line: &str, start: usize, end: usize) -> Option<Header> {
    let bytes = line.as_bytes();
    let near = line.floor_char_boundary(start.saturating_sub(40));
    let in_name = |c: &u8| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_');
    let first = start - bytes[near..start].iter().rev().take_while(|c| in_name(c)).count();
    let sets = line[first..start].eq_ignore_ascii_case("set-");
    let mut at = end + bytes[end..].iter().take_while(|c| **c == b'\\').count();
    let named = is_quote(bytes.get(at));
    at += usize::from(named);
    at += usize::from(named && bytes.get(at) == Some(&b']'));
    at = past_spaces(bytes, at);
    let sign = *bytes.get(at)?;
    let next = past_spaces(bytes, at + 1);
    match sign {
        b':' => {}
        b'=' if is_quote(bytes.get(next)) || (next == at + 1 && bytes.get(next) != Some(&b'=')) => {}
        b',' if named && is_quote(bytes.get(next)) => {}
        _ => return None,
    }
    at = next + bytes[next.min(bytes.len())..].iter().take_while(|c| **c == b'\\').count();
    let whole = line.trim_end().len();
    // In a string within a string the end mark is escaped too.
    let is_escaped = |at: usize| at > 0 && bytes[at - 1] == b'\\';
    let closing = |from: usize, quote: usize| {
        let ends = |at: &usize| bytes[*at] == bytes[quote] && (is_escaped(quote) || !is_escaped(*at));
        let end = (from..bytes.len()).find(ends).unwrap_or(whole);
        from + line.get(from..end).map_or(0, |value| value.trim_end_matches('\\').len())
    };
    let opened = first.checked_sub(1).filter(|n| !named && is_quote(bytes.get(*n)));
    let quoted = is_quote(bytes.get(at));
    let value = match opened {
        _ if quoted => at + 1..closing(at + 1, at),
        Some(quote) => at..closing(at, quote),
        None => at..whole,
    };
    let lead = &line[..first];
    let clear = quoted || opened.is_some() || lead.bytes().all(|c| b" \t<>*+-".contains(&c));
    (value.start < value.end).then_some(Header { value, clear, sets })
}

/// The login of an `Authorization` header, without the word that says of which kind it is.
fn credential(line: &str, header: &Header, found: &mut Found<'_>) {
    const SCHEMES: &[&str] = &[
        "apikey",
        "aws4-hmac-sha256",
        "basic",
        "bearer",
        "digest",
        "key",
        "negotiate",
        "ntlm",
        "oauth",
        "sharedaccesssignature",
        "sharedkey",
        "token",
    ];
    let text = &line[header.value.clone()];
    let scheme = text.split_once(' ').map_or("", |(word, _)| word);
    let scheme = if SCHEMES.contains(&scheme.to_ascii_lowercase().as_str()) { scheme } else { "" };
    let rest = &text[scheme.len()..];
    let secret = rest.trim();
    let told = header.clear || !scheme.is_empty() || secret.bytes().any(|c| c.is_ascii_digit());
    if secret.len() < 4
        || !told
        || is_plain(secret)
        || is_unfilled(secret)
        || (scheme.is_empty() && is_label(secret))
        || (!header.clear && is_expression(secret))
    {
        return;
    }
    let start = header.value.start + scheme.len() + (rest.len() - rest.trim_start().len());
    found.push_weak(SecretKind::Token, start..start + secret.len());
}

fn cookies(line: &str, header: &Header, found: &mut Found<'_>) {
    let mut from = header.value.start;
    for pair in line[header.value.clone()].split(';').take(if header.sets { 1 } else { usize::MAX }) {
        let start = from;
        from += pair.len() + 1;
        let Some(sign) = pair.find('=') else { continue };
        let value = pair[sign + 1..].trim_matches(|c: char| c.is_whitespace() || c == '"');
        if value.is_empty() || is_unfilled(value) {
            continue;
        }
        let start = start + sign + 1 + pair[sign + 1..].find(value).unwrap_or(0);
        found.push_weak(SecretKind::Token, start..start + value.len());
    }
}

/// `Bearer …`, also of letters alone.
fn bearers(line: &str, low: &str, found: &mut Found<'_>) {
    for (at, scheme) in low.match_indices("bearer ") {
        if at.checked_sub(1).is_some_and(|before| line.as_bytes()[before].is_ascii_alphanumeric()) {
            continue;
        }
        let start = at + scheme.len();
        let value = &line[start..bare_end(line, start, false)];
        let word = value.trim_end_matches(['.', ':', ',']);
        let made = word.len() >= 20
            || word.bytes().any(|c| c.is_ascii_digit() || matches!(c, b'_' | b'.' | b'~' | b'+' | b'/' | b'='))
            || word.bytes().skip(1).any(|c| c.is_ascii_uppercase()) && word.bytes().any(|c| c.is_ascii_lowercase());
        if word.len() >= SHORTEST_KNOWN && made && !is_unfilled(word) && !is_label(word) && !is_expression(word) {
            found.push_weak(SecretKind::Token, start..start + value.len());
        }
    }
}

/// `curl -u user:password`.
fn logins(line: &str, low: &str, found: &mut Found<'_>) {
    if !["curl", "wget", "http"].iter().any(|program| low.contains(program)) {
        return;
    }
    let bytes = line.as_bytes();
    for flag in [" -u", " --user", " --proxy-user"] {
        for (at, _) in line.match_indices(flag) {
            let mut start = at + flag.len();
            if flag.starts_with(" --") && !matches!(bytes.get(start), Some(b' ' | b'=')) {
                continue;
            }
            start = past_spaces(bytes, start + usize::from(bytes.get(start) == Some(&b'=')));
            let quote = bytes.get(start).copied().filter(|c| is_quote(Some(c)));
            start += usize::from(quote.is_some());
            let rest = line.get(start..).unwrap_or_default();
            let end = match quote {
                Some(quote) => rest.bytes().position(|c| c == quote),
                None => rest.find(char::is_whitespace),
            };
            let login = &rest[..end.unwrap_or(rest.len())];
            let Some((user, password)) = login.split_once(':') else { continue };
            // `docker run -u 1000:1000`
            let ids = user.bytes().chain(password.bytes()).all(|c| c.is_ascii_digit());
            if !password.is_empty() && !ids && !is_unfilled(password) {
                let start = start + user.len() + 1;
                found.push_weak(SecretKind::Password, start..start + password.len());
            }
        }
    }
}

/// A line that is one `name=value` or `name: value`: the value goes to its end, whatever signs it has.
fn whole_line(line: &str, found: &mut Found<'_>) {
    let bytes = line.as_bytes();
    // `git diff` prints a sign before the name, `set -x` one or more.
    let mut start = line.len() - line.trim_start_matches([' ', '\t', '+', '-', '<', '>']).len();
    for lead in ["export ", "set "] {
        start += if line[start..].starts_with(lead) { lead.len() } else { 0 };
    }
    let end = start + bytes[start..].iter().take_while(|c| is_name(**c)).count();
    let Some(says) = says(&line[start..end]).filter(|s| s.sure) else { return };
    let (from, form) = match (bytes.get(end), bytes.get(end + 1)) {
        (Some(b'='), Some(next)) if !matches!(next, b'=' | b'>' | b' ') => (end + 1, Form::Setting),
        (Some(b':'), Some(b' ')) => (past_spaces(bytes, end + 1), Form::Bare),
        _ => return,
    };
    if is_quote(bytes.get(from)) {
        return;
    }
    let rest = &line[from..];
    let value = match form {
        Form::Setting => rest.split_whitespace().next().unwrap_or_default(),
        _ => rest.trim_end().trim_end_matches([',', ';']),
    };
    let is_code = is_expression(value) && line[start..end].bytes().any(|c| c.is_ascii_lowercase());
    if !is_code && !is_guid(value) && is_shown(says, value, form) {
        found.push_weak(says.kind, from..from + value.len());
    }
}
