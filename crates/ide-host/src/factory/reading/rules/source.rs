//! One source file made ready for the rules: comments and the contents of string literals are blanked,
//! so that brackets and names inside them don't count, and the calls, annotations, classes and
//! assignments are found once for all rules. A text scan, not a compiler.

use std::collections::{HashMap, HashSet};

/// Byte offsets in the text, and in the blanked text, which has the same length.
pub(super) type Span = (usize, usize);

/// Holes inside strings inside holes are followed this deep.
const NESTED: u8 = 16;
/// The words in front of a `{` are looked for this far back, in bytes.
const HEAD: usize = 2_000;
/// A value that is longer, in bytes, is no address and no name.
const LONGEST: usize = 4_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Lang {
    CSharp,
    /// TypeScript and JavaScript.
    Script,
    Java,
    Kotlin,
    Python,
    Go,
}

impl Lang {
    pub(super) fn of(path: &str) -> Option<Self> {
        let (_, end) = path.rsplit_once('.')?;
        Some(match end.to_ascii_lowercase().as_str() {
            "cs" => Self::CSharp,
            "ts" | "tsx" | "mts" | "cts" | "js" | "jsx" | "mjs" | "cjs" => Self::Script,
            "java" => Self::Java,
            "kt" => Self::Kotlin,
            "py" => Self::Python,
            "go" => Self::Go,
            _ => return None,
        })
    }
}

/// A part of a string that is put together.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) enum Piece {
    Text(String),
    /// What only the running program knows, as the code calls it.
    Hole(String),
    /// The value of a setting, and the one the code falls back to.
    Setting(String, Option<String>),
}

#[derive(Debug)]
pub(super) struct Literal {
    /// Where its prefix begins (`$"`, `f"`).
    pub(super) start: usize,
    pub(super) end: usize,
    pub(super) pieces: Vec<Piece>,
}

impl Literal {
    pub(super) fn text(&self) -> Option<String> {
        plain(&self.pieces)
    }
}

/// The text of pieces that hold nothing unknown.
pub(super) fn plain(pieces: &[Piece]) -> Option<String> {
    let texts = pieces.iter().map(|p| match p {
        Piece::Text(t) => Some(t.as_str()),
        Piece::Hole(_) | Piece::Setting(..) => None,
    });
    texts.collect()
}

#[derive(Debug)]
struct Pair {
    open: usize,
    close: usize,
    kind: u8,
    parent: Option<usize>,
}

#[derive(Debug)]
pub(super) struct Call {
    pub(super) name: Span,
    /// `app` in `app.get(…)`, `this.http` in `this.http.get(…)`; empty without one.
    pub(super) receiver: Span,
    /// The `)` of the call it is made on: `x()` in `x().y()`.
    pub(super) on: Option<usize>,
    /// Between `<` and `>`.
    pub(super) generic: Option<Span>,
    pub(super) open: usize,
    pub(super) close: usize,
}

/// `[HttpGet("…")]`, `@GetMapping("…")`, `@app.get("…")`.
#[derive(Debug)]
pub(super) struct Mark {
    /// The last word: `HttpGet`, `get`.
    pub(super) name: String,
    /// What is before it: `app`.
    pub(super) receiver: String,
    pub(super) at: usize,
    pub(super) args: Option<Span>,
}

/// The marks in front of one declaration.
#[derive(Debug)]
pub(super) struct Marked {
    pub(super) marks: Vec<Mark>,
    /// Where the declaration goes on.
    pub(super) next: usize,
}

#[derive(Debug)]
pub(super) struct Class {
    pub(super) name: String,
    pub(super) at: usize,
    /// From its name to its body: the bases.
    pub(super) bases: Span,
    pub(super) body: Span,
}

#[derive(Debug)]
struct Scope {
    body: Span,
    /// What stands in front of it: a function's name and parameters, a class's name and bases.
    head: Span,
    parent: Option<usize>,
    class: Option<usize>,
}

#[derive(Debug)]
pub(super) struct Assigned {
    pub(super) value: Span,
    pub(super) scope: Option<usize>,
    /// The class whose field it is; `None` outside of classes and in functions.
    pub(super) class: Option<String>,
    /// Written with `this.` or `self.`.
    member: bool,
    /// The first of its name there, not a new value for one that exists.
    declared: bool,
    /// Never changed later, so other files may rely on it.
    pub(super) constant: bool,
}

pub(super) struct Source {
    pub(super) path: String,
    pub(super) lang: Lang,
    pub(super) text: String,
    /// The text with comments and the contents of literals blanked, byte for byte as long.
    pub(super) code: String,
    /// Where each line begins.
    starts: Vec<usize>,
    literals: Vec<Literal>,
    pairs: Vec<Pair>,
    pub(super) calls: Vec<Call>,
    /// Calls by their `)`.
    closing: HashMap<usize, usize>,
    pub(super) marked: Vec<Marked>,
    pub(super) classes: Vec<Class>,
    scopes: Vec<Scope>,
    pub(super) assigned: HashMap<String, Vec<Assigned>>,
    /// Names whose value is changed in place (`url += …`).
    unsteady: HashSet<String>,
    /// Fields and parameters Spring fills from a setting: `@Value("${payments.url}")`.
    pub(super) valued: HashMap<String, String>,
}

pub(super) enum Found {
    One(Span),
    /// More than one value, or one that changes.
    Unclear,
    Nothing,
}

impl Source {
    pub(super) fn new(path: String, lang: Lang, text: String) -> Self {
        let (code, literals) = blank(&text, lang);
        let pairs = pairs(code.as_bytes());
        let starts = line_starts(&text);
        let mut source = Self {
            path,
            lang,
            text,
            code,
            starts,
            literals,
            pairs,
            calls: Vec::new(),
            closing: HashMap::new(),
            marked: Vec::new(),
            classes: Vec::new(),
            scopes: Vec::new(),
            assigned: HashMap::new(),
            unsteady: HashSet::new(),
            valued: HashMap::new(),
        };
        source.calls = source.find_calls();
        source.closing = source.calls.iter().enumerate().map(|(n, c)| (c.close, n)).collect();
        source.find_scopes();
        source.marked = source.find_marks();
        source.find_assigned();
        source.find_valued();
        source
    }

