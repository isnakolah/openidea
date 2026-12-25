//! Files that are no code: JSON, YAML, XML and properties, as a flat list of what each says and where.
//! They are read by their form and forgiving: half a file gives half the list.

use super::source::{line_of, line_starts};

/// Deeper than this nobody writes by hand.
const DEEP: usize = 64;

pub(super) struct Plain {
    pub(super) path: String,
    pub(super) text: String,
    starts: Vec<usize>,
}

/// One value with the names that lead to it. An item of a list is `#0`, `#1`…
#[derive(Debug, PartialEq)]
pub(super) struct Entry {
    pub(super) path: Vec<String>,
    pub(super) value: String,
    pub(super) at: usize,
}

impl Entry {
    /// Its path as `a/b/c`.
    pub(super) fn key(&self) -> String {
        self.path.join("/")
    }

    pub(super) fn name(&self) -> &str {
        self.path.last().map_or("", String::as_str)
    }
}

pub(super) struct Tag {
    pub(super) name: String,
    /// The names of the elements around it, the outermost first.
    pub(super) inside: Vec<String>,
    pub(super) attributes: Vec<(String, String)>,
    pub(super) text: String,
    pub(super) at: usize,
}

impl Tag {
    pub(super) fn attribute(&self, name: &str) -> Option<&str> {
        self.attributes.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }
}

impl Plain {
    pub(super) fn new(path: String, text: String) -> Self {
        let starts = line_starts(&text);
        Self { path, text, starts }
    }

    /// The last part of its path.
    pub(super) fn name(&self) -> &str {
        self.path.rsplit('/').next().unwrap_or(&self.path)
    }

    /// 0-based.
    pub(super) fn line(&self, at: usize) -> u32 {
        (self.starts.partition_point(|s| *s <= at) - 1) as u32
    }

    pub(super) fn line_text(&self, line: u32) -> &str {
        line_of(&self.text, &self.starts, line)
    }

    /// Where `what` stands in quotes, else on the first line.
    pub(super) fn quoted(&self, what: &str) -> usize {
        ['"', '\''].iter().find_map(|q| self.text.find(&format!("{q}{what}{q}"))).unwrap_or(0)
    }

    /// The byte offset of a UTF-16 one.
    #[allow(clippy::wrong_self_convention)] // Reads `self.text`: the offset in it of a UTF-16 one.
    pub(super) fn from_utf16(&self, at: u32) -> usize {
        let mut units = 0;
        for (n, c) in self.text.char_indices() {
            if units >= at {
                return n;
            }
            units += c.len_utf16() as u32;
        }
        self.text.len()
    }

    /// JSON, also with comments.
    pub(super) fn json(&self) -> Vec<Entry> {
        let b = self.text.as_bytes();
        let mut out = Vec::new();
        // The names that lead here; an object has its own only once it was read.
        let mut path: Vec<String> = Vec::new();
        // For each open bracket: the next item of a list, or `None` for an object.
        let mut open: Vec<Option<usize>> = Vec::new();
        let mut key: Option<(String, usize)> = None;
        let mut i = 0;
        while i < b.len() {
            let c = b[i];
            match c {
                b'/' if b.get(i + 1) == Some(&b'/') => {
                    i = b[i..].iter().position(|c| *c == b'\n').map_or(b.len(), |n| i + n);
                    continue;
                }
                b'/' if b.get(i + 1) == Some(&b'*') => {
                    i = self.text[i..].find("*/").map_or(b.len(), |n| i + n + 2);
                    continue;
                }
                b'{' | b'[' => {
                    if open.len() >= DEEP {
                        return out;
                    }
                    if !open.is_empty() {
                        path.push(self::name(&mut open, &mut key).0);
                    }
                    open.push((c == b'[').then_some(0));
                    i += 1;
                }
                b'}' | b']' => {
                    open.pop();
                    path.pop();
                    key = None;
                    i += 1;
                }
                b'"' => {
                    let at = i;
                    let mut text: Vec<u8> = Vec::new();
                    i += 1;
                    while i < b.len() && b[i] != b'"' {
                        if b[i] == b'\\' {
                            i += 1;
                        }
                        text.extend(b.get(i));
                        i += 1;
                    }
                    i += 1;
                    let text = String::from_utf8_lossy(&text).into_owned();
                    let next = b[i.min(b.len())..].iter().find(|c| !c.is_ascii_whitespace());
                    if open.last() == Some(&None) && key.is_none() && next == Some(&b':') {
                        key = Some((text, at));
                    } else {
                        push(&mut out, &path, &mut open, &mut key, text, at);
                    }
                }
                _ if c.is_ascii_alphanumeric() || c == b'-' => {
                    let at = i;
                    while i < b.len() && (b[i].is_ascii_alphanumeric() || matches!(b[i], b'-' | b'+' | b'.')) {
                        i += 1;
                    }
                    push(&mut out, &path, &mut open, &mut key, self.text[at..i].to_owned(), at);
                }
                _ => i += 1,
            }
        }
        out
    }

