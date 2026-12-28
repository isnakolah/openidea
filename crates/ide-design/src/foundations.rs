//! The colours, type and spacing of a project, read from its own tokens and kept in the book.
//!
//! The same files always give the same entries. They are marked as the capture's, so nobody edits them by
//! hand, and an entry that somebody made is never touched.

use crate::model::*;
use crate::saved::ENTRIES;
use crate::{FOLDER, WHOLE_BOOK, digest, files, free, private, slug};
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// Each kind has its own room, so many colours never push the type out.
const MOST: [(DesignKind, usize); 3] = [(DesignKind::Colour, 120), (DesignKind::Type, 60), (DesignKind::Spacing, 60)];
const MOST_FILES: usize = 40_000;
const MOST_BYTES: u64 = 512 << 10;
const LONGEST: usize = 300;
/// Tokens looked up for one value: two that name each other must end.
const MOST_LOOKUPS: usize = 64;

/// A design token with its value worked out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Token {
    pub kind: DesignKind,
    pub name: String,
    pub value: String,
}

/// What reading the project's tokens did to the book.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignFoundations {
    /// Those the book has from the project's code now.
    pub found: u32,
    pub new: u32,
    pub changed: u32,
    pub gone: u32,
    /// The book has them from somebody, so they were left alone.
    pub own: u32,
    /// Over the limit of their kind.
    pub left: u32,
    /// The privacy scan stopped them.
    pub withheld: u32,
}

impl DesignFoundations {
    pub fn told(&self) -> String {
        let mut out = format!(
            "{} colours, type styles and spacings from the project's code: {} new, {} changed, {} gone.\n",
            self.found, self.new, self.changed, self.gone
        );
        for (count, what) in [
            (self.own, "are somebody's own entries and stay as they are"),
            (self.left, "were left out: the ones the code uses least"),
            (self.withheld, "were left out: the privacy scan stopped them"),
        ] {
            if count > 0 {
                out.push_str(&format!("{count} {what}.\n"));
            }
        }
        out
    }
}

pub fn is_foundation(kind: DesignKind) -> bool {
    MOST.iter().any(|(k, _)| *k == kind)
}

// ---------------------------------------------------------------------------------------------
// What a token is

/// The words of `fontSize-body` or `font-size_body`.
fn words(name: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut before = ' ';
    for c in name.chars() {
        if !c.is_alphanumeric() || (c.is_uppercase() && before.is_lowercase()) {
            out.push(String::new());
        }
        if c.is_alphanumeric() {
            out.last_mut().into_iter().for_each(|word| word.extend(c.to_lowercase()));
        }
        before = c;
    }
    out.retain(|word| !word.is_empty());
    out
}

fn is_number(text: &str) -> bool {
    text.trim().parse::<f64>().is_ok_and(f64::is_finite)
}

fn is_length(value: &str) -> bool {
    ["px", "rem", "em"].iter().any(|unit| value.strip_suffix(unit).is_some_and(is_number))
}

fn is_colour(value: &str) -> bool {
    if let Some(hex) = value.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit());
    }
    const FUNCTIONS: &[&str] =
        &["rgb", "rgba", "hsl", "hsla", "hwb", "oklch", "oklab", "lab", "lch", "color", "color-mix", "light-dark"];
    matches!(value, "white" | "black")
        || value.split_once('(').is_some_and(|(name, rest)| {
            FUNCTIONS.contains(&name) && closing(rest).is_some_and(|end| end + 1 == rest.len())
        })
}

fn is_weight(value: &str) -> bool {
    value.parse::<u32>().is_ok_and(|w| (1..=1000).contains(&w)) || matches!(value, "normal" | "bold")
}