    pub(super) fn slice(&self, (from, to): Span) -> &str {
        self.code.get(from..to).unwrap_or("")
    }

    pub(super) fn mentions(&self, words: &[&str]) -> bool {
        words.iter().any(|w| self.text.contains(w))
    }

    pub(super) fn name(&self, call: &Call) -> &str {
        self.slice(call.name)
    }

    /// The last word of what a call is made on: `http` in `this.http.get(…)`.
    pub(super) fn receiver(&self, call: &Call) -> &str {
        last_word(self.slice(call.receiver))
    }

    /// Where the expression of a call begins: at what it is made on.
    pub(super) fn start(&self, call: &Call) -> usize {
        if call.receiver.0 < call.receiver.1 { call.receiver.0 } else { call.name.0 }
    }

    /// The text of a line, 0-based.
    pub(super) fn line_text(&self, line: u32) -> &str {
        line_of(&self.text, &self.starts, line)
    }

    /// From an offset to the end of its statement.
    pub(super) fn statement(&self, from: usize) -> Span {
        let far = floor(&self.code, self.code.len().min(from + LONGEST));
        self.split((from, far), ";").first().copied().unwrap_or((from, far))
    }

    pub(super) fn call_closing(&self, close: usize) -> Option<&Call> {
        self.closing.get(&close).map(|n| &self.calls[*n])
    }

    pub(super) fn literal_at(&self, start: usize) -> Option<&Literal> {
        self.literals.binary_search_by_key(&start, |l| l.start).ok().map(|n| &self.literals[n])
    }

    /// The literals inside a span, in order.
    pub(super) fn literals_in(&self, (from, to): Span) -> &[Literal] {
        let first = self.literals.partition_point(|l| l.start < from);
        let end = self.literals.partition_point(|l| l.start < to);
        &self.literals[first..end.max(first)]
    }

    /// The text of the literal a span is, as a whole and with nothing unknown in it.
    pub(super) fn string(&self, span: Span) -> Option<String> {
        let (from, to) = self.trim(span);
        self.literal_at(from).filter(|l| l.end == to)?.text()
    }

    pub(super) fn trim(&self, (from, to): Span) -> Span {
        let text = self.slice((from, to));
        let start = from + (text.len() - text.trim_start().len());
        (start, start + text.trim().len())
    }

    fn close_of(&self, open: usize) -> usize {
        match self.pairs.binary_search_by_key(&open, |p| p.open) {
            Ok(n) => self.pairs[n].close,
            Err(_) => open,
        }
    }

    /// What is inside `(…)` when the brackets hold the whole span.
    pub(super) fn in_brackets(&self, span: Span) -> Option<Span> {
        let whole = self.code.as_bytes().get(span.0) == Some(&b'(') && self.close_of(span.0) + 1 == span.1;
        whole.then(|| self.trim((span.0 + 1, span.1 - 1)))
    }

    /// The innermost bracket around an offset.
    fn around(&self, at: usize) -> Option<&Pair> {
        let mut n = self.pairs.partition_point(|p| p.open < at).checked_sub(1);
        while let Some(k) = n {
            if self.pairs[k].close >= at {
                return Some(&self.pairs[k]);
            }
            n = self.pairs[k].parent;
        }
        None
    }

    /// What `split` separates between two offsets, outside of brackets.
    pub(super) fn split(&self, (from, to): Span, split: &str) -> Vec<Span> {
        let b = self.code.as_bytes();
        let (mut out, mut start, mut i) = (Vec::new(), from, from);
        let to = to.min(b.len());
        while i < to {
            if matches!(b[i], b'(' | b'[' | b'{') {
                i = self.close_of(i).max(i) + 1;
            } else if b[i..to].starts_with(split.as_bytes()) {
                out.push(self.trim((start, i)));
                i += split.len();
                start = i;
            } else {
                i += 1;
            }
        }
        out.push(self.trim((start.min(to), to)));
        out
    }

    /// The arguments of the bracket that opens and closes there.
    pub(super) fn args(&self, open: usize, close: usize) -> Vec<Span> {
        let mut out = self.split((open + 1, close.max(open + 1)), ",");
        out.retain(|a| a.0 < a.1);
        out
    }

    pub(super) fn args_of(&self, call: &Call) -> Vec<Span> {
        self.args(call.open, call.close)
    }

    /// `name: value` and `name = value`.
    pub(super) fn named(&self, arg: Span) -> Option<(&str, Span)> {
        let text = self.slice(arg);
        let end = text.find(|c: char| !is_word(c)).filter(|n| *n > 0)?;
        let rest = text[end..].trim_start();
        let sign = rest.bytes().next()?;
        let next = rest.as_bytes().get(1).copied().unwrap_or(b' ');
        if !(sign == b':' && next != b':' || sign == b'=' && !matches!(next, b'=' | b'>' | b'~')) {
            return None;
        }
        let from = arg.0 + (text.len() - rest.len()) + 1;
        Some((&text[..end], self.trim((from, arg.1))))
    }

    /// The first argument without a name.
    pub(super) fn positional(&self, args: &[Span], n: usize) -> Option<Span> {
        args.iter().copied().filter(|a| self.named(*a).is_none()).nth(n)
    }

    pub(super) fn named_among(&self, args: &[Span], names: &[&str]) -> Option<Span> {
        args.iter().filter_map(|a| self.named(*a)).find(|(n, _)| names.contains(n)).map(|(_, value)| value)
    }

    /// The members of an object literal (`{ method: "POST" }`), or `None` when it is something else.
    pub(super) fn members(&self, span: Span) -> Option<Vec<Span>> {
        let (from, to) = self.trim(span);
        let whole = self.code.as_bytes().get(from) == Some(&b'{') && self.close_of(from) + 1 == to;
        whole.then(|| self.args(from, to - 1))
    }

