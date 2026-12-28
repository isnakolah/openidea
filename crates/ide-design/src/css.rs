//! The book's shared styles: reading them, cutting out what a drawing uses, saying where a class is from.
//!
//! The reader knows the shape of a stylesheet (blocks, declarations, strings, brackets) and nothing of
//! its properties, so whatever the browser can do goes through unchanged.

use crate::FOLDER;
use crate::markup;
use dom_query::Document;
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

const DEEPEST: usize = 32;
/// The sheet of rules the product no longer has and Coming Next still uses.
pub(crate) const EARLIER: &str = "earlier";
/// Class names a proposal adds: `new__fromTicket`.
pub(crate) const NEW: &str = "new__";
/// On the outer element of a part that was cut from a page: how wide the window around it was.
pub(crate) const WINDOW: &str = "data-window";
/// Sheets whose rules without a class count for every drawing.
const FOR_ALL: &[&str] = &["tokens", "base", "fonts"];

/// A line of a block, `gap: 4px` or `@layer base`, or a block inside it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Item {
    Line(String),
    Block(Block),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Block {
    /// The selectors, or `@media …`.
    pub head: String,
    pub items: Vec<Item>,
}

impl Block {
    fn is_rule(&self) -> bool {
        !self.head.starts_with('@')
    }
}

// Reading

/// One step over a stylesheet's text: a string, an address, a comment or an escape at once.
/// All that ends a step is ASCII, so a position is always at the start of a character.
fn step(text: &[u8], at: usize) -> usize {
    let end = match text[at] {
        quote @ (b'"' | b'\'') => {
            let mut next = at + 1;
            while next < text.len() && text[next] != quote {
                next += if text[next] == b'\\' { 2 } else { 1 };
            }
            next + 1
        }
        b'/' if text.get(at + 1) == Some(&b'*') => {
            text[at + 2..].windows(2).position(|pair| pair == b"*/").map_or(text.len(), |n| at + 2 + n + 2)
        }
        b'\\' => at + 2,
        b'u' | b'U' if is_address(text, at) => {
            let mut next = at + 4;
            while next < text.len() && text[next] != b')' {
                next += if text[next] == b'\\' { 2 } else { 1 };
            }
            next + 1
        }
        _ => at + 1,
    };
    end.min(text.len())
}

/// `url(` with an address that is not in quotes.
fn is_address(text: &[u8], at: usize) -> bool {
    text.get(at..at + 4).is_some_and(|word| word.eq_ignore_ascii_case(b"url("))
        && !text[at + 4..].iter().find(|b| !b.is_ascii_whitespace()).is_some_and(|b| matches!(b, b'"' | b'\''))
}

fn squeeze(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    let mut space = false;
    while at < bytes.len() {
        let next = step(bytes, at);
        if bytes[at].is_ascii_whitespace() || bytes[at..].starts_with(b"/*") {
            space = true;
        } else {
            if space && !out.is_empty() {
                out.push(' ');
            }
            space = false;
            // A character of several bytes comes byte by byte: take it whole.
            let mut end = next;
            while !text.is_char_boundary(end) {
                end += 1;
            }
            out.push_str(&text[at..end]);
            at = end;
            continue;
        }
        at = next;
    }
    out
}

/// `text` cut at each `mark` that stands outside brackets and strings.
fn split(text: &str, mark: u8) -> Vec<&str> {
    let bytes = text.as_bytes();
    let (mut at, mut start, mut deep) = (0, 0, 0usize);
    let mut out = Vec::new();
    while at < bytes.len() {
        match bytes[at] {
            b'(' | b'[' => deep += 1,
            b')' | b']' => deep = deep.saturating_sub(1),
            b if b == mark && deep == 0 => {
                out.push(text[start..at].trim());
                start = at + 1;
            }
            _ => {}
        }
        at = step(bytes, at);
    }
    out.push(text[start..].trim());
    out.retain(|part| !part.is_empty());
    out
}

struct Reader<'a> {
    text: &'a str,
    at: usize,
}

pub(crate) fn parse(css: &str) -> IdeResult<Vec<Item>> {
    Reader { text: css, at: 0 }.block(0)
}

impl Reader<'_> {
    fn block(&mut self, depth: usize) -> IdeResult<Vec<Item>> {
        let whole = self.text;
        let bytes = whole.as_bytes();
        if depth > DEEPEST {
            return Err(self.wrong("The styles are nested too deeply"));
        }
        let mut items = Vec::new();
        loop {
            while bytes.get(self.at).is_some_and(|b| b.is_ascii_whitespace() || *b == b';')
                || bytes[self.at.min(bytes.len())..].starts_with(b"/*")
            {
                self.at = step(bytes, self.at);
            }
            match bytes.get(self.at) {
                None if depth == 0 => return Ok(items),
                None => return Err(self.wrong("A { is not closed")),
                Some(b'}') if depth == 0 => return Err(self.wrong("A } has no {")),
                Some(b'}') => {
                    self.at += 1;
                    return Ok(items);
                }
                Some(_) => {}
            }
            let start = self.at;
            let mut deep = 0usize;
            while let Some(b) = bytes.get(self.at) {
                match b {
                    b'(' | b'[' => deep += 1,
                    b')' | b']' => deep = deep.saturating_sub(1),
                    b'{' | b';' | b'}' if deep == 0 => break,
                    _ => {}
                }
                self.at = step(bytes, self.at);
            }
            if deep > 0 {
                self.at = start;
                return Err(self.wrong("A bracket is not closed"));
            }
            let text = squeeze(&whole[start..self.at]);
            if bytes.get(self.at) == Some(&b'{') {
                if text.is_empty() || ["<<<<", "====", ">>>>"].iter().any(|mark| text.starts_with(mark)) {
                    self.at = start;
                    return Err(self.wrong("A rule needs a selector"));
                }
                self.at += 1;
                let inner = self.block(depth + 1)?;
                items.push(Item::Block(Block { head: head(&text), items: inner }));
            } else {
                let line = declared(&text, depth);
                let line = line.ok_or_else(|| {
                    self.at = start;
                    self.wrong(&format!("\"{}\" is no declaration", markup::cut(&text, 40)))
                })?;
                items.push(Item::Line(line));
            }
        }
    }

    fn wrong(&self, what: &str) -> IdeError {
        let line = self.text.as_bytes()[..self.at.min(self.text.len())].iter().filter(|b| **b == b'\n').count() + 1;
        IdeError::invalid(format!("{what} (line {line} of the styles)"))
    }
}

