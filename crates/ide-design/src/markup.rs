//! A drawing's markup: the one form it is written in, what it may hold, and how a part of it is named
//! and read.
//!
//! The parser is a browser's (`dom_query`); the tree is our own, so writing, editing and comparing work
//! on the same plain nodes. Every tree in here is one a second parse would give again.

use crate::css;
use dom_query::{Document, Matcher, NodeData, NodeRef};
use ide_core::{IdeError, IdeResult};
use std::collections::HashMap;

/// An element of only text and marks stays on one line up to this many characters.
const LINE: usize = 160;
/// Deeper than any screen; what follows walks the tree by calling itself.
const DEEPEST: usize = 200;
const MOST_OUTLINE: usize = 6_000;
const MOST_FOUND: usize = 20;
const MOST_SUGGESTED: usize = 5;

const MARKS: &[&str] = &["span", "b", "i", "em", "strong", "code", "a", "small", "br", "svg"];
const EMPTY: &[&str] = &["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"];
const REFUSED: &[&str] = &[
    "script", "link", "meta", "base", "iframe", "frame", "frameset", "object", "embed", "portal", "noscript",
    "template",
];

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Node {
    Element(Element),
    Text(String),
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct Element {
    pub tag: String,
    /// In the order they are written.
    pub attrs: Vec<(String, String)>,
    pub children: Vec<Node>,
}

impl Element {
    pub fn attr(&self, name: &str) -> Option<&str> {
        self.attrs.iter().find(|(n, _)| n == name).map(|(_, value)| value.as_str())
    }

    pub fn set_attr(&mut self, name: &str, value: Option<&str>) {
        self.attrs.retain(|(n, _)| n != name);
        if let Some(value) = value {
            self.attrs.push((name.to_owned(), value.to_owned()));
        }
        self.settle_attrs();
    }

    pub fn classes(&self) -> impl Iterator<Item = &str> {
        self.attr("class").unwrap_or_default().split_ascii_whitespace()
    }

    pub fn elements(&self) -> impl Iterator<Item = &Self> {
        self.children.iter().filter_map(|child| match child {
            Node::Element(el) => Some(el),
            Node::Text(_) => None,
        })
    }

    /// The text directly in it, without that of its elements.
    pub fn own_text(&self) -> String {
        let texts = self.children.iter().filter_map(|child| match child {
            Node::Text(text) => Some(collapse(text).trim_matches(' ').to_owned()),
            Node::Element(_) => None,
        });
        texts.filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" ")
    }

    pub fn full_text(&self) -> String {
        fn gather(el: &Element, out: &mut String) {
            for child in &el.children {
                match child {
                    Node::Text(text) => out.push_str(text),
                    Node::Element(el) if el.tag == "style" => {}
                    Node::Element(el) => gather(el, out),
                }
            }
        }
        let mut out = String::new();
        gather(self, &mut out);
        collapse(&out).trim_matches(' ').to_owned()
    }

    /// White space in it is part of what it shows.
    fn keeps_space(&self) -> bool {
        matches!(self.tag.as_str(), "pre" | "textarea" | "listing") || self.attr("data-keep").is_some()
    }

    fn settle_attrs(&mut self) {
        for (name, value) in &mut self.attrs {
            if name == "class" || name == "style" {
                *value = collapse(value).trim_matches(' ').to_owned();
            }
        }
        self.attrs.retain(|(name, value)| !(value.is_empty() && (name == "class" || name == "style")));
        self.attrs.sort_by(|(a, _), (b, _)| place(a).cmp(&place(b)).then_with(|| a.cmp(b)));
    }
}

fn place(attribute: &str) -> usize {
    ["class", "id", "style", "data-icon"].iter().position(|name| *name == attribute).unwrap_or(4)
}

fn is_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\r' | '\x0c')
}