    /// The members of the object that opens there.
    pub(super) fn object_at(&self, open: usize) -> Option<Vec<Span>> {
        self.members((open, self.close_of(open) + 1))
    }

    /// 0-based.
    pub(super) fn line(&self, at: usize) -> u32 {
        (self.starts.partition_point(|s| *s <= at) - 1) as u32
    }

    /// The class around an offset.
    pub(super) fn class_at(&self, at: usize) -> Option<&Class> {
        let mut n = self.scope_at(at);
        while let Some(k) = n {
            if let Some(class) = self.scopes[k].class {
                return Some(&self.classes[class]);
            }
            n = self.scopes[k].parent;
        }
        None
    }

    /// The marks of a class: those with nothing but modifiers between them and its name.
    pub(super) fn marks_of(&self, class: &Class) -> Vec<&Mark> {
        let before = |m: &&Marked| m.next <= class.at && !self.slice((m.next, class.at)).contains(['{', '}', ';', '(']);
        let last = self.marked.partition_point(|m| m.next <= class.at);
        self.marked[..last].iter().rev().take(4).filter(before).flat_map(|m| &m.marks).collect()
    }

    /// Whether the marks stand in front of a class and not of one of its members.
    pub(super) fn is_of_class(&self, marked: &Marked) -> bool {
        let n = self.classes.partition_point(|c| c.at < marked.next);
        self.classes.get(n).is_some_and(|c| !self.slice((marked.next, c.at)).contains(['{', '}', ';', '(']))
    }

    fn scope_at(&self, at: usize) -> Option<usize> {
        let mut n = self.scopes.partition_point(|s| s.body.0 < at).checked_sub(1);
        while let Some(k) = n {
            if self.scopes[k].body.1 >= at {
                return Some(k);
            }
            n = self.scopes[k].parent;
        }
        None
    }

    /// Whether a function around `at` has a parameter (or a loop a variable) of that name.
    pub(super) fn is_parameter(&self, name: &str, at: usize) -> bool {
        let mut n = self.scope_at(at);
        while let Some(k) = n {
            let scope = &self.scopes[k];
            let head = self.slice(scope.head).trim_start();
            let first = head.split(|c: char| !is_word(c)).next().unwrap_or("");
            let asks = matches!(first, "if" | "while" | "switch" | "else" | "elif");
            // The head of `const paths = {`: the value is there, not a parameter.
            let value = head.trim_end().ends_with('=');
            if !asks && !value && has_word(head, name) {
                return true;
            }
            n = scope.parent;
        }
        // `(url) => fetch(url)`, `url -> get(url)`, `string Get(string url) => …`.
        let from = floor(&self.code, at.saturating_sub(HEAD));
        let before = &self.code[from..at];
        let start = before.rfind([';', '{', '}']).map_or(0, |n| n + 1);
        let mut arrows = before[start..].match_indices("=>").chain(before[start..].match_indices("->"));
        let named = arrows.any(|(n, _)| {
            let head = before[..start + n].trim_end();
            // Only the parameters: without a `;` the lines above are in here as well.
            let open = head.ends_with(')').then(|| self.around(from + head.len() - 1)).flatten().map(|p| p.open);
            let line = head.rfind('\n').map_or(from, |n| from + n + 1);
            has_word(self.slice((open.unwrap_or(line), from + head.len())), name)
        });
        named || before[start..].rfind("lambda ").is_some_and(|n| has_word(&before[start + n..], name))
    }

    /// The one value a name has at an offset.
    pub(super) fn assigned_at(&self, name: &str, at: usize, member: bool) -> Found {
        if self.unsteady.contains(name) {
            return Found::Unclear;
        }
        let Some(all) = self.assigned.get(name) else { return Found::Nothing };
        if !member {
            let holds = |a: &&Assigned| {
                !a.member && a.value.1 <= at && a.scope.is_none_or(|s| self.scopes[s].body.1 >= at && !self.is_class(s))
            };
            let start = |a: &Assigned| a.scope.map_or(0, |s| self.scopes[s].body.0 + 1);
            if let Some(near) = all.iter().filter(holds).max_by_key(|a| start(a)) {
                let end = near.scope.map_or(usize::MAX, |s| self.scopes[s].body.1);
                // Another value inside the same function may be the one that holds.
                let others = all.iter().filter(|a| !std::ptr::eq(*a, near) && !a.member);
                let mut others = others.filter(|a| a.value.0 >= start(near) && a.value.1 <= end);
                if others.any(|a| a.scope == near.scope || !a.declared) {
                    return Found::Unclear;
                }
                return Found::One(near.value);
            }
        }
        let field = |a: &&Assigned| a.member || a.scope.is_none_or(|s| self.is_class(s));
        let class = self.class_at(at).map(|c| c.name.as_str());
        let own = |a: &&Assigned| a.class.is_none() || a.class.as_deref() == class;
        let mut fields = all.iter().filter(field).filter(own);
        match (fields.next(), fields.next()) {
            (Some(one), None) if !(one.value.0..=one.value.1).contains(&at) => Found::One(one.value),
            (None, _) => Found::Nothing,
            _ => Found::Unclear,
        }
    }

    fn is_class(&self, scope: usize) -> bool {
        self.scopes[scope].class.is_some()
    }

    /// Whether an import statement of the file brings the name.
    pub(super) fn imports(&self, name: &str) -> bool {
        let mut from = 0;
        for line in self.code.split_inclusive('\n') {
            let at = from;
            from += line.len();
            let start = line.trim_start();
            let brings = start.starts_with("import ")
                || start.starts_with("import{")
                || (self.lang == Lang::Python && start.starts_with("from "))
                || (self.lang == Lang::Script && line.contains("require("));
            if !brings {
                continue;
            }
            // `import {` goes on over lines.
            let end = line.find(['{', '(']).map_or(from, |n| self.close_of(at + n).max(from).min(self.code.len()));
            if has_word(self.slice((at, end)), name) {
                return true;
            }
        }
        false
    }