/// A list of typefaces.
fn is_family(value: &str) -> bool {
    const NONE: &[&str] =
        &["normal", "bold", "inherit", "initial", "unset", "none", "auto", "italic", "oblique", "solid", "dashed"];
    value.chars().all(|c| c.is_alphanumeric() || " ,'\"-_.&".contains(c))
        && value.starts_with(|c: char| c.is_alphabetic() || "'\"-".contains(c))
        && value.contains(char::is_alphabetic)
        && !NONE.contains(&value)
}

/// A whole CSS `font`: `600 15px/20px Inter, sans-serif`. `is_named`: the name says it is type, so one bare
/// word is a typeface; `1px solid` is none.
fn is_style(value: &str, is_named: bool) -> bool {
    let words: Vec<&str> = value.split(' ').collect();
    let size = |word: &&str| is_length(word.split('/').next().unwrap_or_default());
    let Some(at) = words.iter().position(size) else { return false };
    let before = |word: &&str| is_weight(word) || matches!(*word, "italic" | "oblique" | "small-caps");
    let family = words[at + 1..].join(" ");
    let is_list =
        family.contains([',', '\'', '"']) || ["serif", "monospace", "system-ui"].iter().any(|g| family.ends_with(g));
    words[..at].iter().all(before) && is_family(&family) && (is_named || is_list)
}

/// The rules of the design view's plan (`design/design-view/SPEC.md`, section 8): the first that fits.
fn kind_of(name: &str, value: &str) -> Option<DesignKind> {
    let value = value.trim().to_lowercase();
    // One that names a token nobody has can't be shown.
    if value.contains("var(") || value.contains(['<', '>', ';', '{', '}', '\\']) {
        return None;
    }
    if is_colour(&value) {
        return Some(DesignKind::Colour);
    }
    let words = words(name);
    let has = |any: &[&str]| words.iter().any(|word| any.contains(&word.as_str()));
    let (length, number) = (is_length(&value), is_number(&value));
    let of_text = has(&["font", "fonts", "text", "type", "typography", "fs"]);
    if is_style(&value, of_text) {
        return Some(DesignKind::Type);
    }
    const OTHER: &[&str] = &["feature", "features", "variation", "settings", "smoothing", "style", "icon", "icons"];
    if has(&["font", "fonts", "family", "typeface"]) && !has(OTHER) && !length && is_family(&value) {
        return Some(DesignKind::Type);
    }
    if (has(&["weight", "fw"]) || has(&["font"]) && !has(OTHER) && !has(&["size", "scale"])) && is_weight(&value) {
        return Some(DesignKind::Type);
    }
    if (has(&["leading", "lh"]) || has(&["line"]) && has(&["height"])) && (length || number) {
        return Some(DesignKind::Type);
    }
    if has(&["tracking", "letter"]) {
        return None;
    }
    let place = has(&["space", "spacing", "gap", "gutter", "radius", "rounded", "inset", "pad", "padding", "margin"]);
    let size = length || value.starts_with("clamp(");
    if of_text && size && !place && !has(&["width", "height", "indent", "offset"]) {
        return Some(DesignKind::Type);
    }
    (length && (place || has(&["size"]))).then_some(DesignKind::Spacing)
}

// ---------------------------------------------------------------------------------------------
// Reading a file

/// Where the bracket that is open before `text` closes.
fn closing(text: &str) -> Option<usize> {
    let mut open = 0;
    for (at, c) in text.char_indices() {
        match c {
            '(' => open += 1,
            ')' if open == 0 => return Some(at),
            ')' => open -= 1,
            _ => {}
        }
    }
    None
}

fn without_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(at) = rest.find("/*") {
        out.push_str(&rest[..at]);
        rest = rest[at + 2..].find("*/").map_or("", |end| &rest[at + 2 + end + 2..]);
    }
    out.push_str(rest);
    // Those of SCSS and Less.
    out.lines().filter(|line| !line.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n")
}