fn head(text: &str) -> String {
    if text.starts_with('@') { text.to_owned() } else { split(text, b',').join(", ") }
}

fn declared(text: &str, depth: usize) -> Option<String> {
    if text.starts_with('@') {
        return Some(text.to_owned());
    }
    let (name, value) = text.split_once(':')?;
    if depth == 0 || name.trim().is_empty() {
        return None;
    }
    Some(format!("{}: {}", name.trim(), value.trim()).trim_end().to_owned())
}

/// The declarations of an inline style or of one block, in order.
pub(crate) fn declarations(style: &str) -> Vec<(String, String)> {
    split(style, b';').into_iter().filter_map(pair).collect()
}

fn pair(line: &str) -> Option<(String, String)> {
    let (name, value) = line.split_once(':')?;
    let name = name.trim();
    let name = if name.starts_with("--") { name.to_owned() } else { name.to_ascii_lowercase() };
    Some((name, squeeze(value)))
}

// Writing

pub(crate) fn written(items: &[Item]) -> String {
    let mut out = String::new();
    write(items, 0, &mut out);
    out
}

fn write(items: &[Item], level: usize, out: &mut String) {
    let indent = "  ".repeat(level);
    for item in items {
        out.push_str(&indent);
        match item {
            Item::Line(line) => {
                out.push_str(line);
                out.push_str(";\n");
            }
            Item::Block(block) => {
                out.push_str(&block.head);
                out.push_str(" {\n");
                write(&block.items, level + 1, out);
                out.push_str(&indent);
                out.push_str("}\n");
            }
        }
    }
}

/// Styles in the written form: one selector list and one declaration per line.
pub(crate) fn tidy(css: &str) -> IdeResult<String> {
    Ok(written(&parse(css)?))
}

/// The styles on one line, for a short one an agent reads.
pub(crate) fn short(items: &[Item]) -> String {
    let parts: Vec<String> = items
        .iter()
        .map(|item| match item {
            Item::Line(line) => format!("{line};"),
            Item::Block(block) => format!("{} {{ {} }}", block.head, short(&block.items)),
        })
        .collect();
    parts.join(" ")
}

// Addresses

/// The styles with each address `with` has an answer for replaced.
pub(crate) fn map_addresses(css: &str, mut with: impl FnMut(&str) -> Option<String>) -> String {
    let bytes = css.as_bytes();
    let mut out = String::with_capacity(css.len());
    let (mut at, mut copied) = (0, 0);
    while at < bytes.len() {
        let is_url = bytes.get(at..at + 4).is_some_and(|word| word.eq_ignore_ascii_case(b"url("));
        if is_url && let Some(end) = end_of_address(bytes, at) {
            let address = css[at + 4..end].trim().trim_matches(['"', '\'']);
            if let Some(new) = with(address) {
                out.push_str(&css[copied..at]);
                out.push_str("url(");
                out.push_str(&new);
                out.push(')');
                copied = end + 1;
            }
            at = end + 1;
        } else {
            at = step(bytes, at);
        }
    }
    out.push_str(&css[copied..]);
    out
}

/// Where the `)` of the `url(` at `at` is.
fn end_of_address(text: &[u8], at: usize) -> Option<usize> {
    let mut next = at + 4;
    if is_address(text, at) {
        next = step(text, at) - 1;
    } else {
        while next < text.len() && text[next] != b')' {
            next = step(text, next);
        }
    }
    (text.get(next) == Some(&b')')).then_some(next)
}

/// The first thing in these styles that would load from outside the book.
pub(crate) fn outside(css: &str) -> Option<String> {
    let mut found = None;
    map_addresses(css, |address| {
        let ours = address.is_empty()
            || address.starts_with('#')
            || address.starts_with("data:")
            || address.strip_prefix("book:pictures/").is_some_and(markup::is_picture)
            || address.strip_prefix("book:fonts/").is_some_and(is_font);
        if !ours && found.is_none() {
            found = Some(format!("url({})", markup::cut(address, 60)));
        }
        None
    });
    let small = css.to_ascii_lowercase();
    if small.contains("@import") {
        return Some("@import".into());
    }
    if small.contains("image-set(") && small.contains("//") {
        return Some("image-set()".into());
    }
    found
}

/// Whether this is the name of a file in `fonts/`.
pub(crate) fn is_font(name: &str) -> bool {
    name.strip_suffix(".woff2")
        .is_some_and(|stem| !stem.is_empty() && stem.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)))
}

// Classes and tokens

/// The classes of a drawing.
pub fn used_classes(html: &str) -> BTreeSet<String> {
    let doc = Document::fragment(html);
    let mut out = BTreeSet::new();
    for node in doc.root().descendants_it() {
        if let Some(classes) = node.class() {
            out.extend(classes.split_ascii_whitespace().map(str::to_owned));
        }
    }
    out
}

/// The classes a selector names. Without `inner`, not those inside `:not()`, `:is()` and the like: an
/// element need not have them.
fn classes_in(selector: &str, inner: bool) -> BTreeSet<String> {
    let bytes = selector.as_bytes();
    let mut out = BTreeSet::new();
    let mut at = 0;
    let mut squares = 0usize;
    let mut skipped = 0usize;
    while at < bytes.len() {
        match bytes[at] {
            b'[' => squares += 1,
            b']' => squares = squares.saturating_sub(1),
            b'(' if !inner => skipped += 1,
            b')' if !inner => skipped = skipped.saturating_sub(1),
            b'.' if squares == 0 && skipped == 0 => {
                let (name, end) = name_at(selector, at + 1);
                if !name.is_empty() {
                    out.insert(name);
                }
                at = end;
                continue;
            }
            _ => {}
        }
        at = step(bytes, at);
    }
    out
}