    /// YAML in blocks, as people write it. A text over several lines and `{…}` on one line are not read.
    pub(super) fn yaml(&self) -> Vec<Entry> {
        let mut out = Vec::new();
        let mut path: Vec<(usize, String)> = Vec::new();
        let (mut items, mut below) = (0, None);
        for (n, start) in self.starts.iter().enumerate() {
            let line = self.line_text(n as u32).trim_end();
            let mut rest = line.trim_start_matches(' ');
            let mut indent = line.len() - rest.len();
            if rest.is_empty() {
                continue;
            }
            // The lines of `run: |`.
            if below.is_some_and(|b| indent > b) {
                continue;
            }
            below = None;
            if rest.starts_with('#') {
                continue;
            }
            if rest == "---" {
                path.clear();
                continue;
            }
            while let Some(after) = rest.strip_prefix("- ").or((rest == "-").then_some("")) {
                path.retain(|(i, name)| *i < indent || *i == indent && !name.starts_with('#'));
                path.push((indent, format!("#{items}")));
                items += 1;
                let next = after.trim_start_matches(' ');
                indent += rest.len() - next.len();
                rest = next;
            }
            if path.len() > DEEP {
                return out;
            }
            let rest = uncommented(rest);
            if rest.is_empty() {
                continue;
            }
            let at = start + indent;
            let Some((key, value)) = key_of(rest) else {
                let path = path.iter().map(|(_, n)| n.clone()).collect();
                out.push(Entry { path, value: unquoted(rest).to_owned(), at });
                continue;
            };
            path.retain(|(i, _)| *i < indent);
            path.push((indent, unquoted(key).to_owned()));
            if value.starts_with(['|', '>']) {
                below = Some(indent);
                continue;
            }
            let path = path.iter().map(|(_, n)| n.clone()).collect();
            out.push(Entry { path, value: unquoted(value).to_owned(), at });
        }
        out
    }

    /// `a.b = c` and `A=c`.
    pub(super) fn properties(&self) -> Vec<Entry> {
        let mut out = Vec::new();
        for (n, start) in self.starts.iter().enumerate() {
            let line = self.line_text(n as u32);
            let text = line.trim();
            if text.starts_with(['#', '!']) {
                continue;
            }
            let Some((key, value)) = text.split_once('=').or_else(|| text.split_once(": ")) else { continue };
            let key = key.trim().trim_start_matches("export ").to_owned();
            out.push(Entry { path: vec![key], value: unquoted(value.trim()).to_owned(), at: *start });
        }
        out
    }

