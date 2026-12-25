//! What an expression in the code says: a text, or a text with holes that only the running program
//! fills. A name is followed to its one value; with two possible values, or none, it stays a hole.

use super::source::{Call, Found, Lang, Piece, Source, Span, last_word, plain};
use super::{OPEN, settings};
use std::cell::Cell;
use std::collections::HashMap;

/// Names that lead to names are followed this deep.
const DEEP: u8 = 6;
/// Steps for one expression: names that use each other twice would never end otherwise.
const STEPS: u32 = 400;

/// All sources of a repository, and the constants they share.
pub(super) struct Code {
    pub(super) sources: Vec<Source>,
    /// Name to file and the place in its list.
    constants: HashMap<String, Vec<(usize, usize)>>,
    /// The settings each source reads.
    pub(super) reads: Vec<Vec<settings::Read>>,
    left: Cell<u32>,
}

/// An address as far as the code tells it.
#[derive(Debug, Default, PartialEq)]
pub(super) struct Address {
    /// `/refunds/{id}`; parts that are put together are [`OPEN`]. `None`: nothing of it is known.
    pub(super) path: Option<String>,
    /// The host and the settings it comes from.
    pub(super) hints: Vec<String>,
}

impl Code {
    pub(super) fn new(sources: Vec<Source>) -> Self {
        let mut constants: HashMap<String, Vec<(usize, usize)>> = HashMap::new();
        for (file, source) in sources.iter().enumerate() {
            for (name, all) in &source.assigned {
                let lasting = all.iter().enumerate().filter(|(_, a)| a.constant);
                constants.entry(name.clone()).or_default().extend(lasting.map(|(n, _)| (file, n)));
            }
        }
        constants.retain(|_, places| !places.is_empty());
        let reads = sources.iter().map(settings::reads).collect();
        Self { sources, constants, reads, left: Cell::new(0) }
    }

    /// What the expression of a span is made of.
    pub(super) fn pieces(&self, file: usize, span: Span) -> Vec<Piece> {
        self.left.set(STEPS);
        joined(self.value(file, span, 0))
    }

    /// The text of a span when all of it is known.
    pub(super) fn text(&self, file: usize, span: Span) -> Option<String> {
        plain(&self.pieces(file, span))
    }

    /// The texts of a list (`["a", "b"]`, `{ "a", "b" }`, `arrayOf("a")`, `new[] { "a" }`) or of one value;
    /// `None` when one of them is not known.
    pub(super) fn texts(&self, file: usize, span: Span) -> Option<Vec<String>> {
        let source = &self.sources[file];
        let (from, to) = source.trim(span);
        let text = source.slice((from, to));
        let open = text.find(['[', '{', '(']).filter(|n| {
            let before = text[..*n].trim();
            before.is_empty() || matches!(before, "new" | "new[]" | "arrayOf" | "listOf" | "[]string" | "List.of")
        });
        // `new[] {`: the first bracket is empty.
        let open = open.map(|n| if text[n..].starts_with("[]") { text.find('{').unwrap_or(n) } else { n });
        match open {
            Some(n) if text.ends_with([']', '}', ')']) => {
                source.args(from + n, to - 1).into_iter().map(|item| self.text(file, item)).collect()
            }
            _ => Some(vec![self.text(file, span)?]),
        }
    }

    fn value(&self, file: usize, span: Span, deep: u8) -> Vec<Piece> {
        let source = &self.sources[file];
        let mut span = source.trim(span);
        let hole = |span: Span| vec![Piece::Hole(last_word(source.slice(span)).to_owned())];
        let Some(left) = self.left.get().checked_sub(1).filter(|_| deep <= DEEP) else { return hole(span) };
        self.left.set(left);
        // `url!`, `await x`, `(x)`.
        while let Some(rest) = source.slice(span).strip_prefix("await ").map(str::len) {
            span = source.trim((span.1 - rest, span.1));
        }
        if source.slice(span).ends_with('!') {
            span = source.trim((span.0, span.1 - 1));
        }
        if let Some(inner) = source.in_brackets(span) {
            return self.value(file, inner, deep + 1);
        }
        if let Some((key, fallback)) = settings::read_by(&self.reads[file], span) {
            let fallback = fallback.and_then(|f| plain(&self.value(file, f, deep + 1)));
            return vec![Piece::Setting(key, fallback)];
        }
        if let Some(literal) = source.literal_at(span.0).filter(|l| l.end == span.1) {
            let fill = |piece: &Piece| match piece {
                Piece::Hole(name) if is_name(name) => self.named(file, name, span.0, deep + 1),
                Piece::Hole(name) => vec![Piece::Hole(last_word(name).to_owned())],
                other => vec![other.clone()],
            };
            return literal.pieces.iter().flat_map(fill).collect();
        }
        for either in ["??", "||"] {
            let parts = source.split(span, either);
            if parts.len() == 2 {
                let mut first = self.value(file, parts[0], deep + 1);
                let second = plain(&self.value(file, parts[1], deep + 1));
                if let [Piece::Setting(_, fallback)] = first.as_mut_slice() {
                    *fallback = fallback.take().or(second);
                    return first;
                }
                // One value or the other: which, only the running program knows.
                return hole(span);
            }
        }
        // `"/refunds/%s" % id`.
        if source.lang == Lang::Python
            && let [text, given] = source.split(span, "%")[..]
            && let Some(text) = source.string(text)
        {
            let given = source.in_brackets(given).map_or_else(|| vec![given], |inner| source.split(inner, ","));
            let value = |span: Span| self.value(file, span, deep + 1);
            return filled(&text, &given, &value, Style::Percent).unwrap_or_else(|| hole(span));
        }
        let parts = source.split(span, "+");
        if parts.len() > 1 && parts.iter().all(|p| p.0 < p.1) {
            return parts.into_iter().flat_map(|p| self.value(file, p, deep + 1)).collect();
        }
        if source.slice(span).ends_with(')')
            && let Some(call) = source.call_closing(span.1 - 1)
        {
            return self.made(file, call, span, deep).unwrap_or_else(|| hole(span));
        }
        let name = source.slice(span);
        if is_name(name) { self.named(file, name, span.0, deep) } else { hole(span) }
    }

