//! Secrets in the names and contents of files: found, masked, and known again by their digest.
//! What leaves this module holds at most the first four characters of a value.
//!
//! It works on text alone, line by line, so it can miss a password that looks like any other word.
//! Where it has to guess, a file is rather left out once too often.
//!
//! [`mask`] and [`mask_diff`] go by the rules that hold a commit back. What a person watches goes
//! through [`mask_output`] and [`mask_diff_hiding`], which hide more: see `shown.rs`.

use crate::model::{SecretFound, SecretKind};
use crate::setup::{is_secret_file, is_secret_name, looks_secret};
use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap};
use std::ops::Range;

mod shown;
#[cfg(test)]
pub(crate) mod tests;

pub use shown::{Hidden, Masked, hide, mask_diff_hiding, mask_output, settled};

/// Findings listed for one file. The last one stands for all that are over it.
const MOST: usize = 50;
const DOTS: &str = "••••••••";
/// A value beside a telling name is a secret from this length on.
const SHORTEST: usize = 12;
/// The end of a private key is looked for this far, in bytes.
const LONGEST_KEY: usize = 16 * 1024;
/// As much of a line above a hunk Git repeats in its header, in bytes.
const HEADER: usize = 80;

/// Whether a file holds secrets by its name.
pub fn by_name(path: &str) -> bool {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path).to_ascii_lowercase();
    // `secrets.rs` and `credentials.ts` are code about secrets.
    is_secret_file(path) && !((name.starts_with("secrets.") || name.starts_with("credentials.")) && is_code(path))
}

/// Whether a file is source code, by its extension.
pub(crate) fn is_code(path: &str) -> bool {
    const CODE: &[&str] = &[
        "astro", "bash", "c", "cc", "clj", "cpp", "cs", "cshtml", "css", "cts", "cxx", "dart", "ex", "exs", "fs", "go",
        "gradle", "groovy", "h", "hpp", "hs", "html", "http", "java", "jl", "js", "jsx", "kt", "kts", "less", "lua",
        "m", "mjs", "ml", "mm", "mts", "php", "pl", "ps1", "py", "r", "razor", "rb", "rs", "scala", "scss", "sh",
        "sql", "svelte", "swift", "tf", "ts", "tsx", "vb", "vue", "zig", "zsh",
    ];
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    name.rsplit_once('.').is_some_and(|(_, end)| CODE.iter().any(|c| c.eq_ignore_ascii_case(end)))
}

/// Every secret of a file, sorted by line. Lines are 0-based, as everywhere between the host and
/// the page; the page shows them from 1.
pub fn scan(path: &str, text: &str) -> Vec<SecretFound> {
    let mut found: Vec<SecretFound> = by_name(path).then(|| named_file(path, text)).into_iter().collect();
    found.extend(find(text).into_iter().map(|hit| {
        let value = &text[hit.value];
        SecretFound {
            line: u32::try_from(hit.line).unwrap_or(u32::MAX),
            masked: masked(value),
            kind: hit.kind,
            print: print(value),
        }
    }));
    if found.len() > MOST {
        // Allowing what is listed must not allow what is not.
        let rest = found.split_off(MOST - 1);
        let all = rest.iter().map(|f| f.print.as_str()).collect::<Vec<_>>().join(" ");
        found.extend(rest.into_iter().next().map(|f| SecretFound { print: print(&all), ..f }));
    }
    found
}

/// The finding for a file that is a secret by its name. Other content asks again.
pub(crate) fn named_file(path: &str, text: &str) -> SecretFound {
    SecretFound { line: 0, masked: String::new(), kind: SecretKind::FileName, print: print(&format!("{path}\0{text}")) }
}

/// Whether the person said that this value is no secret.
pub fn allowed(found: &SecretFound, prints: &BTreeSet<String>) -> bool {
    prints.contains(&found.print)
}

/// `text` with every value found in its masked form, also where it stands without its name.
pub fn mask(text: &str) -> String {
    let hits = find(text);
    if hits.is_empty() {
        return text.to_owned();
    }
    let mut known = Known::default();
    known.learn(text, &hits);
    redact(text, &hits, &[&known]).text
}

/// [`mask`] for a unified diff: signs, hunk headers and the number of lines stay. Where the whole
/// files are at hand, use [`mask_diff_knowing`].
pub fn mask_diff(diff: &str) -> String {
    mask_diff_knowing(diff, &[])
}

/// [`mask_diff`] that knows the files from their first to their last line: `texts` has both sides
/// of each. A hunk may lack what tells a secret, such as the first line of a private key or the
/// name above a value.
pub fn mask_diff_knowing(diff: &str, texts: &[&str]) -> String {
    mask_sections(diff, texts, None).text
}

/// `hidden`: set where the diff is shown to a person, with the values to hide in it.
fn mask_sections(diff: &str, texts: &[&str], hidden: Option<&Hidden>) -> Masked {
    let shown = hidden.is_some();
    let mut known = Known::default();
    for text in texts {
        known.learn(text, &find_in(text, shown));
    }
    let sections = sections(diff);
    let hits: Vec<Vec<Hit>> = sections.iter().map(|s| find_in(&s.content, shown)).collect();
    for (section, hits) in sections.iter().zip(&hits) {
        known.learn(&section.content, hits);
    }
    let mut all: Vec<&Known> = hidden.map(Hidden::known).unwrap_or_default();
    all.push(&known);
    let mut out = Masked::default();
    let (mut clean, mut from) = (Vec::with_capacity(sections.len()), 0);
    for (section, hits) in sections.iter().zip(&hits) {
        let masked = if shown && section.is_secret_file() {
            section.without_lines()
        } else {
            redact(&section.content, hits, &all)
        };
        out.lines.extend(masked.lines.iter().map(|line| from + line));
        from += section.signs.len() as u32;
        clean.push(section.with(&masked.text));
    }
    out.text = clean.join("\n");
    out
}