/// The name at `at`, with its escapes read, and where it ends.
fn name_at(selector: &str, at: usize) -> (String, usize) {
    let mut out = String::new();
    let mut chars = selector[at..].char_indices().peekable();
    while let Some((n, c)) = chars.next() {
        if c == '\\' {
            let mut code = String::new();
            while code.len() < 6
                && let Some((_, digit)) = chars.next_if(|(_, c)| c.is_ascii_hexdigit())
            {
                code.push(digit);
            }
            if code.is_empty() {
                out.extend(chars.next().map(|(_, c)| c));
            } else {
                chars.next_if(|(_, c)| *c == ' ');
                out.extend(u32::from_str_radix(&code, 16).ok().and_then(char::from_u32));
            }
        } else if c.is_ascii_alphanumeric() || c == '-' || c == '_' || !c.is_ascii() {
            out.push(c);
        } else {
            return (out, at + n);
        }
    }
    (out, selector.len())
}

fn classes_of(block: &Block, out: &mut BTreeSet<String>) {
    if block.is_rule() {
        out.extend(classes_in(&block.head, true));
    }
    for item in &block.items {
        if let Item::Block(block) = item {
            classes_of(block, out);
        }
    }
}

/// The custom properties these styles take a value from.
pub(crate) fn tokens_in(css: &str) -> BTreeSet<String> {
    css.split("var(")
        .skip(1)
        .filter_map(|rest| {
            let rest = rest.trim_start();
            let end = rest.find(|c: char| !(c.is_alphanumeric() || c == '-' || c == '_')).unwrap_or(rest.len());
            rest[..end].starts_with("--").then(|| rest[..end].to_owned())
        })
        .collect()
}

/// The custom properties these styles give a value.
pub(crate) fn tokens_of(items: &[Item], out: &mut BTreeSet<String>) {
    for item in items {
        match item {
            Item::Line(line) if line.starts_with("--") => {
                out.extend(line.split_once(':').map(|(name, _)| name.to_owned()));
            }
            Item::Line(_) => {}
            Item::Block(block) => tokens_of(&block.items, out),
        }
    }
}

/// The styles without the custom properties that neither they nor `also` use.
pub(crate) fn without_unused_tokens(items: Vec<Item>, also: &str) -> Vec<Item> {
    fn look(items: &[Item], used: &mut BTreeSet<String>, given: &mut HashMap<String, BTreeSet<String>>) {
        for item in items {
            match item {
                Item::Block(block) => look(&block.items, used, given),
                Item::Line(line) if line.starts_with("--") => {
                    let name = line.split(':').next().unwrap_or_default();
                    given.entry(name.to_owned()).or_default().extend(tokens_in(line));
                }
                Item::Line(line) => used.extend(tokens_in(line)),
            }
        }
    }
    fn take(items: Vec<Item>, used: &BTreeSet<String>) -> Vec<Item> {
        items
            .into_iter()
            .filter_map(|item| match item {
                Item::Line(line) => {
                    let unused = line.starts_with("--") && !used.contains(line.split(':').next().unwrap_or_default());
                    (!unused).then_some(Item::Line(line))
                }
                Item::Block(block) if block.items.is_empty() => None,
                Item::Block(block) => {
                    let items = take(block.items, used);
                    (!items.is_empty()).then_some(Item::Block(Block { head: block.head, items }))
                }
            })
            .collect()
    }
    let (mut used, mut given) = (tokens_in(also), HashMap::new());
    look(&items, &mut used, &mut given);
    let mut left: Vec<String> = used.iter().cloned().collect();
    while let Some(name) = left.pop() {
        for next in given.get(&name).into_iter().flatten() {
            if used.insert(next.clone()) {
                left.push(next.clone());
            }
        }
    }
    take(items, &used)
}

// Cutting

/// What of a block a drawing with these classes needs. `alone`: rules without a class count too.
fn needed(block: &Block, classes: &BTreeSet<String>, alone: bool) -> Option<Block> {
    if !block.is_rule() {
        let name = block.head.split([' ', '(']).next().unwrap_or_default();
        if name.ends_with("keyframes") {
            return None; // a drawing stands still
        }
        if matches!(name, "@font-face" | "@property") {
            return alone.then(|| block.clone());
        }
        let items = needed_of(&block.items, classes, alone);
        return (!items.is_empty()).then(|| Block { head: block.head.clone(), items });
    }
    let kept: Vec<&str> = split(&block.head, b',')
        .into_iter()
        .filter(|selector| {
            let wanted = classes_in(selector, false);
            if wanted.is_empty() {
                // `:where(.text) p` names its class only inside.
                alone || !classes_in(selector, true).is_disjoint(classes)
            } else {
                wanted.is_subset(classes)
            }
        })
        .collect();
    if kept.is_empty() {
        return None;
    }
    // Rules inside it stand for the same element.
    Some(Block { head: kept.join(", "), items: needed_of(&block.items, classes, true) })
}

fn needed_of(items: &[Item], classes: &BTreeSet<String>, alone: bool) -> Vec<Item> {
    let keep = |item: &Item| match item {
        Item::Line(line) => Some(Item::Line(line.clone())),
        Item::Block(block) => needed(block, classes, alone).map(Item::Block),
    };
    items.iter().filter_map(keep).collect()
}

/// The page's own rules that a drawing with these classes needs.
pub(crate) fn needed_here(items: &[Item], classes: &BTreeSet<String>) -> Vec<Item> {
    needed_of(items, classes, true)
}

/// What a condition is in a window whose width is known.
#[derive(Debug, PartialEq, Eq)]
enum Holds {
    Yes,
    No,
    /// With what the width does not answer.
    Open(String),
}

/// The styles as a window of this width has them. A part is shown in a frame of its own size, which must
/// not answer for the page it was cut from.
pub(crate) fn settled(items: Vec<Item>, window: f64) -> Vec<Item> {
    let mut out = Vec::new();
    for item in items {
        let Item::Block(mut block) = item else {
            out.push(item);
            continue;
        };
        block.items = settled(block.items, window);
        let query = block.head.get(..6).filter(|head| head.eq_ignore_ascii_case("@media")).map(|_| &block.head[6..]);
        match query.map(|query| any(split(query, b',').into_iter(), ", ", window)) {
            Some(Holds::Yes) => out.append(&mut block.items),
            Some(Holds::No) => {}
            Some(Holds::Open(left)) => {
                block.head = format!("@media {left}");
                out.push(Item::Block(block));
            }
            None => out.push(Item::Block(block)),
        }
    }
    out
}