    // -------------------------------------------------------------------------------------------

    fn find_calls(&self) -> Vec<Call> {
        let b = self.code.as_bytes();
        let mut out = Vec::new();
        for pair in self.pairs.iter().filter(|p| p.kind == b'(') {
            let mut k = back_over_space(b, pair.open);
            let mut generic = None;
            if k > 0 && b[k - 1] == b'>' {
                let Some(open) = angle(b, k) else { continue };
                generic = Some((open + 1, k - 1));
                k = back_over_space(b, open);
            }
            let start = back_over_word(b, k);
            if start == k {
                continue;
            }
            let name = (start, k);
            if matches!(
                self.slice(name),
                "if" | "for" | "while" | "switch" | "catch" | "return" | "function" | "and" | "or"
            ) {
                continue;
            }
            let mut r = back_over_space(b, start);
            let (mut receiver, mut on) = ((start, start), None);
            if r > 0 && (b[r - 1] == b'.' || b[..r].ends_with(b"::")) {
                r -= if b[r - 1] == b'.' { 1 } else { 2 };
                while r > 0 && matches!(b[r - 1], b'?' | b'!') {
                    r -= 1;
                }
                r = back_over_space(b, r);
                if r > 0 && b[r - 1] == b')' {
                    on = Some(r - 1);
                } else {
                    let mut s = r;
                    while s > 0 && (is_word_byte(b[s - 1]) || matches!(b[s - 1], b'.' | b'?' | b'!')) {
                        s -= 1;
                    }
                    receiver = (s, r);
                }
            }
            out.push(Call { name, receiver, on, generic, open: pair.open, close: pair.close });
        }
        out
    }

    fn find_scopes(&mut self) {
        let mut scopes: Vec<Scope> = Vec::new();
        if self.lang == Lang::Python {
            scopes = self.python_scopes();
        } else {
            // Pairs that are no braces are left out; a scope's parent is found through them.
            let mut of_pair: HashMap<usize, usize> = HashMap::new();
            for (n, pair) in self.pairs.iter().enumerate().filter(|(_, p)| p.kind == b'{') {
                let from = floor(&self.code, pair.open.saturating_sub(HEAD));
                let before = &self.code[from..pair.open];
                let head = from + before.rfind([';', '{', '}']).map_or(0, |n| n + 1);
                let mut parent = pair.parent;
                while let Some(p) = parent.filter(|p| !of_pair.contains_key(p)) {
                    parent = self.pairs[p].parent;
                }
                of_pair.insert(n, scopes.len());
                scopes.push(Scope {
                    body: (pair.open, pair.close),
                    head: (head, pair.open),
                    parent: parent.map(|p| of_pair[&p]),
                    class: None,
                });
            }
        }
        for scope in &mut scopes {
            let Some((name, at)) = class_in(&self.code[scope.head.0..scope.head.1], self.lang) else { continue };
            let at = scope.head.0 + at;
            scope.class = Some(self.classes.len());
            self.classes.push(Class { at, bases: (at + name.len(), scope.head.1), name, body: scope.body });
        }
        self.scopes = scopes;
    }

    /// Functions and classes by their indent.
    fn python_scopes(&self) -> Vec<Scope> {
        let mut out: Vec<Scope> = Vec::new();
        let mut open: Vec<(usize, usize)> = Vec::new();
        let mut at = 0;
        // Lines inside brackets have an indent of their own.
        let mut inside_until = 0;
        for line in self.code.split_inclusive('\n') {
            let start = at;
            at += line.len();
            let body = line.trim_start_matches([' ', '\t']);
            if body.trim().is_empty() || start < inside_until {
                continue;
            }
            let indent = line.len() - body.len();
            if let Some(n) = line.bytes().position(|c| matches!(c, b'(' | b'[' | b'{')) {
                inside_until = self.close_of(start + n);
            }
            while let Some((n, _)) = open.last().copied().filter(|(_, i)| *i >= indent) {
                out[n].body.1 = start;
                open.pop();
            }
            if !["def ", "async def ", "class "].iter().any(|w| body.starts_with(w)) {
                continue;
            }
            let from = start + indent;
            let far = floor(&self.code, self.code.len().min(from + HEAD));
            let end = self.split((from, far), ":").first().map_or(at, |s| s.1);
            out.push(Scope {
                body: (end, self.code.len()),
                head: (from, end),
                parent: open.last().map(|(n, _)| *n),
                class: None,
            });
            open.push((out.len() - 1, indent));
        }
        out
    }

    fn find_marks(&self) -> Vec<Marked> {
        let b = self.code.as_bytes();
        let mut marks: Vec<Mark> = Vec::new();
        let mut ends: Vec<usize> = Vec::new();
        match self.lang {
            Lang::Go => return Vec::new(),
            Lang::CSharp => {
                for pair in self.pairs.iter().filter(|p| p.kind == b'[') {
                    let k = back_over_space(b, pair.open);
                    if k > 0 && !matches!(b[k - 1], b'{' | b'}' | b';' | b']' | b'(' | b',') {
                        continue;
                    }
                    for arg in self.args(pair.open, pair.close) {
                        let mut from = arg.0;
                        // `[return: …]`.
                        if let Some((_, rest)) = self.named(arg).filter(|(n, _)| n.chars().all(char::is_lowercase)) {
                            from = rest.0;
                        }
                        let Some((name, receiver, end)) = dotted(b, from) else { continue };
                        let args = (b.get(end) == Some(&b'(')).then(|| (end, self.close_of(end)));
                        let name = name.strip_suffix("Attribute").unwrap_or(&name).to_owned();
                        marks.push(Mark { name, receiver, at: from, args });
                        ends.push(pair.close + 1);
                    }
                }
            }
            Lang::Script | Lang::Java | Lang::Kotlin | Lang::Python => {
                for (at, _) in self.code.match_indices('@') {
                    if at > 0 && is_word_byte(b[at - 1]) {
                        continue;
                    }
                    let Some(mut read) = dotted(b, at + 1) else { continue };
                    // Kotlin's `@field:Value(…)`.
                    if self.lang == Lang::Kotlin && b.get(read.2) == Some(&b':') {
                        let Some(next) = dotted(b, read.2 + 1) else { continue };
                        read = next;
                    }
                    let (name, receiver, end) = read;
                    let args = (b.get(end) == Some(&b'(')).then(|| (end, self.close_of(end)));
                    let end = args.map_or(end, |a| a.1 + 1);
                    marks.push(Mark { name, receiver, at, args });
                    ends.push(end);
                }
            }
        }
        let mut out: Vec<Marked> = Vec::new();
        for (mark, end) in marks.into_iter().zip(ends) {
            let next = over_space(b, end);
            match out.last_mut() {
                // The next one of the same declaration, or of the same `[…]`.
                Some(last)
                    if last.next == mark.at || last.next == over_space_and_open(b, mark.at) || last.next == next =>
                {
                    last.next = next;
                    last.marks.push(mark);
                }
                _ => out.push(Marked { marks: vec![mark], next }),
            }
        }
        out
    }