/// Whether what stands in these blocks holds for the whole page with no theme chosen.
fn is_for_all(blocks: &[String]) -> bool {
    let is_root = |head: &String| {
        head.starts_with("@theme") || head.split(',').any(|s| matches!(s.trim(), ":root" | "html" | ":host" | "body"))
    };
    let group = |head: &String| head.starts_with("@layer") || head.starts_with("@supports");
    blocks.iter().any(is_root) && blocks.iter().all(|head| is_root(head) || group(head))
}

/// Custom properties with their text. Those that hold for the whole page, the last one of a name; `any`: in
/// a file without such, the first of every name.
fn css_values(css: &str, any: bool) -> Vec<(String, String)> {
    let css = without_comments(css);
    let mut all: Vec<(bool, String, String)> = Vec::new();
    let mut blocks: Vec<String> = Vec::new();
    let (mut from, mut quote, mut brackets) = (0, None, 0usize);
    for (at, c) in css.char_indices() {
        match (quote, c) {
            // A text of CSS ends with its line.
            (Some(_), '\n') => quote = None,
            (Some(open), _) => {
                if c == open {
                    quote = None;
                }
                continue;
            }
            (None, '"' | '\'') => quote = Some(c),
            (None, '(') => brackets += 1,
            (None, ')') => brackets = brackets.saturating_sub(1),
            _ => {}
        }
        if !matches!(c, '{' | '}') && (c != ';' || brackets > 0) {
            continue;
        }
        let part = css[from..at].trim();
        (from, brackets) = (at + 1, 0);
        if c == '{' {
            blocks.push(part.to_owned());
            continue;
        }
        if let Some((name, value)) = part.strip_prefix("--").and_then(|part| part.split_once(':')) {
            let value = value.split_whitespace().collect::<Vec<_>>().join(" ");
            if !name.trim().is_empty() && !value.is_empty() {
                all.push((is_for_all(&blocks), name.trim().to_owned(), value));
            }
        }
        if c == '}' {
            blocks.pop();
        }
    }
    let has_root = all.iter().any(|(root, ..)| *root);
    if !has_root && !any {
        return Vec::new();
    }
    let mut out: Vec<(String, String)> = Vec::new();
    for (_, name, value) in all.into_iter().filter(|(root, ..)| *root || !has_root) {
        match out.iter_mut().find(|(n, _)| *n == name) {
            Some(there) if has_root => there.1 = value,
            Some(_) => {}
            None => out.push((name, value)),
        }
    }
    out
}

/// A value of an exported token as CSS: `{colour.brand}` is a reference, a list is one of typefaces, and an
/// object is a whole type style.
fn json_text(value: &Value) -> Option<String> {
    match value {
        Value::Number(number) => Some(number.to_string()),
        Value::Array(all) => {
            all.iter().map(|one| one.as_str()).collect::<Option<Vec<_>>>().map(|families| families.join(", "))
        }
        Value::Object(style) => {
            let part = |name: &str| style.get(name).filter(|v| !v.is_object()).and_then(json_text);
            let line = part("lineHeight").map(|line| format!("/{line}")).unwrap_or_default();
            let weight = part("fontWeight").map(|weight| format!("{weight} ")).unwrap_or_default();
            Some(format!("{weight}{}{line} {}", part("fontSize")?, part("fontFamily")?))
        }
        Value::String(text) => {
            let (mut out, mut rest) = (String::new(), text.as_str());
            while let Some((before, (name, after))) =
                rest.split_once('{').and_then(|(before, inside)| Some((before, inside.split_once('}')?)))
            {
                out.push_str(&format!("{before}var(--{})", name.trim().replace('.', "-")));
                rest = after;
            }
            Some(out + rest)
        }
        _ => None,
    }
}