/// Runs of white space as one blank. A no-break space is not white space.
pub(crate) fn collapse(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut space = false;
    for c in text.chars() {
        if is_space(c) {
            space = true;
            continue;
        }
        if space {
            out.push(' ');
        }
        space = false;
        out.push(c);
    }
    if space {
        out.push(' ');
    }
    out
}

/// `text` with at most `most` characters, the last one `…` when some are missing.
pub(crate) fn cut(text: &str, most: usize) -> String {
    if text.chars().count() <= most {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(most.saturating_sub(1)).collect();
    out.truncate(out.trim_end().len());
    out.push('…');
    out
}

// Reading

/// The drawing's one outer element, when it holds nothing a drawing may not.
pub(crate) fn parse(html: &str) -> IdeResult<Element> {
    let mut nodes = nodes(html, &[])?;
    nodes.retain(|node| !matches!(node, Node::Text(text) if text.chars().all(is_space)));
    let mut outer = nodes.into_iter();
    let (Some(Node::Element(root)), None) = (outer.next(), outer.next()) else {
        return Err(IdeError::invalid("A drawing has exactly one outer element"));
    };
    let mut root = root;
    allowed(&mut root, true)?;
    Ok(root)
}

/// The nodes of a piece of markup that goes into an element with these tags around it, outermost first.
pub(crate) fn nodes(html: &str, around: &[&str]) -> IdeResult<Vec<Node>> {
    let (before, deep) = context(around);
    let mut nodes = read(&format!("{before}{html}"), deep)?;
    // A browser takes some nestings apart (a link in a link). What it makes of them is what counts.
    for _ in 0..3 {
        let again = read(&format!("{before}{}", raw_all(&nodes)), deep)?;
        if again == nodes {
            break;
        }
        nodes = again;
    }
    Ok(nodes)
}

/// What stands before markup so that a table's or an SVG's parts are read as such, and how deep it is.
fn context(around: &[&str]) -> (&'static str, usize) {
    let svg = around.iter().rposition(|tag| *tag == "svg");
    let foreign = around.iter().rposition(|tag| tag.eq_ignore_ascii_case("foreignObject"));
    if svg.is_some() && svg > foreign {
        return ("<svg>", 1);
    }
    match around.last().copied().unwrap_or_default() {
        "table" => ("<table>", 1),
        "thead" | "tbody" | "tfoot" => ("<table><tbody>", 2),
        "tr" => ("<table><tbody><tr>", 3),
        "colgroup" => ("<table><colgroup>", 2),
        "select" => ("<select>", 1),
        _ => ("", 0),
    }
}

fn read(html: &str, deep: usize) -> IdeResult<Vec<Node>> {
    let doc = Document::fragment(html);
    let Some(mut parent) = doc.root().first_child() else { return Ok(Vec::new()) };
    for _ in 0..deep {
        match parent.first_element_child() {
            Some(inner) => parent = inner,
            None => return Ok(Vec::new()),
        }
    }
    children_of(&parent, 0)
}

fn children_of(parent: &NodeRef<'_>, depth: usize) -> IdeResult<Vec<Node>> {
    if depth > DEEPEST {
        return Err(IdeError::invalid("The drawing is nested too deeply"));
    }
    let mut out: Vec<Node> = Vec::new();
    for child in parent.children_it(false) {
        let node = child.query(|node| match &node.data {
            NodeData::Text { contents } => Some(Node::Text((**contents).to_owned())),
            NodeData::Element(el) => Some(Node::Element(Element {
                tag: (*el.name.local).to_owned(),
                attrs: el
                    .attrs
                    .iter()
                    .map(|a| {
                        let name = match &a.name.prefix {
                            Some(prefix) => format!("{}:{}", &**prefix, &*a.name.local),
                            None => (*a.name.local).to_owned(),
                        };
                        (name, (*a.value).to_owned())
                    })
                    .collect(),
                children: Vec::new(),
            })),
            _ => None,
        });
        match node.flatten() {
            Some(Node::Text(text)) => match out.last_mut() {
                // Two texts where a comment stood between them.
                Some(Node::Text(before)) => before.push_str(&text),
                _ => out.push(Node::Text(text)),
            },
            Some(Node::Element(mut el)) => {
                el.settle_attrs();
                el.children = children_of(&child, depth + 1)?;
                out.push(Node::Element(el));
            }
            None => {}
        }
    }
    Ok(out)
}

/// Refuses what a drawing may not hold, and puts its `<style>` in the written form.
fn allowed(el: &mut Element, outer: bool) -> IdeResult<()> {
    if REFUSED.contains(&el.tag.as_str()) {
        return Err(IdeError::invalid(format!("A drawing can't hold <{}>", el.tag)));
    }
    for (name, value) in &el.attrs {
        allowed_attribute(&el.tag, name, value)?;
    }
    let first = el.children.iter().position(|node| matches!(node, Node::Element(_)));
    for (at, child) in el.children.iter_mut().enumerate() {
        let Node::Element(child) = child else { continue };
        if child.tag == "style" {
            if !outer || Some(at) != first {
                return Err(IdeError::invalid("A <style> stands only as the first child of the outer element"));
            }
            let text: String = child.children.iter().filter_map(text_of).collect();
            if let Some(address) = css::outside(&text) {
                return Err(outside(&address));
            }
            let text = css::tidy(&text)?;
            child.children = if text.is_empty() { Vec::new() } else { vec![Node::Text(text)] };
        } else {
            allowed(child, false)?;
        }
    }
    Ok(())
}

fn text_of(node: &Node) -> Option<&str> {
    match node {
        Node::Text(text) => Some(text),
        Node::Element(_) => None,
    }
}

fn allowed_attribute(tag: &str, name: &str, value: &str) -> IdeResult<()> {
    let value = value.trim();
    if name.len() > 2 && name.starts_with("on") {
        return Err(IdeError::invalid(format!("A drawing runs nothing: take {name} off <{tag}>")));
    }
    let picture = || {
        value.is_empty()
            || value.starts_with("data:image/")
            || value.strip_prefix("book:pictures/").is_some_and(is_picture)
    };
    let fine = match name {
        "action" | "formaction" | "ping" | "srcdoc" | "srcset" => false,
        "href" | "xlink:href" => value.starts_with('#') || picture(),
        "src" | "poster" | "background" => picture(),
        _ => return css::outside(value).map_or(Ok(()), |address| Err(outside(&address))),
    };
    if fine { Ok(()) } else { Err(outside(&format!("{name}=\"{}\"", cut(value, 60)))) }
}

fn outside(address: &str) -> IdeError {
    IdeError::invalid(format!("A drawing names only the book's own pictures, not {address}"))
}

/// Whether this is the name of a file in `pictures/`.
pub(crate) fn is_picture(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(stem, kind)| {
        matches!(kind, "png" | "jpg" | "webp" | "gif" | "svg")
            && !stem.is_empty()
            && stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })
}