/// The part of a unified diff that belongs to each file.
pub(crate) fn per_file(diff: &str) -> Vec<String> {
    sections(diff).iter().map(|s| s.with(&s.content)).filter(|s| !s.trim().is_empty()).collect()
}

fn print(value: &str) -> String {
    blake3::hash(value.as_bytes()).to_hex().to_string()
}

/// The first four characters and always eight dots. Of a short value even four would say too much.
fn masked(value: &str) -> String {
    let start: String = if value.chars().count() < SHORTEST { String::new() } else { value.chars().take(4).collect() };
    format!("{start}{DOTS}")
}

struct Hit {
    line: usize,
    kind: SecretKind,
    value: Range<usize>,
    /// What is masked of it: one part, or the lines of a private key.
    parts: Vec<Range<usize>>,
    /// Hidden here, and elsewhere only when it can't be an ordinary word.
    weak: bool,
}

impl Hit {
    fn new(line: usize, kind: SecretKind, value: Range<usize>) -> Self {
        Self { line, kind, parts: vec![value.clone()], value, weak: false }
    }
}

/// The values found, to mask them wherever they stand again.
#[derive(Default)]
struct Known {
    /// By their first eight bytes, the longest first, each with what is shown for it.
    long: HashMap<[u8; 8], Vec<(String, String)>>,
    /// Shorter ones count as whole words only.
    short: BTreeSet<String>,
    /// The short last lines of private keys count as whole lines only.
    ends: BTreeSet<String>,
}

impl Known {
    fn is_empty(&self) -> bool {
        self.long.is_empty() && self.short.is_empty() && self.ends.is_empty()
    }

    fn learn(&mut self, text: &str, hits: &[Hit]) {
        for hit in hits {
            for part in &hit.parts {
                let value = &text[part.clone()];
                if hit.weak && !shown::is_telling(value) {
                    continue;
                }
                if hit.kind != SecretKind::PrivateKey {
                    self.add(value, masked(value));
                } else if is_key_text(value) {
                    if value.len() < 16 {
                        self.ends.insert(value.to_owned());
                        continue;
                    }
                    self.add(value, DOTS.to_owned());
                    if let Some(start) = value.get(..HEADER) {
                        self.add(start, DOTS.to_owned());
                    }
                }
            }
        }
    }

    fn add(&mut self, value: &str, shown: String) {
        if let Some(start) = value.as_bytes().first_chunk::<8>() {
            let same = self.long.entry(*start).or_default();
            if !same.iter().any(|(v, _)| v == value) {
                same.push((value.to_owned(), shown));
                same.sort_by_key(|(v, _)| Reverse(v.len()));
            }
        } else if value.len() >= 6 || value.bytes().any(|c| c.is_ascii_digit()) {
            self.short.insert(value.to_owned());
        }
    }

    fn again(&self, text: &str) -> Vec<(Range<usize>, String)> {
        let bytes = text.as_bytes();
        let mut out = Vec::new();
        let mut at = 0;
        while !self.long.is_empty() && at + 8 <= bytes.len() {
            let value = self
                .long
                .get(&bytes[at..at + 8])
                .and_then(|values| values.iter().find(|(v, _)| bytes[at..].starts_with(v.as_bytes())));
            if let Some((value, shown)) = value {
                out.push((at..at + value.len(), shown.clone()));
                at += value.len();
            } else {
                at += 1;
            }
        }
        for value in &self.short {
            for (at, _) in text.match_indices(value.as_str()) {
                let end = at + value.len();
                let inside = |n: Option<&u8>| n.is_some_and(u8::is_ascii_alphanumeric);
                if !inside(at.checked_sub(1).and_then(|n| bytes.get(n))) && !inside(bytes.get(end)) {
                    out.push((at..end, masked(value)));
                }
            }
        }
        if !self.ends.is_empty() {
            let mut from = 0;
            for line in text.split('\n') {
                let piece = bare_key(line);
                if self.ends.contains(piece) {
                    let start = from + line.find(piece).unwrap_or(0);
                    out.push((start..start + piece.len(), DOTS.to_owned()));
                }
                from += line.len() + 1;
            }
        }
        out
    }
}

/// Every range replaced is within one line, so the number of lines stays.
fn redact(text: &str, hits: &[Hit], known: &[&Known]) -> Masked {
    let mut spots = Vec::new();
    for hit in hits {
        spots.extend(
            hit.parts.iter().enumerate().map(|(n, part)| {
                (part.clone(), if n == 0 { masked(&text[hit.value.clone()]) } else { DOTS.to_owned() })
            }),
        );
    }
    for known in known.iter().filter(|k| !k.is_empty()) {
        spots.extend(known.again(text));
    }
    spots.sort_by_key(|(range, _)| (range.start, Reverse(range.end)));
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    let mut lines: Vec<u32> = Vec::new();
    let (mut line, mut counted) = (0, 0);
    for (range, shown) in spots {
        if range.end <= at {
            continue;
        }
        line += text[counted..range.start].bytes().filter(|c| *c == b'\n').count() as u32;
        counted = range.start;
        if lines.last() != Some(&line) {
            lines.push(line);
        }
        if range.start >= at {
            out.push_str(&text[at..range.start]);
            out.push_str(&shown);
        }
        at = range.end;
    }
    out.push_str(&text[at..]);
    Masked { text: out, lines }
}

// ---------------------------------------------------------------------------------------------
// Diffs

/// One file of a unified diff, its signs apart from its text.
#[derive(Default)]
struct Section<'a> {
    signs: Vec<&'a str>,
    content: String,
    hunks: bool,
}