    fn find_assigned(&mut self) {
        let b = self.code.as_bytes();
        let mut found: Vec<(String, Assigned)> = Vec::new();
        let mut unsteady = HashSet::new();
        for (at, _) in self.code.match_indices('=') {
            let next = b.get(at + 1).copied().unwrap_or(b' ');
            let before = if at > 0 { b[at - 1] } else { b' ' };
            if matches!(next, b'=' | b'>' | b'~') || matches!(before, b'=' | b'!' | b'<' | b'>') {
                continue;
            }
            let grouped = |open: usize| {
                let k = back_over_space(b, open);
                self.lang == Lang::Go && matches!(&self.code[back_over_word(b, k)..k], "const" | "var")
            };
            if self.around(at).is_some_and(|p| p.kind != b'{' && !grouped(p.open)) {
                continue;
            }
            let from = floor(&self.code, at.saturating_sub(300));
            let left = &self.code[from..at];
            // Only the line it is on, except where a type stands above its name.
            let left = &left[left.rfind([';', '{', '}', '(', ')', ',', '\n']).map_or(0, |n| n + 1)..];
            if matches!(before, b'+' | b'-' | b'*' | b'/' | b'%' | b'&' | b'|' | b'^' | b'?') {
                unsteady.insert(last_word(left.trim_end_matches(|c: char| !is_word(c))).to_owned());
                continue;
            }
            let Some((name, words)) = target(left.trim_end_matches(':'), self.lang) else { continue };
            let member = ["this.", "self."].iter().any(|p| name.starts_with(p));
            let bare = name.trim_start_matches("this.").trim_start_matches("self.").to_owned();
            if bare.contains('.') {
                continue;
            }
            let scope = self.scope_at(at);
            let class = (member || scope.is_some_and(|s| self.is_class(s)))
                .then(|| self.class_at(at).map(|c| c.name.clone()))
                .flatten();
            let word = |w: &str| words.contains(&w);
            let grouped = self.around(at).is_some_and(|p| p.kind == b'(');
            let constant = match self.lang {
                Lang::CSharp => word("const") || (word("static") && word("readonly")),
                Lang::Java => word("static") && word("final"),
                Lang::Kotlin => word("val"),
                Lang::Script => word("const") || word("readonly"),
                Lang::Go => word("const") || grouped,
                Lang::Python => bare.chars().any(char::is_uppercase) && !bare.chars().any(char::is_lowercase),
            } && scope.is_none_or(|s| self.is_class(s));
            let value = self.trim((at + 1, self.value_end(at + 1)));
            let declared = !words.is_empty() || before == b':' || grouped;
            found.push((bare, Assigned { value, scope, class, member, declared, constant }));
        }
        for (name, assigned) in found {
            self.assigned.entry(name).or_default().push(assigned);
        }
        self.unsteady = unsteady;
    }

    /// The end of the value that begins at `from`.
    fn value_end(&self, from: usize) -> usize {
        let b = self.code.as_bytes();
        let lines = !matches!(self.lang, Lang::CSharp | Lang::Java);
        let mut i = from;
        let end = b.len().min(from + LONGEST);
        while i < end {
            match b[i] {
                b'(' | b'[' | b'{' => i = self.close_of(i).max(i),
                b')' | b']' | b'}' | b';' => return i,
                b',' if self.lang == Lang::Script => return i,
                b'\n' if lines => {
                    let before = b[back_over_space(b, i).saturating_sub(1)];
                    let next = b.get(over_space(b, i)).copied().unwrap_or(0);
                    let goes_on = matches!(before, b'+' | b'=' | b'(' | b'|' | b'&' | b'?' | b'\\' | b',')
                        || (self.lang != Lang::Python && matches!(next, b'.' | b'+' | b'?' | b'|'));
                    if !goes_on {
                        return i;
                    }
                }
                _ => {}
            }
            i += 1;
        }
        i.min(b.len())
    }

    fn find_valued(&mut self) {
        if !matches!(self.lang, Lang::Java | Lang::Kotlin) {
            return;
        }
        let mut valued = HashMap::new();
        for marked in &self.marked {
            let Some(mark) = marked.marks.iter().find(|m| m.name == "Value") else { continue };
            let Some(key) = mark.args.and_then(|a| self.string((a.0 + 1, a.1))).as_deref().and_then(placeholder) else {
                continue;
            };
            let rest = &self.code[marked.next..];
            let rest = &rest[..rest.find([';', ',', ')', '=', '\n']).unwrap_or(rest.len())];
            // Kotlin has the type behind the name.
            let name = last_word(rest.split(':').next().unwrap_or(rest).trim_end());
            if !name.is_empty() {
                valued.insert(name.to_owned(), key);
            }
        }
        self.valued = valued;
    }
}

pub(super) fn line_starts(text: &str) -> Vec<usize> {
    std::iter::once(0).chain(text.match_indices('\n').map(|(n, _)| n + 1)).collect()
}