    /// What the calls give that only put a text together.
    fn made(&self, file: usize, call: &Call, span: Span, deep: u8) -> Option<Vec<Piece>> {
        let source = &self.sources[file];
        // The whole expression is this call: `x() ? a : b()` is not.
        let before = source.slice((span.0, source.start(call))).trim();
        let args = source.args_of(call);
        let first = *args.first()?;
        let value = |span: Span| self.value(file, span, deep + 1);
        let name = source.name(call);
        // `"…{}".format(id)`.
        if source.lang == Lang::Python && name == "format" && call.receiver.0 == call.receiver.1 {
            let literal = source.literal_at(span.0)?;
            return filled(&literal.text()?, &args, &value, Style::Braces);
        }
        if !matches!(before, "" | "new") {
            return None;
        }
        match (source.receiver(call), name) {
            // `new URL("/refunds", base)`.
            ("", "URL") if args.len() == 2 => {
                let mut out = value(args[1]);
                if let Some(Piece::Text(base)) = out.last_mut() {
                    base.truncate(base.trim_end_matches('/').len());
                }
                let path = value(first);
                let rooted = matches!(path.first(), Some(Piece::Text(t)) if t.starts_with('/'));
                if !rooted {
                    out.push(Piece::Text("/".into()));
                }
                out.extend(path);
                Some(out)
            }
            ("" | "url", "URL" | "Uri" | "URI" | "Parse" | "parse") | ("URI", "create") | ("Uri", "parse") => {
                Some(value(first))
            }
            ("fmt", "Sprintf") => filled(&source.string(first)?, &args[1..], &value, Style::Percent),
            ("String" | "string", "format" | "Format") => {
                let style = if name == "format" { Style::Percent } else { Style::Braces };
                filled(&source.string(first)?, &args[1..], &value, style)
            }
            (
                "" | "Uri" | "url" | "parse" | "URLEncoder",
                "encodeURIComponent" | "EscapeDataString" | "PathEscape" | "quote",
            ) => {
                // Kept in one part of the path, whatever it is.
                Some(vec![Piece::Hole(last_word(source.slice(first)).to_owned())])
            }
            ("", "nameof") => Some(vec![Piece::Text(last_word(source.slice(first)).to_owned())]),
            _ => None,
        }
    }

    /// The value of `NAME`, `this.name` or `Class.NAME` where it stands.
    fn named(&self, file: usize, written: &str, at: usize, deep: u8) -> Vec<Piece> {
        let source = &self.sources[file];
        let hole = || vec![Piece::Hole(last_word(written).to_owned())];
        if self.left.get() == 0 || deep > DEEP {
            return hole();
        }
        if let Some(key) = settings::environment(written) {
            return vec![Piece::Setting(key, None)];
        }
        let bare = written.strip_prefix("this.").or(written.strip_prefix("self.")).unwrap_or(written);
        let member = bare.len() != written.len();
        if let Some(key) = source.valued.get(bare) {
            return vec![Piece::Setting(key.clone(), None)];
        }
        if let Some((owner, name)) = bare.rsplit_once('.') {
            let owner = last_word(owner);
            return self
                .constant(name, |_, class| class == Some(owner))
                .map_or_else(hole, |(f, v)| self.value(f, v, deep + 1));
        }
        if !member && source.is_parameter(bare, at) {
            return hole();
        }
        match source.assigned_at(bare, at, member) {
            Found::One(value) => return self.value(file, value, deep + 1),
            Found::Unclear => return hole(),
            Found::Nothing => {}
        }
        let folder = |path: &str| path.rsplit_once('/').map_or(String::new(), |(f, _)| f.to_owned());
        let brought = match source.lang {
            Lang::Script | Lang::Python => source.imports(bare),
            Lang::Go | Lang::Kotlin => true,
            Lang::CSharp | Lang::Java => false,
        };
        let same = matches!(source.lang, Lang::Go | Lang::Kotlin);
        let fits = |f: usize, class: Option<&str>| {
            let other = &self.sources[f];
            class.is_none() && f != file && (!same || folder(&other.path) == folder(&source.path))
        };
        match self.constant(bare, fits).filter(|_| brought) {
            Some((f, value)) => self.value(f, value, deep + 1),
            None => hole(),
        }
    }