impl Section<'_> {
    fn with(&self, content: &str) -> String {
        let lines = self.signs.iter().zip(content.split('\n')).map(|(sign, line)| format!("{sign}{line}"));
        lines.collect::<Vec<_>>().join("\n")
    }

    /// Whether the file it is about holds secrets by its name, before or after the change.
    fn is_secret_file(&self) -> bool {
        let head = self.signs.iter().zip(self.content.split('\n')).take_while(|(sign, _)| !sign.starts_with("@@"));
        head.filter(|(sign, _)| sign.is_empty()).any(|(_, line)| {
            let name = ["--- ", "+++ ", "rename from ", "rename to "].iter().find_map(|start| line.strip_prefix(start));
            name.is_some_and(|name| by_name(name.split('\t').next().unwrap_or(name).trim_matches('"')))
        })
    }

    /// Its content with nothing left of the lines of the file.
    fn without_lines(&self) -> Masked {
        let mut out = Masked::default();
        let mut inside = false;
        let lines = self.signs.iter().zip(self.content.split('\n')).enumerate().map(|(n, (sign, line))| {
            let header = sign.starts_with("@@");
            inside |= header;
            if !inside || line.is_empty() {
                return line;
            }
            out.lines.push(n as u32);
            if header { "" } else { DOTS }
        });
        let text = lines.collect::<Vec<_>>().join("\n");
        out.text = text;
        out
    }
}

fn sections(diff: &str) -> Vec<Section<'_>> {
    let mut out: Vec<Section<'_>> = Vec::new();
    // Lines the hunk still has: a removed line may look like a header.
    let (mut old, mut new) = (0u64, 0u64);
    for line in diff.split('\n') {
        let inside = old > 0 || new > 0;
        let mut starts = out.is_empty();
        let mut hunk_starts = false;
        let sign = match line.as_bytes().first() {
            Some(b' ') if inside => {
                (old, new) = (old.saturating_sub(1), new.saturating_sub(1));
                1
            }
            None if inside => {
                (old, new) = (old.saturating_sub(1), new.saturating_sub(1));
                0
            }
            Some(b'+') if new > 0 => {
                new -= 1;
                1
            }
            Some(b'-') if old > 0 => {
                old -= 1;
                1
            }
            Some(b'\\') if line.starts_with("\\ ") => line.len(),
            _ => {
                (old, new) = (0, 0);
                if let Some((was, is, end)) = hunk(line) {
                    (old, new) = (was, is);
                    hunk_starts = true;
                    end
                } else {
                    let file = line.starts_with("--- ") || line.starts_with("+++ ");
                    starts |=
                        line.starts_with("diff ") || (line.starts_with("--- ") && out.last().is_some_and(|s| s.hunks));
                    usize::from(!file && line.starts_with(['+', '-']))
                }
            }
        };
        if starts {
            out.push(Section::default());
        }
        if let Some(section) = out.last_mut() {
            if !section.signs.is_empty() {
                section.content.push('\n');
            }
            section.hunks |= hunk_starts;
            section.signs.push(&line[..sign]);
            section.content.push_str(&line[sign..]);
        }
    }
    out
}

/// The old and new line counts of a hunk header, and where the text after it begins.
fn hunk(line: &str) -> Option<(u64, u64, usize)> {
    let rest = line.strip_prefix("@@ -")?;
    let at = rest.find(" @@")?;
    let (old, new) = rest[..at].split_once(" +")?;
    let count = |range: &str| range.split_once(',').map_or(Some(1), |(_, n)| n.parse().ok());
    Some((count(old)?, count(new)?, "@@ -".len() + at + " @@".len()))
}

// ---------------------------------------------------------------------------------------------
// Finding

fn find(text: &str) -> Vec<Hit> {
    find_in(text, false)
}

/// `shown`: also what is only hidden where a person watches.
fn find_in(text: &str, shown: bool) -> Vec<Hit> {
    let mut lines: Vec<(usize, &str)> = Vec::new();
    let mut at = 0;
    for line in text.split('\n') {
        lines.push((at, line));
        at += line.len() + 1;
    }
    let mut hits = private_keys(text, &lines);
    let mut told = None;
    for (n, (base, line)) in lines.iter().enumerate() {
        let mut found = Found { line: n, base: *base, hits: &mut hits, shown };
        tokens(line, &mut found);
        links(line, &mut found);
        schemes(line, &mut found);
        if let Some(named) = named(line, &mut found, &mut told) {
            beside(line, named, &mut found);
        }
        if shown {
            shown::more(line, &mut found);
        }
    }
    hits.sort_by_key(|h| (h.value.start, Reverse(h.value.end)));
    let mut end = 0;
    hits.retain(|h| {
        let more = h.value.end > end;
        end = end.max(h.value.end);
        // A value inside a longer find may stand alone somewhere else.
        more || (shown && !h.weak)
    });
    hits
}

/// Where the findings of one line go.
struct Found<'a> {
    line: usize,
    base: usize,
    hits: &'a mut Vec<Hit>,
    shown: bool,
}

impl Found<'_> {
    fn push(&mut self, kind: SecretKind, at: Range<usize>) {
        self.hits.push(Hit::new(self.line, kind, self.base + at.start..self.base + at.end));
    }

    fn push_weak(&mut self, kind: SecretKind, at: Range<usize>) {
        self.push(kind, at);
        if let Some(hit) = self.hits.last_mut() {
            hit.weak = true;
        }
    }
}

const BEGIN: &str = "-----BEGIN ";
const END: &str = "-----END ";