// Writing

/// The one written form of a drawing. Refuses what a drawing may not hold.
pub fn tidy(html: &str) -> IdeResult<String> {
    Ok(written(&parse(html)?))
}

pub(crate) fn written(root: &Element) -> String {
    let mut out = String::new();
    write(root, 0, &mut out);
    out
}

/// The element on one line, without anything added or taken.
pub(crate) fn raw(el: &Element) -> String {
    let mut out = String::new();
    write_raw(el, &mut out);
    out
}

fn raw_all(nodes: &[Node]) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Node::Element(el) => write_raw(el, &mut out),
            Node::Text(text) => escape(text, false, &mut out),
        }
    }
    out
}

/// The element on one line, to be read: the new lines [`tidy`] put in are taken out again.
pub(crate) fn line(el: &Element) -> String {
    fn compact(el: &mut Element) {
        if el.keeps_space() || el.tag == "style" {
            return;
        }
        let broken = is_broken(el);
        for child in &mut el.children {
            match child {
                Node::Text(text) if broken => *text = collapse(text).trim_matches(' ').to_owned(),
                Node::Text(_) => {}
                Node::Element(child) => compact(child),
            }
        }
    }
    let mut el = el.clone();
    compact(&mut el);
    if el.keeps_space() {
        return raw(&el);
    }
    let mut out = String::new();
    write_line(&el, true, &mut out);
    out
}