    /// The one constant of that name that fits.
    fn constant(&self, name: &str, fits: impl Fn(usize, Option<&str>) -> bool) -> Option<(usize, Span)> {
        let all = self.constants.get(name)?;
        let mut found = all.iter().filter_map(|(file, n)| {
            let assigned = self.sources[*file].assigned.get(name)?.get(*n)?;
            fits(*file, assigned.class.as_deref()).then_some((*file, assigned.value))
        });
        let one = found.next()?;
        found.next().is_none().then_some(one)
    }
}

enum Style {
    /// `{}`, `{0}`, `{name}`.
    Braces,
    /// `%s`, `%d`.
    Percent,
}

fn filled(text: &str, args: &[Span], value: &dyn Fn(Span) -> Vec<Piece>, style: Style) -> Option<Vec<Piece>> {
    let (mut out, mut rest, mut n) = (Vec::new(), text, 0);
    let open = match style {
        Style::Braces => '{',
        Style::Percent => '%',
    };
    while let Some(at) = rest.find(open) {
        out.push(Piece::Text(rest[..at].to_owned()));
        let hole = &rest[at + 1..];
        let (index, after) = match style {
            Style::Braces => {
                let end = hole.find('}')?;
                (hole[..end].split(':').next()?.parse().unwrap_or(n), &hole[end + 1..])
            }
            Style::Percent if hole.starts_with('%') => {
                out.push(Piece::Text("%".into()));
                rest = &hole[1..];
                continue;
            }
            Style::Percent => {
                let end = hole.find(|c: char| c.is_ascii_alphabetic())?;
                (n, &hole[end + 1..])
            }
        };
        out.extend(args.get(index).map_or_else(|| vec![Piece::Hole(String::new())], |a| value(*a)));
        n += 1;
        rest = after;
    }
    out.push(Piece::Text(rest.to_owned()));
    Some(out)
}

fn joined(pieces: Vec<Piece>) -> Vec<Piece> {
    let mut out: Vec<Piece> = Vec::new();
    for piece in pieces {
        match (out.last_mut(), piece) {
            (Some(Piece::Text(known)), Piece::Text(more)) => known.push_str(&more),
            (_, Piece::Text(text)) if text.is_empty() => {}
            (_, piece) => out.push(piece),
        }
    }
    out
}

pub(super) fn is_name(text: &str) -> bool {
    !text.is_empty()
        && !text.starts_with(|c: char| c.is_ascii_digit() || c == '.')
        && !text.ends_with('.')
        && text.chars().all(|c| super::source::is_word(c) || c == '.')
}

/// Whether a hole at the beginning of an address is the address of the service by its name.
fn is_base(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    ["url", "uri", "base", "host", "address", "endpoint", "origin", "server", "root", "prefix"]
        .iter()
        .any(|w| name.ends_with(w))
}