/// Exported design tokens: `{ "colour": { "brand": { "$value": "#345" } } }`, also without `$`. Their type
/// stands before the name that is only used to tell the kind.
fn json_values(value: &Value, name: &str, out: &mut Vec<Raw>) {
    let Some(map) = value.as_object() else { return };
    let value = map.get("$value").or_else(|| map.get("value").filter(|v| v.is_string() || v.is_number()));
    if let Some(value) = value {
        let said = map.get("$type").or_else(|| map.get("type")).and_then(Value::as_str).unwrap_or_default();
        if let Some(text) = json_text(value) {
            let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
            out.push((format!("{said}-{name}"), name.to_owned(), text));
        }
        return;
    }
    for (key, inner) in map.iter().filter(|(key, _)| !key.starts_with('$')) {
        json_values(inner, &if name.is_empty() { key.clone() } else { format!("{name}-{key}") }, out);
    }
}

/// `value` with the tokens it names filled in. What nobody has stays as it is written.
fn resolved(value: &str, known: &BTreeMap<String, String>, lookups: &mut usize) -> String {
    let (mut out, mut rest) = (String::new(), value);
    while let Some(at) = rest.find("var(") {
        let inside = &rest[at + 4..];
        let Some(end) = closing(inside) else { break };
        let (name, other) = match inside[..end].split_once(',') {
            Some((name, other)) => (name.trim(), Some(other.trim())),
            None => (inside[..end].trim(), None),
        };
        out.push_str(&rest[..at]);
        let found = name.strip_prefix("--").and_then(|name| known.get(name)).map(String::as_str).or(other);
        match found {
            Some(found) if *lookups > 0 => {
                *lookups -= 1;
                out.push_str(&resolved(found, known, lookups));
            }
            _ => out.push_str(&rest[at..at + 5 + end]),
        }
        rest = &inside[end + 1..];
    }
    out.push_str(rest);
    out
}

/// A token as its file has it: the name that tells its kind, its own name and its text.
type Raw = (String, String, String);

fn raw(path: &str, text: &str, any: bool) -> Vec<Raw> {
    if path.to_ascii_lowercase().ends_with(".json") {
        let mut out = Vec::new();
        if let Ok(value) = serde_json::from_str(text) {
            json_values(&value, "", &mut out);
        }
        return out;
    }
    css_values(text, any).into_iter().map(|(name, value)| (name.clone(), name, value)).collect()
}

fn token((told, name, value): &Raw, known: &BTreeMap<String, String>) -> Option<Token> {
    let mut lookups = MOST_LOOKUPS;
    let value = resolved(value, known, &mut lookups);
    let kind = kind_of(told, &value).filter(|_| value.len() <= LONGEST)?;
    Some(Token { kind, name: name.clone(), value })
}

/// The tokens of one file, in its order.
pub fn tokens(path: &str, text: &str) -> Vec<Token> {
    let all = raw(path, text, true);
    let known = all.iter().map(|(_, name, value)| (name.clone(), value.clone())).collect();
    all.iter().filter_map(|one| token(one, &known)).collect()
}

// ---------------------------------------------------------------------------------------------
// Reading a project

pub fn is_test(path: &str) -> bool {
    let p = format!("/{}", path.to_ascii_lowercase());
    [".test.", ".spec.", ".stories.", "/__tests__/", "/fixtures/", "/tests/"].iter().any(|t| p.contains(t))
}

/// A token file says so in its name.
fn is_token_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    ["token", "theme", "variables", "colors", "colours"].iter().any(|word| name.contains(word))
}

fn ending(path: &str) -> &str {
    path.rsplit('/').next().and_then(|name| name.rsplit_once('.')).map_or("", |(_, ending)| ending)
}