fn write(el: &Element, level: usize, out: &mut String) {
    let indent = "  ".repeat(level);
    out.push_str(&indent);
    if EMPTY.contains(&el.tag.as_str()) {
        open(el, out);
    } else if el.keeps_space() {
        write_raw(el, out);
    } else if el.tag == "style" {
        open(el, out);
        out.push('\n');
        for line in el.children.iter().filter_map(text_of).flat_map(str::lines) {
            out.push_str(&indent);
            out.push_str("  ");
            out.push_str(line);
            out.push('\n');
        }
        out.push_str(&indent);
        close(el, out);
    } else if stays_on_a_line(el) {
        write_line(el, true, out);
    } else {
        open(el, out);
        out.push('\n');
        for child in &el.children {
            match child {
                Node::Element(child) => write(child, level + 1, out),
                Node::Text(text) => {
                    let text = collapse(text);
                    let text = text.trim_matches(' ');
                    if !text.is_empty() {
                        out.push_str(&indent);
                        out.push_str("  ");
                        escape(text, false, out);
                        out.push('\n');
                    }
                }
            }
        }
        out.push_str(&indent);
        close(el, out);
    }
    out.push('\n');
}

fn stays_on_a_line(el: &Element) -> bool {
    if touches(el) && el.elements().all(only_marks) {
        return true;
    }
    if el.elements().any(|child| !is_mark(child) || child.elements().next().is_some()) || is_broken(el) {
        return false;
    }
    let mut text = String::new();
    write_line(el, true, &mut text);
    text.chars().count() <= LINE
}

fn is_mark(el: &Element) -> bool {
    MARKS.contains(&el.tag.as_str()) && !(el.keeps_space() && raw(el).contains('\n'))
}

fn only_marks(el: &Element) -> bool {
    is_mark(el) && (el.tag == "svg" || el.elements().all(only_marks))
}

/// Text stands against a mark without a blank. A new line there would show as a blank, so such an
/// element is never cut.
fn touches(el: &Element) -> bool {
    let solid = |c: Option<char>| c.is_some_and(|c| !is_space(c));
    el.children.windows(2).any(|pair| match pair {
        [Node::Text(text), Node::Element(_)] => solid(text.chars().last()),
        [Node::Element(_), Node::Text(text)] => solid(text.chars().next()),
        _ => false,
    }) || el.elements().any(|child| child.tag != "svg" && touches(child))
}

/// Someone wrote the marks on lines of their own.
fn is_broken(el: &Element) -> bool {
    let is_element = |at: Option<usize>| at.and_then(|at| el.children.get(at)).is_some_and(|n| text_of(n).is_none());
    el.children.iter().enumerate().any(|(at, child)| {
        text_of(child).is_some_and(|text| {
            let start = &text[..text.len() - text.trim_start_matches(is_space).len()];
            let end = &text[text.trim_end_matches(is_space).len()..];
            (start.contains('\n') && is_element(at.checked_sub(1))) || (end.contains('\n') && is_element(Some(at + 1)))
        })
    })
}

fn write_line(el: &Element, trim: bool, out: &mut String) {
    open(el, out);
    if EMPTY.contains(&el.tag.as_str()) {
        return;
    }
    let last = el.children.len().saturating_sub(1);
    for (at, child) in el.children.iter().enumerate() {
        match child {
            Node::Element(child) if child.keeps_space() || child.tag == "style" => write_raw(child, out),
            Node::Element(child) => write_line(child, false, out),
            Node::Text(text) => {
                let text = collapse(text);
                let mut text = text.as_str();
                if trim && at == 0 {
                    text = text.trim_start_matches(' ');
                }
                if trim && at == last {
                    text = text.trim_end_matches(' ');
                }
                escape(text, false, out);
            }
        }
    }
    close(el, out);
}