/// Reads an address out of what the code puts together. `rooted`: the client adds the base itself, so
/// `refunds/1` is a path as well.
pub(super) fn address(pieces: &[Piece], rooted: bool) -> Address {
    let mut out = Address::default();
    let mut hint = |text: &str| {
        let text = text.trim();
        if !text.is_empty() && !out.hints.iter().any(|h| h == text) {
            out.hints.push(text.to_owned());
        }
    };
    // Holes become one character each, so that the parts of the path can be told apart.
    const HOLE: char = '\u{1}';
    let mut holes: Vec<&Piece> = Vec::new();
    let mut text = String::new();
    for piece in pieces {
        match piece {
            Piece::Text(t) => text.extend(t.chars().filter(|c| *c != HOLE)),
            Piece::Hole(_) | Piece::Setting(..) => {
                holes.push(piece);
                text.push(HOLE);
            }
        }
    }
    let mut used = 0;
    let mut rest = text.as_str();
    let mut known_base = rooted;
    if let Some((scheme, after)) = rest.split_once("://").filter(|(s, _)| s.chars().all(|c| c.is_ascii_alphabetic())) {
        if !matches!(scheme, "http" | "https" | "lb") {
            return out;
        }
        let end = after.find(['/', '?', '#']).unwrap_or(after.len());
        let host = &after[..end];
        used = host.matches(HOLE).count();
        for hole in &holes[..used] {
            if let Piece::Setting(name, _) = hole {
                hint(name);
            }
        }
        if used == 0
            && let Some(host) = host_of(host)
        {
            hint(&host);
        }
        rest = &after[end..];
        known_base = true;
        if used > 0 && rest.is_empty() {
            // `https://payments.example.org${path}`: a whole host, and all behind it is open.
            let start = host.split(HOLE).next().unwrap_or("");
            if start.contains('.') && !start.ends_with('.') {
                out.hints.extend(host_of(start));
                out.path = Some(format!("/{OPEN}"));
            }
            return out;
        }
    } else if let Some(after) = rest.strip_prefix(HOLE) {
        let whole = after.is_empty() || after.starts_with(['/', '?', '#']);
        match holes[0] {
            Piece::Setting(name, fallback) => {
                hint(name);
                if let Some(host) = fallback.as_deref().and_then(host_in) {
                    hint(&host);
                }
                (used, rest, known_base) = (1, after, true);
            }
            Piece::Hole(name) if after.starts_with('/') || is_base(name) => {
                (used, rest, known_base) = (1, after, true);
            }
            _ if whole => return out,
            _ => {}
        }
        if rest.is_empty() {
            // Only the base is known, not what is asked there.
            return out;
        }
    }
    if rest.is_empty() {
        out.path = known_base.then(|| "/".to_owned());
        return out;
    }
    if !rest.starts_with('/') && !known_base {
        return out;
    }
    let path = rest.split(['?', '#']).next().unwrap_or("");
    let mut parts: Vec<String> = Vec::new();
    for part in path.split('/').filter(|p| !p.is_empty()) {
        let mine = part.matches(HOLE).count();
        let named = holes.get(used).copied();
        used += mine;
        parts.push(match (mine, named) {
            (0, _) => parameter(part),
            // The first word says what is asked: without it the rest says nothing.
            (1, Some(Piece::Hole(name))) if part.chars().eq([HOLE]) && !parts.is_empty() => {
                format!("{{{}}}", if name.is_empty() { "value" } else { name })
            }
            _ => part.split(HOLE).collect::<Vec<_>>().join(OPEN),
        });
    }
    out.path = Some(format!("/{}", parts.join("/")));
    out
}

/// One part of a route as all of them are written: `:id`, `<int:id>`, `{id:int}`, `{id?}` are `{id}`.
pub(super) fn parameter(part: &str) -> String {
    let inner = if let Some(name) = part.strip_prefix(':') {
        name
    } else if let Some(name) = part.strip_prefix('<').and_then(|p| p.strip_suffix('>')) {
        name.rsplit(':').next().unwrap_or(name)
    } else if let Some(name) = part.strip_prefix('{').and_then(|p| p.strip_suffix('}')) {
        if name.contains('{') {
            return part.to_owned();
        }
        name.split([':', '=']).next().unwrap_or(name)
    } else {
        return part.to_owned();
    };
    let rest =
        inner.starts_with('*') || inner.ends_with("...") || part.ends_with(":path}") || part.starts_with("<path:");
    let name: String = inner.chars().take_while(|c| *c != '(').filter(|c| super::source::is_word(*c)).collect();
    if rest { format!("{{*{name}}}") } else { format!("{{{name}}}") }
}

/// A route as it is given in the code, in one way of writing.
pub(super) fn route(path: &str) -> String {
    let parts: Vec<String> = path.split('/').filter(|p| !p.is_empty()).map(parameter).collect();
    format!("/{}", parts.join("/"))
}

/// The host of a whole address, when it is another machine than this one.
pub(super) fn host_in(address: &str) -> Option<String> {
    let (scheme, rest) = address.trim().split_once("://")?;
    (!scheme.is_empty() && scheme.chars().all(|c| c.is_ascii_alphanumeric() || c == '+'))
        .then(|| host_of(rest.split(['/', '?', '#', ',']).next().unwrap_or(rest)))
        .flatten()
}

fn host_of(place: &str) -> Option<String> {
    // A login in front of it is nobody's business.
    let host = place.rsplit('@').next().unwrap_or(place);
    let host = host.split(':').next().unwrap_or(host).to_ascii_lowercase();
    let plain = host.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_'));
    let number = host.chars().all(|c| c.is_ascii_digit() || c == '.');
    let here = matches!(host.as_str(), "localhost" | "host.docker.internal") || host.ends_with(".localhost");
    (plain && !number && !here && !host.is_empty()).then_some(host)
}