pub(super) fn line_of<'a>(text: &'a str, starts: &[usize], line: u32) -> &'a str {
    let from = starts.get(line as usize).copied().unwrap_or(text.len());
    let to = starts.get(line as usize + 1).copied().unwrap_or(text.len());
    &text[from..to]
}

/// `payments.url` of `${payments.url}` and `${payments.url:http://localhost}`.
pub(super) fn placeholder(text: &str) -> Option<String> {
    let inner = text.trim().strip_prefix("${")?.strip_suffix('}')?;
    let key = inner.split(':').next().unwrap_or(inner).trim();
    (!key.is_empty() && !key.contains(['$', '{', ' '])).then(|| key.to_owned())
}

/// The name on the left of a `=`, and the other words there.
fn target(left: &str, lang: Lang) -> Option<(String, Vec<&str>)> {
    const MODIFIERS: &[&str] = &[
        "export",
        "default",
        "const",
        "let",
        "var",
        "val",
        "private",
        "public",
        "protected",
        "internal",
        "readonly",
        "static",
        "final",
        "override",
        "declare",
        "abstract",
        "lateinit",
        "open",
    ];
    let left = left.trim();
    let words: Vec<&str> = left.split_whitespace().collect();
    let name = match lang {
        // `private static final String BASE`: the name is last.
        Lang::CSharp | Lang::Java => *words.last()?,
        _ => words.iter().find(|w| !MODIFIERS.contains(w))?.trim_end_matches([':', '?', '!']),
    };
    let name = name.split(':').next().unwrap_or(name);
    let fits = !name.is_empty()
        && name.chars().all(|c| is_word(c) || c == '.')
        && !name.starts_with(|c: char| c.is_ascii_digit() || c == '.');
    fits.then(|| (name.to_owned(), words.into_iter().filter(|w| *w != name).collect()))
}

/// The class a head declares, and where its name begins.
fn class_in(head: &str, lang: Lang) -> Option<(String, usize)> {
    let words: &[&str] = match lang {
        Lang::CSharp => &["class", "interface", "record", "struct"],
        Lang::Java => &["class", "interface", "record"],
        Lang::Kotlin => &["class", "interface", "object"],
        Lang::Script => &["class", "interface"],
        Lang::Python => &["class"],
        // `type Client struct {`: methods are written outside of it.
        Lang::Go => &[],
    };
    for word in words {
        for (at, _) in head.match_indices(word) {
            let b = head.as_bytes();
            let end = at + word.len();
            // `where T : class`, `Foo::class`, `subclass`.
            let before = head[..at].trim_end();
            if (at > 0 && is_word_byte(b[at - 1])) || before.ends_with([':', '.', ',', '=', '(']) {
                continue;
            }
            let start = over_space(b, end);
            if start == end || start >= b.len() || !is_word_byte(b[start]) {
                continue;
            }
            let name: String = head[start..].chars().take_while(|c| is_word(*c)).collect();
            // `record struct Money`, `enum class Kind`.
            if matches!(name.as_str(), "class" | "struct" | "extends" | "implements") {
                continue;
            }
            return Some((name, start));
        }
    }
    None
}

/// The word at `from` with what is before its last dot, and where it ends.
fn dotted(b: &[u8], from: usize) -> Option<(String, String, usize)> {
    let mut end = from;
    while end < b.len() && (is_word_byte(b[end]) || b[end] == b'.') {
        end += 1;
    }
    let whole = std::str::from_utf8(b.get(from..end)?).ok()?;
    let (receiver, name) = whole.rsplit_once('.').unwrap_or(("", whole));
    (!name.is_empty()).then(|| (name.to_owned(), receiver.to_owned(), end))
}

pub(super) fn is_word(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '$')
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$') || b >= 0x80
}

pub(super) fn last_word(text: &str) -> &str {
    let end = text.trim_end_matches(|c: char| !is_word(c));
    end.rfind(|c: char| !is_word(c)).map_or(end, |n| &end[n + end[n..].chars().next().map_or(1, char::len_utf8)..])
}

pub(super) fn has_word(text: &str, word: &str) -> bool {
    let b = text.as_bytes();
    !word.is_empty()
        && text.match_indices(word).any(|(at, _)| {
            let end = at + word.len();
            (at == 0 || !is_word_byte(b[at - 1])) && (end >= b.len() || !is_word_byte(b[end]))
        })
}

fn over_space(b: &[u8], mut at: usize) -> usize {
    while at < b.len() && b[at].is_ascii_whitespace() {
        at += 1;
    }
    at
}

/// Where a C# section opens whose first mark is at `at`.
fn over_space_and_open(b: &[u8], at: usize) -> usize {
    let k = back_over_space(b, at);
    if k > 0 && b[k - 1] == b'[' { k - 1 } else { at }
}

fn back_over_space(b: &[u8], mut at: usize) -> usize {
    while at > 0 && b[at - 1].is_ascii_whitespace() {
        at -= 1;
    }
    at
}

fn back_over_word(b: &[u8], mut at: usize) -> usize {
    while at > 0 && is_word_byte(b[at - 1]) {
        at -= 1;
    }
    at
}

/// The `<` of the type arguments that end before `end`.
fn angle(b: &[u8], end: usize) -> Option<usize> {
    let mut depth = 0;
    for k in (end.saturating_sub(300)..end).rev() {
        match b[k] {
            b'>' if k > 0 && matches!(b[k - 1], b'=' | b'-') => return None,
            b'>' => depth += 1,
            b'<' => {
                depth -= 1;
                if depth == 0 {
                    return Some(k);
                }
            }
            c if is_word_byte(c) || c.is_ascii_whitespace() || b",.?[]:|&'\"*{}".contains(&c) => {}
            _ => return None,
        }
    }
    None
}

/// The nearest character boundary at or before `at`.
fn floor(text: &str, mut at: usize) -> usize {
    while !text.is_char_boundary(at) {
        at -= 1;
    }
    at
}