fn write_raw(el: &Element, out: &mut String) {
    open(el, out);
    if EMPTY.contains(&el.tag.as_str()) {
        return;
    }
    // The parser drops the first new line of these.
    if matches!(el.tag.as_str(), "pre" | "textarea" | "listing")
        && el.children.first().and_then(text_of).is_some_and(|text| text.starts_with('\n'))
    {
        out.push('\n');
    }
    for child in &el.children {
        match child {
            Node::Element(child) => write_raw(child, out),
            Node::Text(text) if el.tag == "style" => out.push_str(text),
            Node::Text(text) => escape(text, false, out),
        }
    }
    close(el, out);
}

fn open(el: &Element, out: &mut String) {
    out.push('<');
    out.push_str(&el.tag);
    for (name, value) in &el.attrs {
        out.push(' ');
        out.push_str(name);
        out.push_str("=\"");
        escape(value, true, out);
        out.push('"');
    }
    out.push('>');
}

fn close(el: &Element, out: &mut String) {
    out.push_str("</");
    out.push_str(&el.tag);
    out.push('>');
}

fn escape(text: &str, attribute: bool, out: &mut String) {
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '\u{a0}' => out.push_str("&nbsp;"),
            '"' if attribute => out.push_str("&quot;"),
            '\n' if attribute => out.push_str("&#10;"),
            '\t' if attribute => out.push_str("&#9;"),
            '<' if !attribute => out.push_str("&lt;"),
            '>' if !attribute => out.push_str("&gt;"),
            c => out.push(c),
        }
    }
}

// Naming a part

/// Which element is meant.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum At {
    Selector(String),
    /// Text that stands in one element only.
    Text(String),
}

/// Every element of a tree in document order, with what is needed to name it.
pub(crate) struct Index<'a> {
    pub places: Vec<Place<'a>>,
    classes: HashMap<&'a str, usize>,
    ids: HashMap<&'a str, usize>,
}

pub(crate) struct Place<'a> {
    pub el: &'a Element,
    pub parent: Option<usize>,
    /// Among the elements of its parent, from 1.
    nth: usize,
    /// One past its last descendant.
    pub end: usize,
}

impl<'a> Index<'a> {
    pub fn new(root: &'a Element) -> Self {
        let mut index = Self { places: Vec::new(), classes: HashMap::new(), ids: HashMap::new() };
        index.add(root, None, 1);
        index
    }

    fn add(&mut self, el: &'a Element, parent: Option<usize>, nth: usize) {
        let at = self.places.len();
        self.places.push(Place { el, parent, nth, end: 0 });
        for class in el.classes() {
            *self.classes.entry(class).or_default() += 1;
        }
        if let Some(id) = el.attr("id") {
            *self.ids.entry(id).or_default() += 1;
        }
        for (n, child) in el.elements().enumerate() {
            self.add(child, Some(at), n + 1);
        }
        self.places[at].end = self.places.len();
    }

    pub fn children(&self, at: usize) -> Vec<usize> {
        let mut out = Vec::new();
        let mut next = at + 1;
        while next < self.places[at].end {
            out.push(next);
            next = self.places[next].end;
        }
        out
    }

    /// The shortest selector we find that names this element and no other.
    pub fn selector(&self, at: usize) -> String {
        let place = &self.places[at];
        if let Some(id) = place.el.attr("id").filter(|id| !id.is_empty() && self.ids.get(id) == Some(&1)) {
            return format!("#{}", ident(id));
        }
        if let Some(class) = place.el.classes().find(|class| self.classes.get(class) == Some(&1)) {
            return format!(".{}", ident(class));
        }
        let Some(parent) = place.parent else { return format!("html > {}", place.el.tag) };
        let siblings = self.children(parent);
        let alone = place
            .el
            .classes()
            .find(|class| siblings.iter().filter(|s| self.places[**s].el.classes().any(|c| c == *class)).count() == 1);
        let step = match alone {
            Some(class) => format!(".{}", ident(class)),
            None => format!("{}:nth-child({})", place.el.tag, place.nth),
        };
        format!("{} > {step}", self.selector(parent))
    }