fn private_keys(text: &str, lines: &[(usize, &str)]) -> Vec<Hit> {
    let line_of = |at: usize| lines.partition_point(|(start, _)| *start <= at).saturating_sub(1);
    let mut out = Vec::new();
    let mut closed = BTreeSet::new();
    let mut done = 0;
    for (at, _) in text.match_indices(BEGIN) {
        let Some(head) = marker(&text[at..]).filter(|_| at >= done) else { continue };
        let body = at + head;
        let window = &text[body..text.floor_char_boundary(body + LONGEST_KEY)];
        let end = window.find(END).filter(|e| !window[..*e].contains(BEGIN));
        let inner = &window[..end.unwrap_or(window.len())];
        // Without the start of a key it is only code that knows the marker.
        let Some(first) = inner
            .split('\n')
            .flat_map(|line| line.split("\\n"))
            .map(|piece| bare_key(piece.trim_end_matches("\\r")))
            .find(|piece| !piece.is_empty() && !piece.contains(": "))
            .filter(|piece| piece.len() >= 16 && is_key_text(piece))
        else {
            continue;
        };
        let stop = body + end.unwrap_or_else(|| unclosed(window, window.find(first).unwrap_or(0)));
        let parts = key_parts(text, body..stop);
        if let (Some(from), Some(to)) = (parts.first(), parts.last()) {
            out.push(Hit {
                line: line_of(at),
                kind: SecretKind::PrivateKey,
                value: from.start..to.end,
                parts,
                weak: false,
            });
            closed.extend(end.map(|e| body + e));
            done = stop;
        }
    }
    // A diff may show only the end of one.
    for (at, _) in text.match_indices(END) {
        if closed.contains(&at) || marker(&text[at..]).is_none() {
            continue;
        }
        let last = line_of(at);
        let first = (0..last)
            .rev()
            .take(400)
            .take_while(|n| {
                let piece = bare_key(lines[*n].1);
                !piece.is_empty() && is_key_text(piece)
            })
            .last();
        let Some(first) = first else { continue };
        let parts = key_parts(text, lines[first].0..lines[last].0);
        if let (Some(from), Some(to)) = (parts.first(), parts.last())
            && parts.iter().any(|p| p.len() >= 16 && text[p.clone()].bytes().any(|c| c.is_ascii_digit()))
        {
            out.push(Hit { line: first, kind: SecretKind::PrivateKey, value: from.start..to.end, parts, weak: false });
        }
    }
    out
}

/// The length of a `-----BEGIN … PRIVATE KEY…-----` or its end.
fn marker(rest: &str) -> Option<usize> {
    let head = &rest[..rest.floor_char_boundary(80)];
    let end = 5 + head[5..].find("-----")?;
    (head[..end].contains("PRIVATE KEY") && !head[..end].contains('\n')).then_some(end + 5)
}

fn bare_key(line: &str) -> &str {
    // The signs of a diff do not belong to it.
    line.trim_matches(|c: char| c.is_whitespace() || "\"'`,;+-\\".contains(c))
}

fn is_key_text(piece: &str) -> bool {
    piece.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'='))
}

/// Where a key without its last line ends. `from`: where its text begins.
fn unclosed(window: &str, from: usize) -> usize {
    let mut stop = window[from..].find(['"', '\'', '\n']).map_or(window.len(), |n| from + n);
    for (n, line) in window[stop..].split_inclusive('\n').enumerate() {
        let piece = bare_key(line);
        if (piece.is_empty() && n > 0) || !is_key_text(piece) {
            break;
        }
        stop += line.len();
        if !piece.is_empty() && piece.len() < 16 {
            break;
        }
    }
    stop
}

fn key_parts(text: &str, range: Range<usize>) -> Vec<Range<usize>> {
    let mut at = range.start;
    let mut out = Vec::new();
    for line in text[range].split('\n') {
        // A key in one string has its line ends written as `\n`.
        let mut from = at;
        for piece in line.split("\\n") {
            let inner = bare_key(piece);
            if !inner.is_empty() {
                let start = from + piece.find(inner).unwrap_or(0);
                out.push(start..start + inner.len());
            }
            from += piece.len() + 2;
        }
        at += line.len() + 1;
    }
    out
}

fn is_word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.')
}

/// The runs of bytes that `is` holds for.
fn runs(line: &str, is: impl Fn(u8) -> bool) -> impl Iterator<Item = Range<usize>> {
    let bytes = line.as_bytes();
    let mut at = 0;
    std::iter::from_fn(move || {
        let start = at + bytes[at..].iter().position(|c| is(*c))?;
        let end = bytes[start..].iter().position(|c| !is(*c)).map_or(bytes.len(), |n| start + n);
        at = end;
        Some(start..end)
    })
}

/// Tokens that say by their first letters what they are.
fn tokens(line: &str, found: &mut Found<'_>) {
    for run in runs(line, is_word) {
        let bytes = line.as_bytes();
        let start = run
            .clone()
            .filter(|n| *n == run.start || !bytes[n - 1].is_ascii_alphanumeric())
            .find(|n| is_token(&line[*n..run.end]));
        let Some(start) = start else { continue };
        let mut end = start + line[start..run.end].trim_end_matches('.').len();
        if line[start..].starts_with("whsec_") {
            end += bytes[end..].iter().take_while(|c| is_word(**c) || matches!(c, b'+' | b'/' | b'=')).count();
        }
        found.push(SecretKind::Token, start..end);
    }
}