/// The files that may have tokens or use them, those with tokens first. The boards of a design tool are
/// neither.
fn listed(root: &Path, cancel: &CancellationToken) -> IdeResult<Vec<String>> {
    const CLOSED: &[&str] =
        &[".git", "node_modules", "target", "dist", "build", ".venv", "venv", "vendor", ".openidea", ".idea"];
    let walk = ignore::WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .filter_entry(|e| !CLOSED.contains(&&*e.file_name().to_string_lossy()))
        .sort_by_file_name(|a, b| a.cmp(b))
        .build();
    let (mut out, mut boards) = (Vec::new(), BTreeSet::new());
    for (count, entry) in walk.flatten().filter(|e| e.file_type().is_some_and(|t| t.is_file())).enumerate() {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if count == MOST_FILES {
            break;
        }
        let Ok(path) = entry.path().strip_prefix(root) else { continue };
        let path = path.to_string_lossy().replace('\\', "/");
        if let Some(folder) = path.strip_suffix("canvas.json").filter(|f| f.is_empty() || f.ends_with('/')) {
            boards.insert(folder.to_owned());
        }
        let has = match ending(&path) {
            "css" | "scss" | "less" | "ts" | "tsx" | "js" | "jsx" | "vue" | "svelte" | "html" => true,
            "json" => is_token_file(&path),
            _ => false,
        };
        if has && !is_test(&path) && entry.metadata().is_ok_and(|m| m.len() <= MOST_BYTES) {
            out.push(path);
        }
    }
    out.retain(|path| !boards.iter().any(|folder| path.starts_with(folder.as_str())));
    // The project's own design is near its top.
    out.sort_by_cached_key(|path| (!is_token_file(path), path.matches('/').count(), path.clone()));
    Ok(out)
}

/// Counts every `var(--name` in `text`.
fn count(text: &str, uses: &mut BTreeMap<String, usize>) {
    for part in text.split("var(").skip(1) {
        let Some(part) = part.trim_start().strip_prefix("--") else { continue };
        let end = part.find(|c: char| !(c.is_alphanumeric() || "-_".contains(c))).unwrap_or(part.len());
        *uses.entry(part[..end].to_owned()).or_default() += 1;
    }
}

struct Found {
    token: Token,
    path: String,
    /// How often the project's files name it.
    uses: usize,
}

/// Every token of the project. Of two with one name the first file's counts.
fn find(root: &Path, cancel: &CancellationToken) -> IdeResult<Vec<Found>> {
    let (mut all, mut known, mut uses) = (Vec::new(), BTreeMap::new(), BTreeMap::new());
    for path in listed(root, cancel)? {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let Ok(text) = std::fs::read_to_string(root.join(&path)) else { continue };
        count(&text, &mut uses);
        if !matches!(ending(&path), "css" | "scss" | "less" | "json") {
            continue;
        }
        for one in raw(&path, &text, is_token_file(&path)) {
            if !known.contains_key(&one.1) {
                known.insert(one.1.clone(), one.2.clone());
                all.push((one, path.clone()));
            }
        }
    }
    let found = all.into_iter().filter_map(|(one, path)| {
        let token = token(&one, &known)?;
        let uses = uses.get(&token.name).copied().unwrap_or_default();
        Some(Found { token, path, uses })
    });
    Ok(found.collect())
}

// ---------------------------------------------------------------------------------------------
// Keeping them in the book