fn any<'a>(conditions: impl Iterator<Item = &'a str>, between: &str, window: f64) -> Holds {
    let mut left = Vec::new();
    for condition in conditions {
        match holds(condition, window) {
            Holds::Yes => return Holds::Yes,
            Holds::No => {}
            Holds::Open(text) => left.push(text),
        }
    }
    if left.is_empty() { Holds::No } else { Holds::Open(left.join(between)) }
}

fn holds(condition: &str, window: f64) -> Holds {
    let condition = condition.trim();
    let small = condition.to_ascii_lowercase();
    if small.starts_with("not ") || small.starts_with("not(") {
        return match holds(&condition[3..], window) {
            Holds::Yes => Holds::No,
            Holds::No => Holds::Yes,
            Holds::Open(left) => Holds::Open(format!("not {left}")),
        };
    }
    let parts = between(condition, " or ");
    if parts.len() > 1 {
        return any(parts.into_iter(), " or ", window);
    }
    let parts = between(condition, " and ");
    if parts.len() > 1 {
        let mut left = Vec::new();
        for part in parts {
            match holds(part, window) {
                Holds::Yes => {}
                Holds::No => return Holds::No,
                Holds::Open(text) => left.push(text),
            }
        }
        return if left.is_empty() { Holds::Yes } else { Holds::Open(left.join(" and ")) };
    }
    if let Some(inner) = small.strip_prefix('(').and_then(|c| c.strip_suffix(')')) {
        let inner = inner.trim();
        if inner.starts_with('(') || inner.starts_with("not ") {
            return match holds(inner, window) {
                Holds::Open(left) => Holds::Open(format!("({left})")),
                known => known,
            };
        }
        return match of_width(inner, window) {
            Some(true) => Holds::Yes,
            Some(false) => Holds::No,
            None => Holds::Open(condition.to_owned()),
        };
    }
    // A drawing is a screen.
    match small.trim_start_matches("only ").trim() {
        "all" | "screen" => Holds::Yes,
        "print" => Holds::No,
        _ => Holds::Open(condition.to_owned()),
    }
}

/// `text` cut at each `word` that stands outside brackets, whatever its case.
fn between<'a>(text: &'a str, word: &str) -> Vec<&'a str> {
    let bytes = text.as_bytes();
    let (mut at, mut start, mut deep) = (0, 0, 0usize);
    let mut out = Vec::new();
    while at < bytes.len() {
        match bytes[at] {
            b'(' => deep += 1,
            b')' => deep = deep.saturating_sub(1),
            _ => {}
        }
        if deep == 0 && bytes[at..].get(..word.len()).is_some_and(|w| w.eq_ignore_ascii_case(word.as_bytes())) {
            out.push(text[start..at].trim());
            at += word.len();
            start = at;
        } else {
            at += 1;
        }
    }
    out.push(text[start..].trim());
    out
}

/// Whether `min-width: 40em` or `600px <= width < 900px` is so; `None` when it is about something else.
fn of_width(feature: &str, window: f64) -> Option<bool> {
    if let Some((name, value)) = feature.split_once(':') {
        let value = pixels(value)?;
        return match name.trim() {
            "min-width" => Some(window >= value),
            "max-width" => Some(window <= value),
            "width" => Some(window == value),
            _ => None,
        };
    }
    let mut words = Vec::new();
    let mut left = feature;
    while let Some(at) = left.find(['<', '>', '=']) {
        let length = if left[at + 1..].starts_with('=') { 2 } else { 1 };
        words.extend([left[..at].trim(), &left[at..at + length]]);
        left = &left[at + length..];
    }
    words.push(left.trim());
    if words.len() < 3 || !words.iter().step_by(2).any(|word| *word == "width") {
        return None;
    }
    let value = |word: &str| if word == "width" { Some(window) } else { pixels(word) };
    let mut all = true;
    for at in (0..words.len() - 2).step_by(2) {
        let (a, b) = (value(words[at])?, value(words[at + 2])?);
        all &= match words[at + 1] {
            "<" => a < b,
            "<=" => a <= b,
            ">" => a > b,
            ">=" => a >= b,
            _ => a == b,
        };
    }
    Some(all)
}

/// A length in a media query. There `em` and `rem` are the browser's own 16 pixels.
fn pixels(text: &str) -> Option<f64> {
    let text = text.trim();
    let (number, by) = match text {
        _ if text.ends_with("px") => (&text[..text.len() - 2], 1.0),
        _ if text.ends_with("rem") => (&text[..text.len() - 3], 16.0),
        _ if text.ends_with("em") => (&text[..text.len() - 2], 16.0),
        "0" => (text, 1.0),
        _ => return None,
    };
    number.trim().parse::<f64>().ok().map(|n| n * by)
}

struct Sheet {
    name: String,
    source: Option<String>,
    items: Vec<Item>,
}

/// The book's sheets in the order the product loads them.
pub struct Sheets {
    sheets: Vec<Sheet>,
    /// Sheet and item of each rule that names the class.
    by_class: HashMap<String, Vec<(usize, usize)>>,
    /// The custom properties the sheets give a value.
    tokens: BTreeSet<String>,
    unread: Vec<String>,
    /// The book's folder, when they were read from one.
    folder: Option<PathBuf>,
}

/// A class of a drawing that no rule of the book is for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MissingStyle {
    pub class: String,
    /// The sheet the class names.
    pub sheet: String,
    /// The book has that sheet, only not this class.
    pub has_sheet: bool,
    /// The sheet that was perhaps meant.
    pub near: Option<String>,
}