fn is_token(word: &str) -> bool {
    /// Shapes [`looks_secret`] does not know, with their shortest length.
    const MORE: &[(&str, usize)] = &[
        ("SG.", 40),
        ("AGE-SECRET-KEY-", 40),
        ("ATATT", 40),
        ("dop_v1_", 40),
        ("glptt-", 24),
        ("hf_", 30),
        ("shpat_", 30),
        ("xoxe-", 24),
        ("xoxs-", 24),
    ];
    let known = looks_secret(word) || MORE.iter().any(|(start, least)| word.len() >= *least && word.starts_with(start));
    if !known && !is_jwt(word) {
        return false;
    }
    let head = &word[..word.len().min(200)];
    // An id of a cloud key has exactly this form. Names such as `npm_config_registry` or
    // `sk-cube-grid` begin like a token but have no such part.
    let cloud = (head.starts_with("AKIA") || head.starts_with("ASIA"))
        && head.len() == 20
        && head.bytes().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    cloud
        || head.split(|c: char| !c.is_ascii_alphanumeric()).any(|part| {
            let letters = part.bytes().filter(u8::is_ascii_alphabetic).count();
            part.len() >= 10 && distinct(part) > 5 && (letters < part.len() || is_humped(part))
        })
}

fn is_jwt(word: &str) -> bool {
    word.starts_with("eyJ") && word.len() >= 40 && {
        let mut parts = word.split('.');
        (0..3).all(|_| parts.next().is_some_and(|p| p.len() >= 10))
    }
}

/// Passwords that every manual writes, and that open nothing.
const DEFAULTS: &[&str] =
    &["admin", "guest", "pass", "password", "postgres", "root", "secret", "test", "user", "mysql", "rabbitmq", "minio"];

/// Passwords and tokens inside an address.
fn links(line: &str, found: &mut Found<'_>) {
    for (at, _) in line.match_indices("://") {
        let from = at + 3;
        let rest = &line[from..];
        let end = rest
            .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '`' | '/' | '?' | '#' | '\\'))
            .unwrap_or(rest.len());
        if let Some(login) = rest[..end].rfind('@').map(|n| &rest[..n]) {
            if let Some((user, password)) = login.split_once(':') {
                let start = from + user.len() + 1;
                if password.len() >= 3
                    && password != user
                    && !password.contains('{')
                    && !DEFAULTS.contains(&password.to_ascii_lowercase().as_str())
                    && !is_placeholder(password)
                {
                    found.push(SecretKind::Password, start..start + password.len());
                }
            } else if login.len() >= 16 && is_random(login) {
                found.push(SecretKind::Token, from..from + login.len());
            }
        }
        // The last part of the address of a chat hook is all it takes to write there.
        if ["hooks.slack.com/services/", "discord.com/api/webhooks/", "discordapp.com/api/webhooks/"]
            .iter()
            .any(|h| rest.starts_with(h))
        {
            let len = rest.bytes().take_while(|c| is_word(*c) || *c == b'/').count();
            let path = rest[..len].trim_end_matches(['/', '.']);
            let start = path.rfind('/').map_or(0, |n| n + 1);
            if path.len() - start >= 16 && distinct(&path[start..]) > 5 {
                found.push(SecretKind::Token, from + start..from + path.len());
            }
        }
    }
}

/// `Authorization: Bearer …` and `Basic …`.
fn schemes(line: &str, found: &mut Found<'_>) {
    for (scheme, basic) in [("Bearer ", false), ("bearer ", false), ("Basic ", true), ("basic ", true)] {
        for (at, _) in line.match_indices(scheme) {
            let start = at + scheme.len();
            let end = bare_end(line, start, false);
            let value = &line[start..end];
            let is = if basic {
                is_random(value) || value.ends_with('=')
            } else {
                value.bytes().any(|c| c.is_ascii_digit())
                    || (line[..at].contains("uthorization") && !is_label(value) && !is_expression(value))
            };
            if is && value.len() >= SHORTEST && !is_placeholder(value) {
                found.push(SecretKind::Token, start..end);
            }
        }
    }
}

/// What a name says about the value beside it.
#[derive(Clone, Copy)]
struct Says {
    kind: SecretKind,
    /// `password`, `token`, `secret`. A mere `key` is a secret only when its value looks random.
    sure: bool,
}

fn says(word: &str) -> Option<Says> {
    const KEYS: &[&str] =
        &["key", "keys", "pat", "auth", "authorization", "sig", "salt", "credentials", "creds", "pass"];
    /// `cacheKey`, `PRIMARY_KEY`: keys that open nothing.
    const NOT_KEYS: &[&str] = &[
        "cache",
        "primary",
        "foreign",
        "query",
        "sort",
        "partition",
        "row",
        "idempotency",
        "translation",
        "i18n",
        "message",
        "lookup",
        "group",
        "item",
        "map",
        "hot",
        "shortcut",
        "registry",
        "object",
        "dedupe",
        "issue",
        "project",
        "ticket",
        "public",
    ];
    const LOGINS: &[&str] =
        &["db", "database", "user", "smtp", "mail", "ftp", "admin", "root", "sql", "redis", "basic", "proxy"];
    if word.len() > 80 || !word.bytes().all(is_name) {
        return None;
    }
    let name = word
        .trim_start_matches(|c: char| !c.is_ascii_alphanumeric())
        .trim_end_matches(|c: char| !c.is_ascii_alphabetic());
    let words = words(name);
    let last = words.last()?.as_str();
    let before = words.len().checked_sub(2).map_or("", |n| words[n].as_str());
    let flat = words.concat();
    // Part of the name of every .NET library.
    if flat.contains("publickey") {
        return None;
    }
    let login = last == "pass" && (LOGINS.contains(&before) || !name.bytes().any(|c| c.is_ascii_lowercase()));
    let sure = is_secret_name(name) || ["pwd", "passphrase", "passcode"].contains(&last) || login;
    let kind = if flat.contains("pass") || last == "pwd" { SecretKind::Password } else { SecretKind::Token };
    (sure || (KEYS.contains(&last) && !NOT_KEYS.contains(&before))).then_some(Says { kind, sure })
}

fn is_name(c: u8) -> bool {
    is_word(c) || c == b'$'
}