/// Reads the tokens of the project in `code` into the book of `root`, which is the same folder except when
/// a copy of the book is compared. Only the files of the colours, type and spacing are written, and
/// `book.json` when what it says of the reading is not so any more.
pub fn fill(root: &Path, code: &Path, cancel: &CancellationToken) -> IdeResult<DesignFoundations> {
    // First, because it takes the longest: the book must not change between its reading and writing.
    let mut found = find(code, cancel)?;
    let read =
        files::read(root)?.ok_or_else(|| IdeError::not_found(format!("There is no design book here ({FOLDER})")))?;
    let mut book = read.book;
    if let Some(bad) = book.trouble.iter().find(|t| t.path.starts_with(&format!("{FOLDER}/entries"))) {
        return Err(IdeError::invalid(format!("{}: {}", bad.path, bad.text)));
    }
    let mut out = DesignFoundations::default();

    // It becomes a file of the repository. One line each, so a line names its token.
    let lines: Vec<String> = found.iter().map(|f| format!("{} {} {}", f.token.name, f.token.value, f.path)).collect();
    let words = private::listed()?.unwrap_or_default();
    let stopped: BTreeSet<usize> = private::scan(&lines.join("\n"), &book.samples, &words)
        .into_iter()
        .map(|(line, _)| line as usize - 1)
        .collect();
    out.withheld = stopped.len() as u32;
    let mut short = MOST.map(|(kind, _)| {
        let withheld = stopped.iter().filter(|at| found[**at].token.kind == kind).count() as u32;
        DesignFoundationsLeft { kind, left: 0, withheld }
    });
    let mut at = 0..;
    found.retain(|_| at.next().is_none_or(|at| !stopped.contains(&at)));

    let is_of = |e: &DesignEntry, t: &Token| e.kind == t.kind && e.name.eq_ignore_ascii_case(&t.name);
    let is_ours = |e: &DesignEntry| e.captured && e.frame.is_none() && is_foundation(e.kind);
    found.retain(|f| {
        let is_own = book.entries.iter().any(|e| is_of(e, &f.token) && !is_ours(e));
        out.own += u32::from(is_own);
        !is_own
    });

    let mut chosen: Vec<Found> = Vec::new();
    for ((kind, most), short) in MOST.into_iter().zip(&mut short) {
        let (mut of_kind, rest): (Vec<Found>, Vec<Found>) = found.into_iter().partition(|f| f.token.kind == kind);
        found = rest;
        // One in the book gives way only to one used half as often again: the list must not change with
        // every line of code.
        let there = |f: &Found| {
            book.entries.iter().any(|e| is_ours(e) && e.state != DesignState::Retired && is_of(e, &f.token))
        };
        of_kind.sort_by_cached_key(|f| Reverse(f.uses * if there(f) { 3 } else { 2 }));
        short.left = of_kind.len().saturating_sub(most) as u32;
        out.left += short.left;
        of_kind.truncate(most);
        chosen.extend(of_kind);
    }

    // Ids are given in one order, whatever the code uses most.
    chosen.sort_by(|a, b| (a.token.kind, &a.token.name).cmp(&(b.token.kind, &b.token.name)));
    let mut kept: BTreeSet<String> = BTreeSet::new();
    for Found { token, path, .. } in chosen {
        let there = book.entries.iter().position(|e| is_ours(e) && is_of(e, &token) && !kept.contains(&e.id));
        let Some(at) = there else {
            let id = free(&slug(&token.name, "token"), |id| book.entries.iter().any(|e| e.id == id));
            kept.insert(id.clone());
            out.new += 1;
            book.entries.push(DesignEntry {
                id,
                kind: token.kind,
                name: token.name,
                state: DesignState::InUse,
                value: Some(token.value),
                frame: None,
                uses: Vec::new(),
                width: None,
                path: Some(path),
                captured: true,
                versions: Vec::new(),
            });
            continue;
        };
        let entry = &mut book.entries[at];
        kept.insert(entry.id.clone());
        let was = entry.clone();
        (entry.name, entry.state) = (token.name, DesignState::InUse);
        (entry.value, entry.path) = (Some(token.value), Some(path));
        out.changed += u32::from(*entry != was);
    }
    out.found = kept.len() as u32;

    // One that somebody still names stays, retired.
    let mut named: BTreeSet<String> = book.entries.iter().flat_map(|e| e.uses.iter().cloned()).collect();
    named.extend(book.frames.iter().filter_map(|f| f.entry.clone()));
    named.extend(book.comments.iter().filter(|c| c.page == WHOLE_BOOK).filter_map(|c| c.frame.clone()));
    book.entries.retain_mut(|e| {
        if !is_ours(e) || kept.contains(&e.id) {
            return true;
        }
        out.gone += u32::from(e.state != DesignState::Retired);
        e.state = DesignState::Retired;
        named.contains(&e.id)
    });

    book.foundations_read = true;
    book.foundations_left = short.into_iter().filter(|s| s.left + s.withheld > 0).collect();
    let mut last = files::book_files(&book)?.0;
    let entries =
        ENTRIES.iter().filter(|(_, kind)| is_foundation(*kind)).map(|(stem, _)| format!("entries/{stem}.json"));
    // `book.json` says that they were read, so it comes after them.
    for path in entries.chain([files::BOOK.to_owned()]) {
        match last.remove(&path) {
            Some(bytes) if read.digests.get(&path) != Some(&digest(&bytes)) => {
                files::put(root, &path, &bytes)?;
            }
            None if read.digests.contains_key(&path) => files::remove(root, &path)?,
            _ => {}
        }
    }
    Ok(out)
}