    /// The innermost elements whose text holds `text`.
    fn with_text(&self, text: &str) -> Vec<usize> {
        let wanted = collapse(text);
        let wanted = wanted.trim_matches(' ');
        if wanted.is_empty() {
            return Vec::new();
        }
        let holds: Vec<bool> = self.places.iter().map(|p| p.el.full_text().contains(wanted)).collect();
        (0..self.places.len()).filter(|at| holds[*at] && !self.children(*at).iter().any(|c| holds[*c])).collect()
    }
}

/// A name as CSS writes it.
fn ident(name: &str) -> String {
    let mut out = String::new();
    for (at, c) in name.chars().enumerate() {
        if c.is_ascii_digit() && (at == 0 || (at == 1 && name.starts_with('-'))) {
            out.push_str(&format!("\\{:x} ", u32::from(c)));
        } else {
            if c.is_ascii() && !c.is_ascii_alphanumeric() && c != '-' && c != '_' {
                out.push('\\');
            }
            out.push(c);
        }
    }
    out
}

/// The elements a selector names, as places of an [`Index`].
pub(crate) fn matching(root: &Element, selector: &str) -> IdeResult<Vec<usize>> {
    let matcher = Matcher::new(selector).map_err(|_| IdeError::invalid(format!("\"{selector}\" is not a selector")))?;
    let html = raw(root);
    let doc = Document::fragment(html.as_str());
    let Some(top) = doc.root().first_child() else { return Ok(Vec::new()) };
    let elements = top.descendants_it().filter(|node| node.is_element());
    Ok(elements.enumerate().filter(|(_, node)| node.is_match(&matcher)).map(|(at, _)| at).collect())
}

/// The one element `at` names, as a place of an [`Index`]. An error names up to five that would do.
pub(crate) fn one(root: &Element, at: &At) -> IdeResult<usize> {
    let index = Index::new(root);
    let (found, said) = match at {
        At::Selector(selector) => (matching(root, selector)?, format!("\"{selector}\"")),
        At::Text(text) => {
            let mut found = index.with_text(text);
            let whole = collapse(text);
            let exact: Vec<usize> = found
                .iter()
                .copied()
                .filter(|at| index.places[*at].el.full_text() == whole.trim_matches(' '))
                .collect();
            if exact.len() == 1 {
                found = exact;
            }
            (found, format!("The text \"{}\"", cut(text, 60)))
        }
    };
    let names = |places: &[usize]| {
        places.iter().take(MOST_SUGGESTED).map(|at| index.selector(*at)).collect::<Vec<_>>().join(", ")
    };
    match found[..] {
        [one] if one < index.places.len() => Ok(one),
        [] => Err(IdeError::not_found(format!("{said} names no element. There are: {}", names(&near(&index, at))))),
        _ => Err(IdeError::invalid(format!("{said} names {} elements. Name one: {}", found.len(), names(&found)))),
    }
}

/// Elements that were perhaps meant: those that share a word with it, else the outermost ones.
fn near(index: &Index<'_>, at: &At) -> Vec<usize> {
    let (At::Selector(text) | At::Text(text)) = at;
    let words: Vec<String> = text
        .split(|c: char| !(c.is_alphanumeric() || c == '-'))
        .filter(|word| word.len() > 2 && !word.starts_with("nth"))
        .map(str::to_lowercase)
        .collect();
    let says = |el: &Element| {
        let own = match at {
            At::Selector(_) => format!("{} {} {}", el.tag, el.attr("class").unwrap_or(""), el.attr("id").unwrap_or("")),
            At::Text(_) => el.own_text(),
        };
        let own = own.to_lowercase();
        words.iter().filter(|word| own.contains(word.as_str())).count()
    };
    let mut alike: Vec<(usize, usize)> =
        index.places.iter().enumerate().map(|(at, p)| (says(p.el), at)).filter(|(words, _)| *words > 0).collect();
    alike.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    if alike.is_empty() {
        return std::iter::once(0).chain(index.children(0)).collect();
    }
    alike.into_iter().map(|(_, at)| at).collect()
}