/// `PaymentsKey`, `payments-key`: "payments", "key".
fn words(name: &str) -> Vec<String> {
    let bytes = name.as_bytes();
    let mut out: Vec<String> = Vec::new();
    let mut fresh = true;
    for (n, c) in bytes.iter().enumerate() {
        if !c.is_ascii_alphanumeric() {
            fresh = true;
            continue;
        }
        let before = n.checked_sub(1).map(|b| bytes[b]);
        let hump = c.is_ascii_uppercase()
            && before.is_some_and(|b| {
                b.is_ascii_lowercase()
                    || b.is_ascii_digit()
                    || (b.is_ascii_uppercase() && bytes.get(n + 1).is_some_and(u8::is_ascii_lowercase))
            });
        if fresh || hump {
            out.push(String::new());
            fresh = false;
        }
        if let Some(word) = out.last_mut() {
            word.push(char::from(c.to_ascii_lowercase()));
        }
    }
    out
}

#[derive(Clone, Copy, PartialEq)]
enum Form {
    /// A line of a settings file: `NAME=value`.
    Setting,
    Quoted,
    /// Without quotes, so in code it may be an expression.
    Bare,
    /// `Password=…;` in a connection string.
    Connection,
}

/// Values beside a telling name. Answers where the first such name of the line ends. `told`: the
/// line that named the value of a line after it (`name: API_TOKEN`, then `value: …`).
fn named(line: &str, found: &mut Found<'_>, told: &mut Option<(usize, Says)>) -> Option<usize> {
    const LABELS: &[&str] = &["key", "name", "id", "variable", "header"];
    const HOLDERS: &[&str] = &["value", "val", "default"];
    let connection = line.contains('=') && {
        let low = line.to_ascii_lowercase();
        ["server=", "host=", "data source=", "endpoint=", "user id=", "uid=", "username="]
            .iter()
            .any(|c| low.contains(c))
    };
    let bytes = line.as_bytes();
    let mut first = None;
    let mut at = 0;
    while let Some(start) = bytes[at..].iter().position(|c| is_name(*c)).map(|n| at + n) {
        let end = bytes[start..].iter().position(|c| !is_name(*c)).map_or(bytes.len(), |n| start + n);
        at = end;
        let word = &line[start..end];
        let is = |list: &[&str]| list.iter().any(|w| w.eq_ignore_ascii_case(word));
        let own = says(word);
        if own.is_some() {
            first.get_or_insert(end);
        }
        let label = is(LABELS);
        let holder = is(HOLDERS).then_some(*told).flatten().filter(|(n, _)| found.line - n <= 2).map(|(_, s)| s);
        let says_so = own.or(holder);
        if says_so.is_none() && !label {
            continue;
        }
        let Some((value, form)) = value_after(line, start, end, connection && own.is_some_and(|s| s.sure)) else {
            continue;
        };
        let text = &line[value.clone()];
        if let Some(s) = says_so
            && is_secret(s, text, form)
        {
            at = value.end;
            found.push(s.kind, value);
        } else if let Some(s) = says_so.filter(|s| found.shown && shown::is_shown(*s, text, form)) {
            at = value.end;
            found.push_weak(s.kind, value);
        } else if label && let Some(s) = says(text) {
            first.get_or_insert(value.end);
            *told = Some((found.line, s));
            at = value.end;
        } else {
            if let Some(s) = own
                && (text.is_empty() || text.starts_with('{'))
            {
                *told = Some((found.line, s));
            }
            at = value.start;
        }
    }
    first
}

fn past_spaces(bytes: &[u8], at: usize) -> usize {
    at + bytes[at.min(bytes.len())..].iter().take_while(|c| matches!(c, b' ' | b'\t')).count()
}

fn is_quote(c: Option<&u8>) -> bool {
    matches!(c, Some(b'"' | b'\'' | b'`'))
}

/// The value that belongs to the name at `start..end`.
fn value_after(line: &str, start: usize, end: usize, connection: bool) -> Option<(Range<usize>, Form)> {
    let bytes = line.as_bytes();
    let word = &line[start..end];
    let lead = line[..start].trim();
    // <Password>…</Password>
    if lead.ends_with('<') && bytes.get(end) == Some(&b'>') {
        let len = line[end + 1..].find("</")?;
        return Some((end + 1..end + 1 + len, Form::Quoted));
    }
    if bytes.get(end) == Some(&b' ') {
        if word.starts_with("--") {
            return plain_value(line, end + 1, false);
        }
        // machine … login … password …
        if word == "password" && lead.contains("login ") {
            return plain_value(line, end + 1, true);
        }
    }
    // NAME=value and nothing else on the line.
    if bytes.get(end) == Some(&b'=')
        && bytes.get(end + 1).is_some_and(|c| !c.is_ascii_whitespace() && *c != b'=')
        && !is_quote(bytes.get(end + 1))
        && (lead.ends_with(" -e")
            || ["", "export", "set", "SET", "ENV", "ARG", "-", "- \"", "- '", "-e", "declare -x"].contains(&lead))
        && (!word.bytes().any(|c| c.is_ascii_lowercase()) || word.contains('.'))
        && !line.trim_end().ends_with([';', ','])
    {
        let from = end + 1;
        let len = line[from..].find(char::is_whitespace).unwrap_or(line.len() - from);
        let mut value = &line[from..from + len];
        if lead.ends_with(['"', '\'']) {
            value = value.trim_end_matches(['"', '\'']);
        }
        return Some((from..from + value.len(), Form::Setting));
    }
    let mut at = end + bytes[end..].iter().take_while(|c| **c == b'\\').count();
    let quoted = is_quote(bytes.get(at));
    at += usize::from(quoted);
    at += usize::from(bytes.get(at) == Some(&b']'));
    at = past_spaces(bytes, at);
    if bytes.get(at) == Some(&b'?') && bytes.get(at + 1) == Some(&b':') {
        at += 1;
    }
    match bytes.get(at)? {
        b'=' => at += bytes[at..].iter().take_while(|c| matches!(c, b'=' | b'>')).count(),
        b'!' if bytes.get(at + 1) == Some(&b'=') => {
            at += 1 + bytes[at + 1..].iter().take_while(|c| **c == b'=').count();
        }
        b':' => {
            at += 1;
            match bytes.get(at) {
                Some(b':') => return None,
                Some(b'=') => at += 1,
                _ => at = past_type(bytes, at),
            }
        }
        // setHeader("X-Api-Key", "…") and withPassword("…")
        b',' if quoted => at = Some(past_spaces(bytes, at + 1)).filter(|n| is_quote(bytes.get(*n)))?,
        b'(' => at = Some(past_spaces(bytes, at + 1)).filter(|n| is_quote(bytes.get(*n)))?,
        _ => return None,
    }
    plain_value(line, at, connection)
}