fn pairs(b: &[u8]) -> Vec<Pair> {
    let mut out: Vec<Pair> = Vec::new();
    let mut open: Vec<usize> = Vec::new();
    for (at, c) in b.iter().enumerate() {
        match c {
            b'(' | b'[' | b'{' => {
                out.push(Pair { open: at, close: b.len(), kind: *c, parent: open.last().copied() });
                open.push(out.len() - 1);
            }
            b')' | b']' | b'}' => {
                let kind = match c {
                    b')' => b'(',
                    b']' => b'[',
                    _ => b'{',
                };
                // One that was never closed doesn't swallow the rest of the file.
                let near = open.iter().rev().take(8).position(|n| out[*n].kind == kind);
                let Some(skipped) = near else { continue };
                for _ in 0..=skipped {
                    if let Some(n) = open.pop() {
                        out[n].close = at;
                    }
                }
            }
            _ => {}
        }
    }
    out
}

// ------------------------------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq)]
enum Holes {
    None,
    /// `{name}`, with `{{` for a brace.
    Brace,
    /// `${name}`.
    Dollar,
    /// `${name}` and `$name`.
    Bare,
    /// Has holes, of a form that is not read.
    Opaque,
}

struct Opened {
    /// The first quote, and how many there are.
    quote: usize,
    fence: usize,
    /// A `\` is only a `\`.
    raw: bool,
    /// Goes on over lines.
    lines: bool,
    /// Two quotes stand for one.
    doubled: bool,
    holes: Holes,
}

fn blank(text: &str, lang: Lang) -> (String, Vec<Literal>) {
    let b = text.as_bytes();
    let mut out = b.to_vec();
    let mut literals = Vec::new();
    let mut clear = |from: usize, to: usize| {
        for c in out.iter_mut().take(to).skip(from) {
            if *c != b'\n' {
                *c = b' ';
            }
        }
    };
    let (mut i, mut first) = (0, true);
    // What stands before a `/` tells a regular expression from a division.
    let mut before: &[u8] = b"";
    while i < b.len() {
        let c = b[i];
        if c.is_ascii_whitespace() {
            first |= c == b'\n';
            i += 1;
            continue;
        }
        let line = std::mem::take(&mut first);
        let note = match lang {
            Lang::Python => c == b'#',
            Lang::CSharp if line && c == b'#' => true,
            _ => b[i..].starts_with(b"//"),
        };
        if note {
            let end = b[i..].iter().position(|c| *c == b'\n').map_or(b.len(), |n| i + n);
            clear(i, end);
            i = end;
            continue;
        }
        if lang != Lang::Python && b[i..].starts_with(b"/*") {
            let end = find(b, b"*/", i + 2).map_or(b.len(), |n| n + 2);
            clear(i, end);
            i = end;
            continue;
        }
        if let Some(opened) = opens(b, i, lang) {
            let (inner, end, pieces) = literal(b, &opened);
            clear(opened.quote + opened.fence, inner);
            literals.push(Literal { start: i, end, pieces });
            before = b"\"";
            i = end;
            continue;
        }
        // A character: `'"'` opens no string.
        if c == b'\'' && !matches!(lang, Lang::Script | Lang::Python) {
            let mut k = i + 1;
            while k < b.len() && b[k] != b'\'' && b[k] != b'\n' {
                k += if b[k] == b'\\' { 2 } else { 1 };
            }
            let end = k.min(b.len());
            clear(i + 1, end);
            i = if b.get(end) == Some(&b'\'') { end + 1 } else { end };
            continue;
        }
        if lang == Lang::Script
            && c == b'/'
            && expects_value(before)
            && let Some(end) = pattern_end(b, i)
        {
            clear(i, end);
            before = b"\"";
            i = end;
            continue;
        }
        let start = i;
        i += 1;
        if is_word_byte(c) {
            while i < b.len() && is_word_byte(b[i]) {
                i += 1;
            }
        }
        before = &b[start..i];
    }
    // Only whole characters are blanked, between quotes that are ASCII.
    let code = String::from_utf8(out).unwrap_or_else(|_| " ".repeat(b.len()));
    (code, literals)
}

fn find(b: &[u8], what: &[u8], from: usize) -> Option<usize> {
    b.get(from..)?.windows(what.len()).position(|w| w == what).map(|n| from + n)
}

fn expects_value(before: &[u8]) -> bool {
    match before {
        b"" | b"return" | b"typeof" | b"case" | b"in" | b"of" | b"new" | b"await" => true,
        [c] => b"(,=:[!&|?{;+-*%~^".contains(c),
        _ => false,
    }
}

/// The end of a regular expression that begins at `at`, or `None` for a division.
fn pattern_end(b: &[u8], at: usize) -> Option<usize> {
    let mut inside = false;
    let mut k = at + 1;
    while k < b.len() {
        match b[k] {
            b'\n' => return None,
            b'\\' if b.get(k + 1) != Some(&b'\n') => k += 1,
            b'[' => inside = true,
            b']' => inside = false,
            b'/' if !inside => return Some(k + 1),
            _ => {}
        }
        k += 1;
    }
    None
}