/// The way from the root to an element: which child, at each step.
pub(crate) fn way_to(root: &Element, at: usize) -> Vec<usize> {
    fn walk(el: &Element, left: &mut usize, way: &mut Vec<usize>) -> bool {
        if *left == 0 {
            return true;
        }
        for (n, child) in el.children.iter().enumerate() {
            let Node::Element(child) = child else { continue };
            *left -= 1;
            way.push(n);
            if walk(child, left, way) {
                return true;
            }
            way.pop();
        }
        false
    }
    let mut way = Vec::new();
    walk(root, &mut { at }, &mut way);
    way
}

pub(crate) fn element_mut<'a>(root: &'a mut Element, way: &[usize]) -> Option<&'a mut Element> {
    way.iter().try_fold(root, |el, n| match el.children.get_mut(*n) {
        Some(Node::Element(child)) => Some(child),
        _ => None,
    })
}

/// The one element `at` names, whole.
pub fn piece(html: &str, at: &At) -> IdeResult<String> {
    let root = parse(html)?;
    let found = one(&root, at)?;
    Ok(written(Index::new(&root).places[found].el))
}

/// Selectors of the innermost elements that hold `text`, at most 20.
pub fn find(html: &str, text: &str) -> Vec<String> {
    let Ok(root) = parse(html) else { return Vec::new() };
    let index = Index::new(&root);
    index.with_text(text).into_iter().take(MOST_FOUND).map(|at| index.selector(at)).collect()
}

// Outline

#[derive(Clone, Debug)]
pub struct OutlineOptions {
    pub lines: usize,
    /// Characters of an element's text.
    pub text: usize,
    /// Levels below the outer element. `None`: all.
    pub depth: Option<usize>,
}

impl Default for OutlineOptions {
    fn default() -> Self {
        Self { lines: 120, text: 40, depth: None }
    }
}

struct Line {
    text: String,
    /// The line of the element around it, and that element's place.
    parent: Option<(usize, usize)>,
}

/// What a drawing is made of, one line per element, in at most 6,000 characters. A drawing that can't
/// be read gives the reason.
pub fn outline(html: &str, options: &OutlineOptions) -> String {
    let root = match parse(html) {
        Ok(root) => root,
        Err(e) => return e.message,
    };
    let index = Index::new(&root);
    let mut lines = Vec::new();
    outline_of(&index, 0, 0, None, options, &mut lines);

    // Room for the lines that say what is missing.
    let most = MOST_OUTLINE - 700;
    let mut size = 0;
    let shown = lines
        .iter()
        .take(options.lines.max(1))
        .take_while(|line| {
            size += line.text.chars().count() + 1;
            size <= most
        })
        .count();
    let mut out: String = lines[..shown].iter().flat_map(|line| [line.text.as_str(), "\n"]).collect();
    let mut missing: Vec<(usize, usize)> = Vec::new();
    for line in &lines[shown..] {
        match line.parent {
            // Under a line that is missing itself: that one's parent is named.
            Some((above, _)) if above >= shown => {}
            Some((_, place)) => missing.push((place, 0)),
            None => {}
        }
        if let Some((_, count)) = missing.last_mut() {
            *count += 1;
        }
    }
    missing.dedup_by(|b, a| {
        let same = a.0 == b.0;
        if same {
            a.1 += b.1;
        }
        same
    });
    for (n, (place, count)) in missing.iter().enumerate() {
        let selector = index.selector(*place);
        if n == 4 || selector.len() > 140 {
            let rest: usize = missing[n..].iter().map(|(_, count)| count).sum();
            out.push_str(&format!("… {rest} lines more. Read the part you need.\n"));
            break;
        }
        out.push_str(&format!("… {count} lines more under {selector}. Read that part.\n"));
    }
    out
}