/// Behind the type in `token: string = "…"`.
fn past_type(bytes: &[u8], at: usize) -> usize {
    let from = past_spaces(bytes, at);
    if is_quote(bytes.get(from)) {
        return at;
    }
    let len = bytes[from.min(bytes.len())..]
        .iter()
        .take(60)
        .take_while(|c| c.is_ascii_alphanumeric() || b"_<>?&|[].: '".contains(c))
        .count();
    let next = bytes.get(from + len + 1);
    if len > 0 && bytes.get(from + len) == Some(&b'=') && (next == Some(&b' ') || is_quote(next)) {
        from + len + 1
    } else {
        at
    }
}

fn plain_value(line: &str, at: usize, connection: bool) -> Option<(Range<usize>, Form)> {
    let bytes = line.as_bytes();
    let mut at = past_spaces(bytes, at);
    let escapes = bytes[at.min(bytes.len())..].iter().take_while(|c| **c == b'\\').count();
    at += escapes;
    // b"…", r#"…", $"…", &"…"
    let mark = bytes[at.min(bytes.len())..]
        .iter()
        .take(3)
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, b'@' | b'$' | b'#' | b'&'))
        .count();
    let filled = bytes[at.min(bytes.len())..].iter().take(mark).any(|c| matches!(c, b'$' | b'f' | b'F'));
    if mark > 0 && is_quote(bytes.get(at + mark)) {
        at += mark;
    }
    let Some(quote) = bytes.get(at).filter(|c| is_quote(Some(*c))) else {
        // `token=token=…`: the value belongs to the name inside.
        let len = bytes[at.min(bytes.len())..].iter().take_while(|c| is_name(**c)).count();
        if len > 0
            && bytes.get(at + len) == Some(&b'=')
            && bytes.get(at + len + 1).is_some_and(|c| *c != b'=')
            && says(&line[at..at + len]).is_some()
        {
            return None;
        }
        let end = bare_end(line, at.min(line.len()), connection);
        return Some((at.min(line.len())..end, if connection { Form::Connection } else { Form::Bare }));
    };
    let mut from = at + 1;
    if bytes.get(from) == Some(quote) && bytes.get(from + 1) == Some(quote) {
        from += 2;
    }
    let mut to = from;
    while to < bytes.len() && bytes[to] != *quote {
        if bytes[to] == b'\\' {
            if escapes > 0 && bytes.get(to + 1) == Some(quote) {
                break;
            }
            to += 1;
        }
        to += 1;
    }
    let to = to.min(bytes.len());
    if filled && line[from..to].contains('{') {
        return None;
    }
    Some((from..to, Form::Quoted))
}

fn bare_end(line: &str, from: usize, connection: bool) -> usize {
    let ends = |c: char| {
        c.is_whitespace()
            || matches!(c, '"' | '\'' | ';')
            || (!connection && matches!(c, ',' | ')' | ']' | '}' | '<' | '&' | '`'))
    };
    line[from..].find(ends).map_or(line.len(), |n| from + n)
}