fn opens(b: &[u8], at: usize, lang: Lang) -> Option<Opened> {
    let run = |from: usize, quote: u8| b[from..].iter().take_while(|c| **c == quote).count();
    let simple = Opened { quote: at, fence: 1, raw: false, lines: false, doubled: false, holes: Holes::None };
    match lang {
        Lang::CSharp => {
            let signs = b[at..].iter().take_while(|c| matches!(c, b'$' | b'@')).count();
            let quote = at + signs;
            if b.get(quote) != Some(&b'"') {
                return None;
            }
            let dollars = b[at..quote].iter().filter(|c| **c == b'$').count();
            let holes = match dollars {
                0 => Holes::None,
                1 => Holes::Brace,
                _ => Holes::Opaque,
            };
            let quotes = run(quote, b'"');
            if quotes >= 3 {
                return Some(Opened { quote, fence: quotes, raw: true, lines: true, doubled: false, holes });
            }
            let verbatim = b[at..quote].contains(&b'@');
            Some(Opened { quote, fence: 1, raw: verbatim, lines: verbatim, doubled: verbatim, holes })
        }
        Lang::Script => match b[at] {
            b'"' | b'\'' => Some(simple),
            b'`' => Some(Opened { lines: true, holes: Holes::Dollar, ..simple }),
            _ => None,
        },
        Lang::Java | Lang::Kotlin => {
            if b[at] != b'"' {
                return None;
            }
            let kotlin = lang == Lang::Kotlin;
            let holes = if kotlin { Holes::Bare } else { Holes::None };
            Some(match run(at, b'"') {
                3.. => Opened { fence: 3, raw: kotlin, lines: true, holes, ..simple },
                _ => Opened { holes, ..simple },
            })
        }
        Lang::Go => match b[at] {
            b'"' => Some(simple),
            b'`' => Some(Opened { raw: true, lines: true, ..simple }),
            _ => None,
        },
        Lang::Python => {
            let signs = b[at..].iter().take(2).take_while(|c| b"rRbBfFuU".contains(c)).count();
            let quote = at + signs;
            let sign = *b.get(quote).filter(|c| matches!(c, b'"' | b'\''))?;
            let has = |c: u8| b[at..quote].iter().any(|p| p.eq_ignore_ascii_case(&c));
            let holes = if has(b'f') { Holes::Brace } else { Holes::None };
            let fence = if run(quote, sign) >= 3 { 3 } else { 1 };
            Some(Opened { quote, fence, raw: has(b'r'), lines: fence == 3, doubled: false, holes })
        }
    }
}

/// Where the contents of a literal end, where it ends itself, and what it is made of.
fn literal(b: &[u8], o: &Opened) -> (usize, usize, Vec<Piece>) {
    let quote = b[o.quote];
    let mut pieces = Vec::new();
    let mut text: Vec<u8> = Vec::new();
    let mut k = o.quote + o.fence;
    let (mut inner, mut end) = (b.len(), b.len());
    while k < b.len() {
        let c = b[k];
        if c == quote && b[k..].iter().take(o.fence).filter(|c| **c == quote).count() == o.fence {
            if o.doubled && b.get(k + 1) == Some(&quote) {
                text.push(quote);
                k += 2;
                continue;
            }
            (inner, end) = (k, k + o.fence);
            break;
        }
        if c == b'\n' && !o.lines {
            (inner, end) = (k, k);
            break;
        }
        if c == b'\\' && !o.raw {
            match b.get(k + 1) {
                Some(b'n') => text.push(b'\n'),
                Some(b't') => text.push(b'\t'),
                Some(b'\n') | None => {}
                Some(other) => text.push(*other),
            }
            k += 2;
            continue;
        }
        let next = b.get(k + 1).copied().unwrap_or(0);
        let hole = match o.holes {
            Holes::Brace if (c == b'{' || c == b'}') && next == c => {
                text.push(c);
                k += 2;
                continue;
            }
            Holes::Brace if c == b'{' => Some(k + 1),
            Holes::Dollar | Holes::Bare if c == b'$' && next == b'{' => Some(k + 2),
            Holes::Bare if c == b'$' && (next.is_ascii_alphabetic() || next == b'_') => {
                let stop = b[k + 1..].iter().position(|c| !(c.is_ascii_alphanumeric() || *c == b'_'));
                let stop = stop.map_or(b.len(), |n| k + 1 + n);
                flush(&mut text, &mut pieces);
                pieces.push(Piece::Hole(String::from_utf8_lossy(&b[k + 1..stop]).into_owned()));
                k = stop;
                continue;
            }
            _ => None,
        };
        if let Some(from) = hole {
            let stop = hole_end(b, from, o.lines, 0);
            flush(&mut text, &mut pieces);
            pieces.push(Piece::Hole(named_hole(&String::from_utf8_lossy(&b[from..stop]))));
            // At the end of the line the literal is over, with or without its `}`.
            k = if b.get(stop) == Some(&b'}') { stop + 1 } else { stop };
            continue;
        }
        text.push(c);
        k += 1;
    }
    flush(&mut text, &mut pieces);
    if o.holes == Holes::Opaque {
        pieces = vec![Piece::Hole(String::new())];
    }
    (inner, end, pieces)
}

fn flush(text: &mut Vec<u8>, pieces: &mut Vec<Piece>) {
    if !text.is_empty() {
        pieces.push(Piece::Text(String::from_utf8_lossy(text).into_owned()));
        text.clear();
    }
}

/// What a hole holds, without how it is shown: `{amount:N2}`, `{name!r}`.
fn named_hole(hole: &str) -> String {
    let hole = hole.trim();
    let simple = hole.find([':', '!']).filter(|n| hole[..*n].chars().all(|c| is_word(c) || c == '.'));
    simple.map_or(hole, |n| &hole[..n]).to_owned()
}

/// The `}` of a hole, or where its line ends.
fn hole_end(b: &[u8], from: usize, lines: bool, nested: u8) -> usize {
    let (mut depth, mut k) = (0, from);
    while k < b.len() {
        match b[k] {
            b'\n' if !lines => return k,
            b'{' => depth += 1,
            b'}' if depth == 0 => return k,
            b'}' => depth -= 1,
            quote @ (b'"' | b'\'' | b'`') => {
                let mut q = k + 1;
                while q < b.len() && b[q] != quote && (b[q] != b'\n' || quote == b'`') {
                    if quote == b'`' && b[q..].starts_with(b"${") && nested < NESTED {
                        q = hole_end(b, q + 2, true, nested + 1);
                    } else if b[q] == b'\\' {
                        q += 1;
                    }
                    q += 1;
                }
                if q >= b.len() || b[q] == b'\n' {
                    return if lines { b.len() } else { q.min(b.len()) };
                }
                k = q;
            }
            _ => {}
        }
        k += 1;
    }
    b.len()
}