impl Sheets {
    /// A sheet that is missing or can't be read is left out: see [`Self::unread`].
    pub fn read(root: &Path) -> IdeResult<Self> {
        let folder = root.join(FOLDER).join("styles");
        let mut names: Vec<String> = match fs::read_to_string(folder.join("order.txt")) {
            Ok(text) => text.lines().map(str::trim).filter(|name| is_sheet(name)).map(str::to_owned).collect(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(e.into()),
        };
        if !names.iter().any(|name| name == EARLIER) && folder.join("earlier.css").is_file() {
            names.push(EARLIER.into());
        }
        let mut unread = Vec::new();
        let mut sheets = Vec::new();
        for name in names {
            let path = folder.join(format!("{name}.css"));
            let plain = fs::symlink_metadata(&path).is_ok_and(|m| m.is_file());
            match plain.then(|| fs::read_to_string(&path).ok()).flatten() {
                Some(text) => sheets.push((name, text)),
                None => unread.push(name),
            }
        }
        let mut read = Self::of(sheets.iter().map(|(name, text)| (name.as_str(), text.as_str())));
        read.unread.append(&mut unread);
        read.folder = Some(root.join(FOLDER));
        Ok(read)
    }

    /// The sheets with these names and contents, in this order.
    pub(crate) fn of<'a>(sheets: impl Iterator<Item = (&'a str, &'a str)>) -> Self {
        let mut out = Self {
            sheets: Vec::new(),
            by_class: HashMap::new(),
            tokens: BTreeSet::new(),
            unread: Vec::new(),
            folder: None,
        };
        for (name, text) in sheets {
            match parse(text) {
                Ok(items) => out.sheets.push(Sheet { name: name.into(), source: source_line(text), items }),
                Err(_) => out.unread.push(name.into()),
            }
        }
        for sheet in &out.sheets {
            tokens_of(&sheet.items, &mut out.tokens);
        }
        for (at, sheet) in out.sheets.iter().enumerate() {
            for (n, item) in sheet.items.iter().enumerate() {
                let Item::Block(block) = item else { continue };
                let mut classes = BTreeSet::new();
                classes_of(block, &mut classes);
                for class in classes {
                    out.by_class.entry(class).or_default().push((at, n));
                }
            }
        }
        out
    }

    /// Sheets that are named and can't be read.
    pub fn unread(&self) -> &[String] {
        &self.unread
    }

    /// The rules a drawing with these classes needs, in their order.
    pub fn cut(&self, classes: &BTreeSet<String>) -> String {
        written(&self.needed(classes, true))
    }

    /// As [`Self::cut`], for a part that was cut from a page in a window of this width.
    pub fn cut_in(&self, classes: &BTreeSet<String>, window: f64) -> String {
        written(&settled(self.needed(classes, true), window))
    }

    pub(crate) fn needed(&self, classes: &BTreeSet<String>, with_base: bool) -> Vec<Item> {
        let mut places: BTreeSet<(usize, usize)> =
            classes.iter().filter_map(|class| self.by_class.get(class)).flatten().copied().collect();
        let for_all: Vec<bool> =
            self.sheets.iter().map(|sheet| with_base && FOR_ALL.contains(&sheet.name.as_str())).collect();
        for (at, sheet) in self.sheets.iter().enumerate().filter(|(at, _)| for_all[*at]) {
            places.extend((0..sheet.items.len()).map(|n| (at, n)));
        }
        places
            .into_iter()
            .filter_map(|(at, n)| match &self.sheets[at].items[n] {
                Item::Line(_) => None,
                Item::Block(block) => needed(block, classes, for_all[at]).map(Item::Block),
            })
            .collect()
    }

    /// The fonts alone, for a page that brings its own look.
    pub(crate) fn needed_fonts(&self) -> Vec<Item> {
        let fonts = self.sheets.iter().filter(|sheet| sheet.name == "fonts");
        fonts.flat_map(|sheet| needed_of(&sheet.items, &BTreeSet::new(), true)).collect()
    }

    /// Classes of the product that no rule is for. Classes a proposal adds, and those without a sheet
    /// in their name, are not looked at. Nor is one a Built drawing has: in another product `card__title`
    /// may be a name of its own, without a rule.
    pub fn missing(&self, classes: &BTreeSet<String>) -> Vec<MissingStyle> {
        let mut out = Vec::new();
        for class in classes {
            let Some((sheet, _)) = class.split_once("__") else { continue };
            if class.starts_with(NEW) || self.by_class.contains_key(class) {
                continue;
            }
            let sheet = if sheet == "cm" { "editor" } else { sheet };
            let has_sheet = self.sheet(sheet).is_some();
            let names = self.sheets.iter().map(|s| s.name.as_str());
            if !has_sheet && self.is_built(class) {
                continue;
            }
            let near = if has_sheet { None } else { nearest(sheet, names) };
            out.push(MissingStyle { class: class.clone(), sheet: sheet.into(), has_sheet, near });
        }
        out
    }

    /// Whether a drawing on the Built shelf has this very class. It is asked only for one nothing else knows.
    fn is_built(&self, class: &str) -> bool {
        let Some(folder) = &self.folder else { return false };
        let pages = fs::read_dir(folder.join("built")).into_iter().flatten().flatten();
        let mut files = pages.flat_map(|page| fs::read_dir(page.path()).into_iter().flatten().flatten());
        files.any(|file| {
            let path = file.path();
            path.extension().is_some_and(|end| end == "html")
                && file.file_type().is_ok_and(|kind| kind.is_file())
                && fs::read_to_string(&path)
                    .is_ok_and(|html| html.contains(class) && used_classes(&html).contains(class))
        })
    }

    /// The rules for classes that are `gone`, for drawings with the classes `used`.
    pub(crate) fn kept_for(&self, gone: &BTreeSet<String>, used: &BTreeSet<String>) -> Vec<Item> {
        let places: BTreeSet<(usize, usize)> =
            gone.iter().filter_map(|class| self.by_class.get(class)).flatten().copied().collect();
        let of_gone = |selector: &str| classes_in(selector, true).iter().any(|class| gone.contains(class));
        let needed = places.into_iter().filter_map(|(at, n)| match &self.sheets[at].items[n] {
            Item::Line(_) => None,
            Item::Block(block) => needed(block, used, false).map(Item::Block),
        });
        needed.filter_map(|item| naming(&item, &of_gone)).collect()
    }