/// Random-looking words on a line that speaks of a key, such as `the payments key is …`.
fn beside(line: &str, named: usize, found: &mut Found<'_>) {
    let bytes = line.as_bytes();
    let mut seen = 0;
    let mut address = false;
    for run in runs(line, |c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'=' | b'_' | b'-')) {
        // An address ends at a space or a quote.
        for (n, c) in bytes[seen..run.start].iter().enumerate() {
            if c.is_ascii_whitespace() || is_quote(Some(c)) {
                address = false;
            } else if *c == b':' && bytes[seen + n + 1..].starts_with(b"//") {
                address = true;
            }
        }
        seen = run.end;
        let word = line[run.clone()].trim_matches(['/', '=', '-']);
        let hash = ["sha1-", "sha256-", "sha384-", "sha512-"].iter().any(|h| word.starts_with(h))
            || ["h1:", "sha1:", "sha256:", "sha384:", "sha512:", "md5:"].iter().any(|h| line[..run.start].ends_with(h))
            || word.bytes().all(|c| c.is_ascii_hexdigit());
        if run.start >= named && !address && !hash && word.len() >= 20 && is_random(word) {
            let start = run.start + line[run.clone()].find(word).unwrap_or(0);
            // The padding belongs to it.
            let end = run.end.max(start + word.len());
            found.push(SecretKind::LooksRandom, start..end);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// What a value looks like

fn is_secret(says: Says, value: &str, form: Form) -> bool {
    let count = value.chars().count();
    if form == Form::Connection {
        return count >= 3 && !DEFAULTS.contains(&value.to_ascii_lowercase().as_str()) && !is_placeholder(value);
    }
    if count < SHORTEST || value.contains("://") || is_placeholder(value) || is_path(value) || value.contains(BEGIN) {
        return false;
    }
    let digit = value.bytes().any(|c| c.is_ascii_digit());
    if value.contains(char::is_whitespace) {
        // Words for people, unless one of them is none.
        return value.split_whitespace().any(is_random)
            || (says.kind == SecretKind::Password
                && digit
                && value.contains(['@', '#', '$', '%', '^', '&', '*', '+', '=', '~']));
    }
    if !says.sure {
        return is_random(value) || (!is_guid(value) && has_mixed_part(value));
    }
    if is_label(value) {
        return false;
    }
    let mixed = is_random(value) || has_mixed_part(value);
    let parted = value.contains(['-', '_', '.', ':', '/']);
    match form {
        Form::Setting | Form::Connection => true,
        // `token: "--color-text"`, `secret: "orders-db"`: a name of something, never a token.
        _ if says.kind == SecretKind::Token && parted && !mixed && !is_guid(value) => false,
        Form::Quoted => digit || !value.chars().any(|c| c.is_alphabetic() && !c.is_ascii()),
        Form::Bare if is_expression(value) => false,
        Form::Bare if value.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.' | b'$' | b'#')) => {
            // `password: correcthorsebattery` in a settings file, but not `password: hashedPassword`.
            mixed
                || is_guid(value)
                || (says.kind == SecretKind::Password && value.bytes().all(|c| c.is_ascii_lowercase()))
        }
        Form::Bare => digit && value.bytes().any(|c| c.is_ascii_alphabetic()),
    }
}

/// A call, an index or another piece of code.
fn is_expression(value: &str) -> bool {
    let open = value.find(['(', '[']).is_some_and(|at| {
        at > 0 && value[..at].bytes().all(|c| is_name(c) || matches!(c, b':' | b'?' | b'!' | b'&' | b'<' | b'>' | b'#'))
    });
    open || ["->", "=>", "::", "??", "&&", "||", "?."].iter().any(|s| value.contains(s))
}

fn is_path(value: &str) -> bool {
    ["/", "./", "../", "~/"].iter().any(|s| value.starts_with(s)) && !is_random(value)
}

/// `access_token_name`, `auth.reset-password`: the name of a secret, not one.
fn is_label(value: &str) -> bool {
    value.bytes().all(|c| c.is_ascii_alphabetic() || b"_-.:/".contains(&c)) && !is_humped(value) && {
        let low = value.to_ascii_lowercase();
        ["password", "passwd", "secret", "token", "key", "credential", "auth"].iter().any(|w| low.contains(w))
    }
}

/// Stands for a value, or is one that was masked.
fn is_placeholder(value: &str) -> bool {
    const WORDS: &[&str] = &[
        "changeme",
        "change-me",
        "change_me",
        "replace",
        "placeholder",
        "example",
        "xxx",
        "***",
        "...",
        "…",
        "your",
        "todo",
        "dummy",
        "sample",
        "redacted",
        "removed",
        "insert",
        "undefined",
    ];
    if stands_for(value) || distinct(value) < 4 || (value.len() >= 6 && "12345678901234567890".contains(value)) {
        return true;
    }
    let low = value.to_lowercase();
    WORDS.iter().any(|w| low.contains(w)) && !is_random(value)
}

/// Is a variable, a gap to fill in, or was masked.
fn stands_for(value: &str) -> bool {
    if value.contains('•')
        || ["${", "{{", "#{", "$(", "<%"].iter().any(|s| value.contains(s))
        || value.starts_with('{')
        || (value.starts_with('<') && value.ends_with('>'))
        || (value.starts_with('%') && value.ends_with('%'))
    {
        return true;
    }
    value.strip_prefix('$').is_some_and(|name| {
        !name.is_empty()
            && (name.bytes().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_')
                || name.bytes().all(|c| c.is_ascii_alphabetic() || matches!(c, b'_' | b'.' | b':')))
    })
}

fn is_guid(value: &str) -> bool {
    let value = value.trim_matches(['{', '}']);
    value.len() == 36
        && value.bytes().enumerate().all(
            |(n, c)| {
                if matches!(n, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() }
            },
        )
}

fn distinct(value: &str) -> usize {
    value.chars().take(200).collect::<BTreeSet<_>>().len()
}

/// A run of at least 12 letters and digits with three of each.
fn has_mixed_part(value: &str) -> bool {
    value.split(|c: char| !c.is_ascii_alphanumeric()).any(|part| {
        let digits = part.bytes().filter(u8::is_ascii_digit).count();
        part.len() >= SHORTEST && digits >= 3 && part.len() - digits >= 3
    })
}

/// Changes between small and capital letters more often than words do.
fn is_humped(value: &str) -> bool {
    let humps = value.as_bytes().windows(2).filter(|w| w[0].is_ascii_lowercase() && w[1].is_ascii_uppercase()).count();
    value.len() >= 20 && humps * 9 >= value.len() * 2
}

/// Whether a machine made it: letters and digits take turns more often than in a name.
fn is_random(value: &str) -> bool {
    if value.len() < SHORTEST || value.contains(char::is_whitespace) || is_guid(value) {
        return false;
    }
    let (mut all_turns, mut all_digits) = (0, 0);
    let part = value.split(|c: char| !c.is_ascii_alphanumeric()).any(|part| {
        let digits = part.bytes().filter(u8::is_ascii_digit).count();
        let letters = part.len() - digits;
        let turns = part.as_bytes().windows(2).filter(|w| w[0].is_ascii_digit() != w[1].is_ascii_digit()).count();
        all_turns += turns;
        all_digits += digits;
        part.len() >= 8 && digits >= 2 && letters >= 3 && turns >= 3 || part.len() >= 16 && digits >= 4 && letters >= 4
    });
    part || (all_turns >= 6 && all_digits >= 4) || is_humped(value)
}