/// The line of each token of the book that a style sheet has, by the entry's id and from 1. They are in no
/// file of the book: they move with every line above them.
pub fn lines<'a>(root: &Path, entries: impl IntoIterator<Item = &'a DesignEntry>) -> BTreeMap<String, u32> {
    let mut files: BTreeMap<&str, BTreeMap<String, u32>> = BTreeMap::new();
    let mut out = BTreeMap::new();
    for entry in entries.into_iter().filter(|e| is_foundation(e.kind)) {
        let Some(path) = entry.path.as_deref().filter(|path| matches!(ending(path), "css" | "scss" | "less")) else {
            continue;
        };
        let there = files.entry(path).or_insert_with(|| {
            // The path comes from a file of the repository.
            let is_inside = Path::new(path).components().all(|c| matches!(c, std::path::Component::Normal(_)));
            let file = root.join(path);
            let is_small = std::fs::metadata(&file).is_ok_and(|m| m.is_file() && m.len() <= MOST_BYTES);
            let text = (is_inside && is_small).then(|| std::fs::read_to_string(&file).ok()).flatten();
            declared(&text.unwrap_or_default())
        });
        if let Some(line) = there.get(&entry.name) {
            out.insert(entry.id.clone(), *line);
        }
    }
    out
}

/// Where each custom property is first given a value.
fn declared(css: &str) -> BTreeMap<String, u32> {
    let mut out = BTreeMap::new();
    for (at, line) in css.lines().enumerate() {
        for part in line.split(['{', ';']) {
            let Some((name, _)) = part.trim_start().strip_prefix("--").and_then(|part| part.split_once(':')) else {
                continue;
            };
            out.entry(name.trim_end().to_owned()).or_insert(at as u32 + 1);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(css: &str) -> Vec<(DesignKind, String, String)> {
        tokens("src/tokens.css", css).into_iter().map(|t| (t.kind, t.name, t.value)).collect()
    }

    fn kind(name: &str, value: &str) -> Option<DesignKind> {
        kind_of(name, value)
    }

    #[test]
    fn the_page_without_a_theme_gives_the_values() {
        let css = "/* --old: #000; */\n@font-face { src: url(\"data:font/woff2;base64,AA==\") }\n\
            :root, [data-theme=\"dark\"] { --brand: #345; --brand: #456; --soft: color-mix(in srgb, var(--brand) 16%, transparent) }\n\
            :root[data-theme=\"light\"] { --brand: #fff; --only-light: #eee }\n\
            @media (prefers-color-scheme: light) { :root { --brand: #ddd } }\n\
            @layer base { html { --space-2: 8px } }\n.card { --own: #123 }";
        let is = |k, n: &str, v: &str| (k, n.to_owned(), v.to_owned());
        assert_eq!(
            of(css),
            [
                is(DesignKind::Colour, "brand", "#456"),
                is(DesignKind::Colour, "soft", "color-mix(in srgb, #456 16%, transparent)"),
                is(DesignKind::Spacing, "space-2", "8px"),
            ]
        );
        // A file of one theme has no other place for them.
        assert_eq!(of(".dark { --brand: #345 }\n.light { --brand: #fff }"), [is(DesignKind::Colour, "brand", "#345")]);
    }

    #[test]
    fn a_name_and_a_value_say_what_a_token_is() {
        use DesignKind::{Colour, Spacing, Type};
        for (name, value, is) in [
            ("bg-text-search-result", "#114957", Some(Colour)),
            ("glass", "rgb(0 0 0 / 0.5)", Some(Colour)),
            ("syn-comment-style", "normal", None),
            ("shadow-text", "rgb(0, 0, 0) 0 1px 2px", None),
            ("fs-ui", "13px", Some(Type)),
            ("fontSize-body", "1rem", Some(Type)),
            ("fw-code-bold", "700", Some(Type)),
            ("lh-code", "22px", Some(Type)),
            ("agent-chat-line-height", "1.4", Some(Type)),
            ("font-ui", "\"Inter Variable\", Inter, system-ui", Some(Type)),
            ("font-body", "600 15px/20px Inter", Some(Type)),
            ("font-display", "Georgia, serif", Some(Type)),
            ("large-heading", "600 19px/24px Inter, sans-serif", Some(Type)),
            ("line", "1px solid", None),
            ("font-icons", "sans-serif", None),
            ("letter-spacing", "1px", None),
            ("context-size", "12px", Some(Spacing)),
            ("prototype", "12px", None),
            ("text-page", "clamp(20px, 4vw, 28px)", Some(Type)),
            ("sheet", "light-dark(#fff, #000)", Some(Colour)),
            ("font-feature-settings", "\"liga\"", None),
            ("font-variation-settings", "normal", None),
            ("text-gap", "4px", Some(Spacing)),
            ("radius-popup", "8px", Some(Spacing)),
            ("h-button", "28px", None),
            ("z-dialog", "900", None),
            ("font-sans", "var(--from-a-script)", None),
        ] {
            assert_eq!(kind(name, value), is, "{name}: {value}");
        }
    }

    #[test]
    fn tokens_that_name_each_other_end() {
        assert_eq!(of(":root { --a: var(--b) var(--b); --b: var(--a) var(--a); --c: var(--no, #123) }").len(), 1);
    }

    #[test]
    fn a_line_is_the_first_of_its_name() {
        let css = ":root {\n  --a: 1px; --b: 2px;\n}\n.light { --a: 3px }\np { color: var(--c) }";
        assert_eq!(declared(css), BTreeMap::from([("a".to_owned(), 2), ("b".to_owned(), 2)]));
    }

    #[test]
    fn a_reference_and_a_whole_style_are_followed() {
        let json = r##"{"face":{"$value":["Inter","sans-serif"],"$type":"fontFamily"},
            "ink":{"$value":"#111"},"text":{"$value":"{ink}"},
            "title":{"$type":"typography","$value":{"fontFamily":"{face}","fontSize":"19px","fontWeight":600,"lineHeight":1.2}}}"##;
        let all = tokens("tokens.json", json);
        let of = |name: &str| all.iter().find(|t| t.name == name).map(|t| (t.kind, t.value.as_str()));
        assert_eq!(of("text"), Some((DesignKind::Colour, "#111")));
        assert_eq!(of("title"), Some((DesignKind::Type, "600 19px/1.2 Inter, sans-serif")));
    }

    #[test]
    fn exported_tokens_are_read() {
        let json =
            r##"{"colour":{"brand":{"$value":"#112233","$type":"color"}},"body":{"value":"16px","type":"fontSize"}}"##;
        let mut all: Vec<_> = tokens("tokens.json", json).into_iter().map(|t| (t.name, t.kind)).collect();
        all.sort();
        assert_eq!(all, [("body".to_owned(), DesignKind::Type), ("colour-brand".to_owned(), DesignKind::Colour)]);
    }
}