    /// What `:root` alone gives a token, the last one that says it.
    pub(crate) fn token(&self, name: &str) -> Option<&str> {
        let roots = self.sheets.iter().flat_map(|sheet| &sheet.items).filter_map(|item| match item {
            Item::Block(block) if block.head == ":root" => Some(&block.items),
            _ => None,
        });
        let mut lines = roots.flatten().filter_map(|item| match item {
            Item::Line(line) => line.split_once(':'),
            Item::Block(_) => None,
        });
        lines.rfind(|(token, _)| *token == name).map(|(_, value)| value.trim())
    }

    /// Whether a rule names the class.
    pub(crate) fn knows(&self, class: &str) -> bool {
        self.by_class.contains_key(class)
    }

    /// Every class a rule names.
    pub(crate) fn classes(&self) -> impl Iterator<Item = &String> {
        self.by_class.keys()
    }

    pub(crate) fn tokens(&self) -> &BTreeSet<String> {
        &self.tokens
    }

    pub(crate) fn has_token(&self, name: &str) -> bool {
        self.tokens.contains(name)
    }

    fn sheet(&self, name: &str) -> Option<&Sheet> {
        self.sheets.iter().find(|sheet| sheet.name == name)
    }

    /// The source file the class comes from.
    pub fn source(&self, class: &str) -> Option<&str> {
        let name = class.split_once("__").map(|(sheet, _)| if sheet == "cm" { "editor" } else { sheet });
        // Another product may write `card__title` without a sheet of that name.
        let first = || self.by_class.get(class).and_then(|places| places.first()).map(|(at, _)| &self.sheets[*at]);
        let sheet = name.and_then(|name| self.sheet(name)).or_else(first);
        sheet?.source.as_deref()
    }

    /// Every rule that names the class, and the file it is from, as an agent reads it.
    pub fn told(&self, class: &str) -> Option<String> {
        let class = class.trim().trim_start_matches('.');
        let mut out = String::new();
        let mut last = None;
        for (at, n) in self.by_class.get(class)? {
            let sheet = &self.sheets[*at];
            if last != Some(*at) {
                out.push_str(&format!("/* {} */\n", sheet.source.as_deref().unwrap_or(&sheet.name)));
                last = Some(*at);
            }
            if let Some(block) = naming(&sheet.items[*n], &|selector| classes_in(selector, true).contains(class)) {
                write(&[block], 0, &mut out);
            }
        }
        Some(out)
    }

    /// What the class does, without its name: two classes with the same look are the same thing.
    pub(crate) fn look(&self, class: &str) -> Look {
        let items = self.by_class.get(class).into_iter().flatten().map(|(at, n)| &self.sheets[*at].items[*n]);
        look_of(items, class)
    }

    /// The declarations of rules with exactly this selector.
    pub(crate) fn declared(&self, selector: &str) -> BTreeMap<String, String> {
        let places = classes_in(selector, true).into_iter().next().and_then(|class| self.by_class.get(&class));
        let mut out = BTreeMap::new();
        for (at, n) in places.into_iter().flatten() {
            if let Item::Block(block) = &self.sheets[*at].items[*n]
                && split(&block.head, b',').contains(&selector)
            {
                out.extend(block.items.iter().filter_map(|item| match item {
                    Item::Line(line) => pair(line),
                    Item::Block(_) => None,
                }));
            }
        }
        out
    }
}

/// Selector with `&` for the class, and its declarations by name.
pub(crate) type Look = BTreeMap<String, BTreeMap<String, String>>;

pub(crate) fn look_of<'a>(items: impl Iterator<Item = &'a Item>, class: &str) -> Look {
    fn gather(item: &Item, around: &str, class: &str, out: &mut Look) {
        let Item::Block(block) = item else { return };
        let heads: Vec<String> = if block.is_rule() {
            let named = split(&block.head, b',')
                .into_iter()
                .filter(|s| around.contains('&') || classes_in(s, true).contains(class));
            named.map(|s| format!("{around}{}", with_mark(s, class))).collect()
        } else {
            vec![format!("{around}{} ", block.head)]
        };
        // `take` adds those so that a still picture can show a focus or a hover.
        for head in heads.into_iter().filter(|head| !head.contains("[data-shown")) {
            for item in &block.items {
                match item {
                    Item::Line(line) => {
                        if let Some((name, value)) = pair(line) {
                            out.entry(head.clone()).or_default().insert(name, value);
                        }
                    }
                    Item::Block(_) => gather(item, &format!("{head} "), class, out),
                }
            }
        }
    }
    let mut out = Look::new();
    for item in items {
        gather(item, "", class, &mut out);
    }
    out
}

/// The selector with `&` where it names the class.
fn with_mark(selector: &str, class: &str) -> String {
    let mut out = String::new();
    let mut at = 0;
    while let Some(dot) = selector[at..].find('.').map(|n| at + n) {
        let (name, end) = name_at(selector, dot + 1);
        out.push_str(&selector[at..dot]);
        out.push_str(if name == class { "&" } else { &selector[dot..end] });
        at = end;
    }
    out.push_str(&selector[at..]);
    out
}

/// The part of a block whose selectors `named` accepts.
fn naming(item: &Item, named: &dyn Fn(&str) -> bool) -> Option<Item> {
    let Item::Block(block) = item else { return None };
    if !block.is_rule() {
        let items: Vec<Item> = block.items.iter().filter_map(|item| naming(item, named)).collect();
        return (!items.is_empty()).then(|| Item::Block(Block { head: block.head.clone(), items }));
    }
    let heads: Vec<&str> = split(&block.head, b',').into_iter().filter(|selector| named(selector)).collect();
    if heads.is_empty() {
        // One of the rules inside it may.
        let inside = block.items.iter().any(|item| naming(item, named).is_some());
        return inside.then(|| item.clone());
    }
    Some(Item::Block(Block { head: heads.join(", "), items: block.items.clone() }))
}

pub(crate) fn source_line(css: &str) -> Option<String> {
    let line = css.lines().next()?.trim();
    Some(line.strip_prefix("/*")?.strip_suffix("*/")?.trim().to_owned()).filter(|source| !source.is_empty())
}