    /// The elements of an XML file, in order.
    pub(super) fn tags(&self) -> Vec<Tag> {
        let text = self.text.as_str();
        let mut out: Vec<Tag> = Vec::new();
        let mut open: Vec<String> = Vec::new();
        let mut from = 0;
        while let Some(at) = text[from..].find('<').map(|n| from + n) {
            let rest = &text[at..];
            if rest.starts_with("<!--") {
                from = rest.find("-->").map_or(text.len(), |n| at + n + 3);
                continue;
            }
            let Some(end) = tag_end(rest).map(|n| at + n) else { break };
            let inner = &text[at + 1..end];
            from = end + 1;
            if inner.starts_with(['?', '!']) {
                continue;
            }
            if let Some(name) = inner.strip_prefix('/') {
                if let Some(n) = open.iter().rposition(|o| o == name.trim()) {
                    open.truncate(n);
                }
                continue;
            }
            let (inner, empty) = inner.strip_suffix('/').map_or((inner, false), |i| (i, true));
            let end_of_name = inner.find(char::is_whitespace).unwrap_or(inner.len());
            let name = inner[..end_of_name].to_owned();
            let content = text[from..].split('<').next().unwrap_or("").trim();
            out.push(Tag {
                inside: open.clone(),
                attributes: attributes(&inner[end_of_name..]),
                text: if empty { String::new() } else { content.to_owned() },
                name: name.clone(),
                at,
            });
            if !empty {
                if open.len() >= DEEP {
                    break;
                }
                open.push(name);
            }
        }
        out
    }
}

/// The name of the value that comes next.
fn name(open: &mut [Option<usize>], key: &mut Option<(String, usize)>) -> (String, Option<usize>) {
    match open.last_mut() {
        Some(Some(n)) => {
            *n += 1;
            (format!("#{}", *n - 1), None)
        }
        _ => key.take().map_or((String::new(), None), |(k, at)| (k, Some(at))),
    }
}

fn push(
    out: &mut Vec<Entry>,
    path: &[String],
    open: &mut [Option<usize>],
    key: &mut Option<(String, usize)>,
    value: String,
    at: usize,
) {
    let (name, named_at) = name(open, key);
    let path = path.iter().cloned().chain([name]).collect();
    out.push(Entry { path, value, at: named_at.unwrap_or(at) });
}

/// The `>` of a tag, not one inside an attribute.
fn tag_end(tag: &str) -> Option<usize> {
    let mut quote = None;
    for (n, c) in tag.char_indices() {
        match (quote, c) {
            (None, '>') => return Some(n),
            (None, '"' | '\'') => quote = Some(c),
            (Some(q), c) if q == c => quote = None,
            _ => {}
        }
    }
    None
}

fn attributes(mut rest: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    while let Some((name, after)) = rest.split_once('=') {
        let after = after.trim_start();
        let Some(quote) = after.chars().next().filter(|c| matches!(c, '"' | '\'')) else { break };
        let Some((value, next)) = after[1..].split_once(quote) else { break };
        out.push((name.trim().to_owned(), value.to_owned()));
        rest = next;
    }
    out
}

/// A key ends at a `:` before a space or the end of the line, outside of quotes.
fn key_of(line: &str) -> Option<(&str, &str)> {
    let from = match line.chars().next().filter(|c| matches!(c, '"' | '\'')) {
        Some(quote) => line[1..].find(quote)? + 2,
        None => 0,
    };
    let at = line[from..].match_indices(':').map(|(n, _)| from + n);
    let at = at.into_iter().find(|n| line[n + 1..].is_empty() || line[n + 1..].starts_with(' '))?;
    Some((line[..at].trim(), line[at + 1..].trim()))
}

fn uncommented(line: &str) -> &str {
    let mut quote = None;
    let mut before = ' ';
    for (n, c) in line.char_indices() {
        match (quote, c) {
            (None, '#') if before == ' ' => return line[..n].trim_end(),
            // An apostrophe inside a word opens nothing.
            (None, '"' | '\'') if matches!(before, ' ' | '[' | '{' | ',') => quote = Some(c),
            (Some(q), c) if q == c => quote = None,
            _ => {}
        }
        before = c;
    }
    line.trim_end()
}

fn unquoted(text: &str) -> &str {
    let text = text.trim();
    let inner = ['"', '\''].iter().find_map(|q| text.strip_prefix(*q)?.strip_suffix(*q));
    inner.unwrap_or(text)
}