fn outline_of(
    index: &Index<'_>,
    at: usize,
    level: usize,
    parent: Option<(usize, usize)>,
    options: &OutlineOptions,
    lines: &mut Vec<Line>,
) {
    let place = &index.places[at];
    let mut text = format!("{}{}", "  ".repeat(level), described(place.el, options.text));
    let inside = if place.el.tag == "svg" { 0 } else { place.end - at - 1 };
    let folded = options.depth.is_some_and(|most| level >= most) && inside > 0;
    if folded {
        text.push_str(&format!(" … {inside} inside"));
    }
    let own = (lines.len(), at);
    lines.push(Line { text, parent });
    if folded || inside == 0 {
        return;
    }
    let children: Vec<usize> = index.children(at).into_iter().filter(|c| index.places[*c].el.tag != "style").collect();
    let shapes: Vec<String> = children.iter().map(|c| shape(index.places[*c].el, 3)).collect();
    let mut n = 0;
    while n < children.len() {
        let alike = shapes[n..].iter().take_while(|s| **s == shapes[n]).count();
        for child in &children[n..n + alike.min(2)] {
            outline_of(index, *child, level + 1, Some(own), options, lines);
        }
        if alike > 2 {
            let text = format!("{}… {} more like it", "  ".repeat(level + 1), alike - 2);
            lines.push(Line { text, parent: Some(own) });
        }
        n += alike;
    }
}

/// Tags and classes some levels down: rows of one list have the same.
fn shape(el: &Element, deep: usize) -> String {
    let mut out = format!("{}.{}", el.tag, el.attr("class").unwrap_or_default());
    if deep > 0 && el.tag != "svg" {
        out.push('(');
        for child in el.elements() {
            out.push_str(&shape(child, deep - 1));
            out.push(' ');
        }
        out.push(')');
    }
    out
}

/// `tag.class#id "text" [icon add] 980×40`
pub(crate) fn described(el: &Element, text: usize) -> String {
    let mut out = el.tag.clone();
    let icon = el.attr("data-icon");
    if icon.is_none() {
        for class in el.classes() {
            out.push('.');
            out.push_str(class);
        }
    }
    if let Some(id) = el.attr("id") {
        out.push('#');
        out.push_str(id);
    }
    let own = el.own_text();
    if !own.is_empty() {
        out.push_str(&format!(" \"{}\"", cut(&own, text)));
    } else if let Some(said) = ["value", "placeholder"].iter().find_map(|name| el.attr(name)).filter(|v| !v.is_empty())
    {
        out.push_str(&format!(" \"{}\"", cut(said, text)));
    } else if let Some(label) = el.attr("aria-label").filter(|_| el.full_text().is_empty()) {
        out.push_str(&format!(" label \"{}\"", cut(label, text)));
    }
    if let Some(icon) = icon {
        out.push_str(&format!(" [icon {icon}]"));
    }
    match (side(el, "width"), side(el, "height")) {
        (Some(width), Some(height)) => out.push_str(&format!(" {width}×{height}")),
        (Some(width), None) => out.push_str(&format!(" width {width}")),
        (None, Some(height)) => out.push_str(&format!(" height {height}")),
        (None, None) => {}
    }
    cut(&out, 240)
}

/// A size in whole pixels, from the inline style or the attribute.
fn side(el: &Element, name: &str) -> Option<String> {
    let style = el.attr("style").and_then(|style| {
        css::declarations(style).into_iter().rev().find(|(property, _)| property == name).map(|(_, value)| value)
    });
    let value = style.or_else(|| el.attr(name).map(str::to_owned))?;
    let number = value.trim().trim_end_matches("px");
    number.parse::<f64>().is_ok().then(|| number.to_owned())
}