pub(crate) fn is_sheet(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}

/// The name most like `wanted`, when at most a third of it is different.
pub(crate) fn nearest<'a>(wanted: &str, names: impl Iterator<Item = &'a str>) -> Option<String> {
    let most = (wanted.chars().count() / 3).max(1);
    names
        .map(|name| (distance(&wanted.to_lowercase(), &name.to_lowercase()), name))
        .filter(|(far, _)| *far <= most)
        .min()
        .map(|(_, name)| name.to_owned())
}

fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (n, x) in a.chars().enumerate() {
        let mut before = row[0];
        row[0] = n + 1;
        for (m, y) in b.iter().enumerate() {
            let here = (before + usize::from(x != *y)).min(row[m] + 1).min(row[m + 1] + 1);
            before = row[m + 1];
            row[m + 1] = here;
        }
    }
    row[b.len()]
}

// Joining

/// A block around rules, not a rule itself.
fn is_group(head: &str) -> bool {
    ["@media", "@supports", "@container", "@layer"].iter().any(|name| head.starts_with(name))
}

/// Whether two items are one in two readings. Of the many blocks for one condition, those that share something.
fn is_same(a: &Item, b: &Item) -> bool {
    match (a, b) {
        (Item::Block(a), Item::Block(b)) if is_group(&a.head) => {
            a.head == b.head && a.items.iter().any(|a| b.items.iter().any(|b| is_same(a, b)))
        }
        (Item::Block(a), Item::Block(b)) => a.head == b.head,
        (Item::Line(a), Item::Line(b)) => a.split(':').next() == b.split(':').next(),
        _ => false,
    }
}

/// Two readings of one sheet: `new` counts, and what only `old` has stays where it stood.
pub(crate) fn merged(old: &[Item], new: Vec<Item>) -> Vec<Item> {
    // A head may stand twice in one sheet, and `new` may have only one of them: equal rules find each other first.
    let mut pairs: Vec<Option<usize>> = vec![None; old.len()];
    let mut free = vec![true; new.len()];
    for exact in [true, false] {
        for (item, pair) in old.iter().zip(&mut pairs).filter(|(_, pair)| pair.is_none()) {
            *pair = (0..new.len()).find(|&n| free[n] && if exact { *item == new[n] } else { is_same(item, &new[n]) });
            if let Some(n) = *pair {
                free[n] = false;
            }
        }
    }
    let mut now: Vec<Item> = new;
    let mut behind: Vec<Vec<Item>> = vec![Vec::new(); now.len() + 1];
    let mut after = 0;
    for (item, pair) in old.iter().zip(pairs) {
        let Some(n) = pair else {
            behind[after].push(item.clone());
            continue;
        };
        if let (Item::Block(before), Item::Block(now)) = (item, &mut now[n])
            && (is_group(&now.head) || now.head.starts_with(":root"))
        {
            now.items = merged(&before.items, std::mem::take(&mut now.items));
        }
        after = n + 1;
    }
    let mut out = std::mem::take(&mut behind[0]);
    for (item, more) in now.into_iter().zip(behind.into_iter().skip(1)) {
        out.push(item);
        out.extend(more);
    }
    out
}

/// For every rule of a hover, focus or press a second selector, so a still picture can show it.
pub(crate) fn with_shown(items: &mut [Item]) {
    const STATES: [&str; 5] = [":focus-visible", ":focus-within", ":focus", ":hover", ":active"];
    for item in items {
        let Item::Block(block) = item else { continue };
        if block.is_rule() && !block.head.contains("[data-shown") {
            let mut heads: Vec<String> = Vec::new();
            for selector in split(&block.head, b',') {
                heads.push(selector.to_owned());
                let shown = STATES.iter().fold(selector.to_owned(), |selector, state| {
                    selector.replace(state, &format!("[data-shown~=\"{}\"]", &state[1..]))
                });
                if shown != selector {
                    heads.push(shown);
                }
            }
            block.head = heads.join(", ");
        }
        with_shown(&mut block.items);
    }
}

/// Takes out fonts that would be loaded from outside the book.
pub(crate) fn without_foreign_fonts(items: &mut Vec<Item>) {
    items.retain(|item| match item {
        Item::Block(block) if block.head == "@font-face" => outside(&written(&block.items)).is_none(),
        _ => true,
    });
}

/// The page's styles with these rules put in: one with a selector that is there takes its place, an
/// empty one takes it away, others come at the end.
pub(crate) fn edited(css: &str, rules: &str) -> IdeResult<String> {
    if let Some(address) = outside(rules) {
        return Err(IdeError::invalid(format!("Styles name only the book's own pictures, not {address}")));
    }
    let mut items = parse(css)?;
    put_in(&mut items, parse(rules)?)?;
    Ok(written(&items))
}

fn put_in(items: &mut Vec<Item>, rules: Vec<Item>) -> IdeResult<()> {
    for rule in rules {
        let Item::Block(rule) = rule else {
            return Err(IdeError::invalid("Styles are rules: a selector and its declarations in { }"));
        };
        let same = |item: &Item| matches!(item, Item::Block(b) if b.head == rule.head);
        let at = items.iter().position(same);
        let group = is_group(&rule.head);
        match at {
            _ if rule.items.is_empty() => {
                if at.is_none() {
                    return Err(IdeError::not_found(format!("The page has no rule {} to remove", rule.head)));
                }
                items.retain(|item| !same(item));
            }
            Some(at) if group => {
                if let Item::Block(there) = &mut items[at] {
                    put_in(&mut there.items, rule.items)?;
                    if there.items.is_empty() {
                        items.remove(at);
                    }
                }
            }
            Some(at) => items[at] = Item::Block(rule),
            None => items.push(Item::Block(rule)),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(names: &[&str]) -> BTreeSet<String> {
        names.iter().map(|name| (*name).to_owned()).collect()
    }

    #[test]
    fn a_part_of_a_sheet_does_not_move_its_rules() {
        let old = parse(".a{color:red}\n.base{gap:1px}\n.a{color:blue}\n.theme{gap:2px}").unwrap();
        let part = parse(".a{color:blue}\n.theme{gap:2px}").unwrap();
        assert_eq!(merged(&old, part), old);
    }

    #[test]
    fn a_new_block_for_a_condition_stays_apart_from_the_others() {
        let old = parse("@media print { .a { gap: 1px } } .x { gap: 1px } .y { gap: 2px }").unwrap();
        let part = parse(".x { gap: 1px } @media print { .b { gap: 1px } } .y { gap: 2px }").unwrap();
        let out =
            "@media print { .a { gap: 1px; } } .x { gap: 1px; } @media print { .b { gap: 1px; } } .y { gap: 2px; }";
        assert_eq!(short(&merged(&old, part)), out);
    }

    #[test]
    fn styles_have_one_written_form() {
        let css = "/* a */ .a,.b:hover{color:red;background:url( \"book:pictures/a.png\" )}\n@media (min-width: 4px){.a{gap:4px}}";
        let tidied = tidy(css).unwrap();
        assert_eq!(
            tidied,
            ".a, .b:hover {\n  color: red;\n  background: url( \"book:pictures/a.png\" );\n}\n\
             @media (min-width: 4px) {\n  .a {\n    gap: 4px;\n  }\n}\n"
        );
        assert_eq!(tidy(&tidied).unwrap(), tidied);
        let odd = ".a::before { content: \"}; /* é */\"; mask: url(data:image/svg+xml;x,{;}); }";
        assert_eq!(parse(odd).unwrap().len(), 1);
        assert!(tidy(odd).unwrap().contains("content: \"}; /* é */\";"));
    }

    #[test]
    fn what_is_no_stylesheet_is_refused() {
        for bad in
            [".a { color: red", ".a } b", "color: red;", ".a { color }", "<<<<<<< ours\n.a { gap: 1px }", ".a:not( { }"]
        {
            assert!(parse(bad).is_err(), "{bad}");
        }
        assert!(parse(".a {\n  gap: 1px;\n  oops\n}").unwrap_err().message.contains("line 3"));
    }

    #[test]
    fn classes_are_found_in_selectors() {
        assert_eq!(classes_in(".a__b.c > d:not(.e):hover [x=\".f\"]", false), set(&["a__b", "c"]));
        assert_eq!(classes_in(".a:not(.e)", true), set(&["a", "e"]));
        assert_eq!(classes_in(".w-1\\/2 .\\31 0", true), set(&["w-1/2", "10"]));
    }

    #[test]
    fn a_class_named_only_inside_brings_its_rule() {
        let items = parse(":where(.text) :where(p, h3) { margin: 0 }\n:where(.other) p { margin: 1px }").unwrap();
        assert_eq!(
            written(&needed_of(&items, &set(&["text"]), false)),
            ":where(.text) :where(p, h3) {\n  margin: 0;\n}\n"
        );
    }

    #[test]
    fn a_known_window_settles_what_asks_for_its_width() {
        for (query, wide, narrow) in [
            ("(min-width: 600px)", Holds::Yes, Holds::No),
            ("screen and (max-width: 40em)", Holds::No, Holds::Yes),
            ("only screen and (min-width:600px) and (hover: hover)", Holds::Open("(hover: hover)".into()), Holds::No),
            ("(600px <= width < 1280.5px)", Holds::Yes, Holds::No),
            ("(width>=600px)", Holds::Yes, Holds::No),
            ("(width = 390px)", Holds::No, Holds::Yes),
            ("not (min-width: 600px)", Holds::No, Holds::Yes),
            ("not screen and (min-width: 600px)", Holds::No, Holds::Yes),
            ("(max-width: 400px), (orientation: portrait)", Holds::Open("(orientation: portrait)".into()), Holds::Yes),
            ("(max-width: 400px) or (min-width: 1000px)", Holds::Yes, Holds::Yes),
            ("((min-width: 600px) and (max-width: 900px))", Holds::No, Holds::No),
            ("print", Holds::No, Holds::No),
        ] {
            assert_eq!(any(split(query, b',').into_iter(), ", ", 1280.0), wide, "{query}");
            assert_eq!(any(split(query, b',').into_iter(), ", ", 390.0), narrow, "{query}");
        }
        for open in ["(prefers-reduced-motion: reduce)", "(min-height: 600px)", "(min-width: calc(1px + 2em))"] {
            assert_eq!(holds(open, 1280.0), Holds::Open(open.into()));
        }
    }

    #[test]
    fn addresses_outside_the_book_are_found() {
        for bad in [
            "a { b: url(https://example.com/a.png) }",
            "@import 'a.css';",
            "a{b:URL( 'x.png' )}",
            "url(book:pictures/../a.png)",
        ] {
            assert!(outside(bad).is_some(), "{bad}");
        }
        for good in [
            "url(book:pictures/ab.png)",
            "url(\"data:image/png;base64,AA\")",
            "fill: url(#grey)",
            "content: \"url(x)\"",
        ] {
            assert_eq!(outside(good), None, "{good}");
        }
    }

    #[test]
    fn a_near_name_is_offered() {
        assert_eq!(nearest("bord", ["board", "Button"].into_iter()).as_deref(), Some("board"));
        assert_eq!(nearest("quite-other", ["board"].into_iter()), None);
    }

    #[test]
    fn what_a_second_reading_did_not_see_stays_in_its_place() {
        let old = parse(":root { --a: 1px; --b: 2px; } .x { gap: 1px } .y { gap: 2px } .z { gap: 3px }").unwrap();
        let new = parse(":root { --a: 9px; } .x { gap: 1px } .z { gap: 4px }").unwrap();
        let out = short(&merged(&old, new.clone()));
        assert_eq!(out, ":root { --a: 9px; --b: 2px; } .x { gap: 1px; } .y { gap: 2px; } .z { gap: 4px; }");
        assert_eq!(merged(&new, new.clone()), new);
        let old = parse("@supports (gap: 1px) { .x { gap: 1px } .y { gap: 2px } }").unwrap();
        let new = parse("@supports (gap: 1px) { .x { gap: 1px } }").unwrap();
        assert_eq!(merged(&old, new), old);
    }
}
