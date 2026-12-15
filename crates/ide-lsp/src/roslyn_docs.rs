//! Roslyn's documentation Markdown as it was meant. Roslyn flattens an XML documentation comment
//! into tagged parts and prints those as Markdown, losing on the way what the parts were: a `cref`
//! or `paramref` comes as plain words, each part of a `<c>` in backticks of its own, a list as
//! lines starting with `•`, every example as `text`. What it does leave is a no-break space where
//! text meets one of those parts (spaces inside a text stay plain), which tells the references
//! from the prose around them. Hover, completion and signature help documentation pass through here.

use crate::types::Markup;

const NBSP: &str = "&nbsp;";

/// The headings Roslyn puts above the parts that follow the prose, alone on their line.
const SECTIONS: &[&str] = &["Returns:", "Value:", "Exceptions:", "Types:"];

/// `markdown` with references as code, whole code spans, real lists and C# examples.
pub(crate) fn clean(markdown: &str) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut lines = markdown.lines();
    let mut section = "";
    while let Some(line) = lines.next() {
        if let Some(language) = line.trim_start().strip_prefix("```") {
            let code = lines.by_ref().take_while(|l| !l.trim_start().starts_with("```")).collect::<Vec<_>>();
            fence(&mut out, language.trim(), &code);
            continue;
        }
        if line.trim().is_empty() {
            section = "";
            if out.last().is_some_and(|l| !l.is_empty()) {
                out.push(String::new());
            }
            continue;
        }
        if let Some(heading) = SECTIONS.iter().find(|s| line.trim() == **s) {
            section = heading;
            separate(&mut out);
            out.push(format!("**{heading}**  "));
            continue;
        }
        let indented = line.starts_with(NBSP);
        let text = line.trim_start_matches(NBSP);
        if !section.is_empty() && !indented {
            // Roslyn puts what it knows of the value (`'x' is not null here.`) right below.
            section = "";
            separate(&mut out);
        }
        out.push(match section {
            "Exceptions:" | "Types:" => format!("- {}", code_span(&plain(text.trim_end()))),
            _ => prose(text),
        });
    }
    while out.last().is_some_and(String::is_empty) {
        out.pop();
    }
    out.join("\n")
}

pub(crate) fn clean_markup(markup: &mut Option<Markup>) {
    if let Some(m) = markup.as_mut().filter(|m| m.kind == "markdown") {
        m.value = clean(&m.value);
    }
}

/// A blank line, so that what follows is a block of its own.
fn separate(out: &mut Vec<String>) {
    if out.last().is_some_and(|l| !l.is_empty()) {
        out.push(String::new());
    }
}

/// A code block without the comment's own indent. Roslyn calls every example `text`.
fn fence(out: &mut Vec<String>, language: &str, code: &[&str]) {
    let blank = |l: &&str| l.trim().is_empty();
    let start = code.iter().position(|l| !blank(l)).unwrap_or(code.len());
    let end = code.iter().rposition(|l| !blank(l)).map_or(start, |i| i + 1);
    let code = &code[start..end];
    let indent =
        code.iter().filter(|l| !blank(l)).map(|l| l.len() - l.trim_start_matches(' ').len()).min().unwrap_or(0);
    let language = match (language, code.first().map(|l| l.trim_start())) {
        ("text", Some(first)) if first.starts_with('<') => "xml",
        ("text", Some(first)) if first.strip_prefix(['{', '[']).is_some_and(|r| r.trim_start().starts_with('"')) => {
            "json"
        }
        ("text", _) => "csharp",
        (other, _) => other,
    };
    separate(out);
    out.push(format!("```{language}"));
    out.extend(code.iter().map(|l| l.get(indent..).unwrap_or("").trim_end().to_owned()));
    out.push("```".to_owned());
}

/// One line of prose, or a list item.
fn prose(line: &str) -> String {
    if let Some(item) = line.strip_prefix('•') {
        return format!("- {}", prose(item.trim_start_matches(NBSP)).trim_end());
    }
    let digits = line.len() - line.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    if digits > 0
        && let Some(item) = line[digits..].strip_prefix("\\.").and_then(|r| r.strip_prefix(NBSP))
    {
        return format!("{}. {}", &line[..digits], inline(item).trim_end());
    }
    // What a type parameter stands for here: `TKey is string`, which the card lists.
    if let Some((name, _)) = line.split_once("&nbsp;is&nbsp;")
        && name.starts_with('T')
        && name.chars().all(|c| c.is_alphanumeric() || c == '_')
    {
        return line.replace(NBSP, " ");
    }
    // A list's term and its description.
    inline(line).replacen("** –", "** – ", 1)
}

#[derive(Debug, Clone, PartialEq)]
enum Piece {
    /// Escaped Markdown.
    Text(String),
    Code(String),
    /// The no-break space between two pieces.
    Gap,
}

fn inline(line: &str) -> String {
    let mut pieces = merge_code(split(line));
    mark_references(&mut pieces);
    let mut out = String::new();
    for piece in &pieces {
        match piece {
            Piece::Text(t) => relax(&mut out, t),
            Piece::Code(c) => out.push_str(&code_span(c)),
            Piece::Gap => out.push(' '),
        }
    }
    out
}

/// Splits a line at its code spans and no-break spaces. A space inside a symbol's own brackets
/// (`Dictionary\<TKey,&nbsp;TValue\>`) stays in the symbol, as a plain U+00A0.
fn split(line: &str) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut text = String::new();
    let mut rest = line;
    let flush = |text: &mut String, out: &mut Vec<Piece>| {
        if !text.is_empty() {
            out.push(Piece::Text(std::mem::take(text)));
        }
    };
    while let Some(c) = rest.chars().next() {
        if c == '\\' {
            let len = 1 + rest[1..].chars().next().map_or(0, char::len_utf8);
            text.push_str(&rest[..len]);
            rest = &rest[len..];
        } else if let Some(after) = rest.strip_prefix(NBSP) {
            if in_symbol_brackets(&text) {
                text.push('\u{a0}');
            } else {
                flush(&mut text, &mut out);
                out.push(Piece::Gap);
            }
            rest = after;
        } else if c == '`' {
            let (code, after) = code_run(rest);
            if let Some(code) = code {
                flush(&mut text, &mut out);
                out.push(code);
            } else {
                text.push_str(&rest[..rest.len() - after.len()]);
            }
            rest = after;
        } else {
            text.push(c);
            rest = &rest[c.len_utf8()..];
        }
    }
    flush(&mut text, &mut out);
    out
}

/// Whether `text` ends inside brackets opened right after a name: `Dictionary\<TKey,`, `Map\(int,`.
fn in_symbol_brackets(text: &str) -> bool {
    let word = &text[text.rfind(' ').map_or(0, |i| i + 1)..];
    let mut depth = 0i32;
    let mut named = false;
    let mut chars = word.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            named = c.is_alphanumeric() || c == '_';
            continue;
        }
        match chars.next() {
            Some('<' | '(') if named || depth > 0 => depth += 1,
            Some('>' | ')') if depth > 0 => depth -= 1,
            _ => {}
        }
        named = false;
    }
    depth > 0
}

/// The code at the start of `s`, and what follows it. Roslyn puts each part of a `<c>` in its own
/// backticks, so `` `Page``<``T``>` `` is one `Page<T>`, not a span holding double backticks.
fn code_run(s: &str) -> (Option<Piece>, &str) {
    let ticks = s.len() - s.trim_start_matches('`').len();
    let fence = &s[..ticks];
    if ticks > 1 {
        // Code that has a backtick itself.
        return match s[ticks..].find(fence) {
            Some(end) => (Some(Piece::Code(s[ticks..ticks + end].trim().to_owned())), &s[2 * ticks + end..]),
            None => (None, &s[ticks..]),
        };
    }
    let mut code = String::new();
    let mut rest = &s[1..];
    loop {
        let Some(end) = rest.find('`') else { return (None, &s[1..]) };
        code.push_str(&rest[..end]);
        rest = &rest[end + 1..];
        match rest.strip_prefix('`') {
            Some(next) if next.contains('`') => {
                // Told apart from the next part below.
                code.push('\0');
                rest = next;
            }
            _ => return (Some(Piece::Code(code)), rest),
        }
    }
}

/// Joins the code spans that were one `<c>`: those beside a span of several parts, or a bare
/// bracket. Two spans of their own (`<c>a</c> <c>b</c>`) stay two.
fn merge_code(pieces: Vec<Piece>) -> Vec<Piece> {
    let partial = |c: &str| c.contains('\0') || !c.chars().any(char::is_alphanumeric);
    let mut out: Vec<Piece> = Vec::new();
    for piece in pieces {
        if let Piece::Code(next) = &piece
            && let [.., Piece::Code(code), Piece::Gap] = out.as_mut_slice()
            && (partial(code) || partial(next))
        {
            code.push(' ');
            code.push_str(next);
            out.pop();
            continue;
        }
        out.push(piece);
    }
    for piece in &mut out {
        if let Piece::Code(c) = piece {
            c.retain(|ch| ch != '\0');
        }
    }
    out
}

/// Turns the references among the text into code. Every gap has one on at least one side: a symbol
/// that fills the piece or ends at punctuation. Where both sides could be (`null&nbsp;or`), the
/// one that reads less like prose is.
fn mark_references(pieces: &mut Vec<Piece>) {
    let mut i = 0;
    while i < pieces.len() {
        if pieces[i] != Piece::Gap {
            i += 1;
            continue;
        }
        let before = i.checked_sub(1).and_then(|b| side(&pieces[b], ending_symbol));
        let after = pieces.get(i + 1).and_then(|p| side(p, leading_symbol));
        let (Some(before), Some(after)) = (before, after) else {
            i += 1;
            continue;
        };
        match (before, after) {
            (Side::Symbol(b), Side::Symbol(a)) if b.score > a.score => i += mark(pieces, i - 1, &b),
            (Side::Symbol(b), Side::Symbol(a)) if b.score == a.score && b.score == 0 => {}
            (Side::Prose | Side::Symbol(_), Side::Symbol(a)) => {
                mark(pieces, i + 1, &a);
            }
            (Side::Symbol(b), Side::Prose) => i += mark(pieces, i - 1, &b),
            _ => {}
        }
        i += 1;
    }
}

enum Side {
    /// Code, emphasis or a link already: what the gap is there for.
    Markup,
    Prose,
    Symbol(Symbol),
}

struct Symbol {
    from: usize,
    to: usize,
    score: u8,
}

fn side(piece: &Piece, symbol: fn(&str) -> Option<(usize, usize)>) -> Option<Side> {
    let text = match piece {
        Piece::Gap => return None,
        Piece::Code(_) => return Some(Side::Markup),
        Piece::Text(t) => t,
    };
    let Some((from, to)) = symbol(text) else {
        let marked = text.starts_with(['*', '_', '[']) || text.ends_with(['*', '_', ')']) && !text.ends_with("\\)");
        return Some(if marked { Side::Markup } else { Side::Prose });
    };
    let whole = from == 0 && to == text.len();
    Some(Side::Symbol(Symbol { from, to, score: score(&text[from..to], whole) }))
}

/// Puts `symbol` of the text at `at` in code of its own; returns how many pieces that added before
/// the next one.
fn mark(pieces: &mut Vec<Piece>, at: usize, symbol: &Symbol) -> usize {
    let Piece::Text(text) = &pieces[at] else { return 0 };
    let (head, tail) = (text[..symbol.from].to_owned(), text[symbol.to..].to_owned());
    let code = Piece::Code(plain(&text[symbol.from..symbol.to]));
    let parts: Vec<Piece> = [Piece::Text(head), code, Piece::Text(tail)]
        .into_iter()
        .filter(|p| !matches!(p, Piece::Text(t) if t.is_empty()))
        .collect();
    let added = parts.len() - 1;
    pieces.splice(at..=at, parts);
    added
}

/// Words that join references far more often than they are one.
const PROSE_WORDS: &[&str] = &[
    "a", "an", "and", "are", "as", "at", "be", "both", "but", "by", "default", "defaults", "either", "for", "from",
    "if", "in", "into", "is", "it", "like", "not", "of", "on", "or", "see", "than", "that", "the", "then", "to", "use",
    "using", "via", "was", "when", "with",
];

/// How much `symbol` (escaped) looks like one rather than like a word.
fn score(symbol: &str, whole: bool) -> u8 {
    if PROSE_WORDS.contains(&symbol.to_lowercase().as_str()) {
        return 0;
    }
    let keyword = matches!(symbol, "null" | "true" | "false" | "this" | "base" | "async" | "await");
    let shaped = symbol.contains('\\') || symbol.chars().skip(1).any(|c| c.is_uppercase() || c.is_ascii_digit());
    1 + u8::from(whole) + 2 * u8::from(keyword || shaped) + u8::from(symbol.starts_with(char::is_uppercase))
}

/// The symbol `text` starts with, when text follows it only after punctuation.
fn leading_symbol(text: &str) -> Option<(usize, usize)> {
    let end = symbol_end(text)?;
    let rest = &text[end..];
    let prose = rest.starts_with(|c: char| c == ' ' || c == '-' || c.is_alphanumeric());
    (!prose).then_some((0, end))
}

/// The symbol `text` ends with, when it is all of it or follows an opening bracket or quote.
fn ending_symbol(text: &str) -> Option<(usize, usize)> {
    let starts = ["\\(", "\\[", "\""].iter().filter_map(|open| text.rfind(open).map(|i| i + open.len()));
    std::iter::once(0).chain(starts).find(|&i| symbol_end(&text[i..]) == Some(text.len() - i)).map(|i| (i, text.len()))
}

/// The end of the symbol at the start of `s` (escaped): `Page\<T\>\.Data`, `Svc\.Map\(int, string\)`.
fn symbol_end(s: &str) -> Option<usize> {
    let is_name = |c: char| c.is_alphanumeric() || c == '_';
    if !s.starts_with(|c: char| c.is_alphabetic() || c == '_') && !s.starts_with("\\_") {
        return None;
    }
    let mut i = 0;
    loop {
        let rest = &s[i..];
        let name = rest.find(|c| !is_name(c)).unwrap_or(rest.len());
        i += name;
        let rest = &s[i..];
        let after = |open: &str| rest.strip_prefix(open).and_then(|r| r.chars().next());
        if after("\\_").is_some_and(is_name) || after("\\.").is_some_and(|c| c.is_alphabetic() || c == '_') {
            i += 2;
        } else if rest.starts_with("\\<") || rest.starts_with("\\(") {
            match bracket_end(rest) {
                Some(end) => i += end,
                None => return Some(i),
            }
        } else if rest.starts_with("\\[\\]") {
            i += 4;
        } else {
            return Some(i);
        }
    }
}

/// The end of the balanced brackets `s` starts with, when only types are inside.
fn bracket_end(s: &str) -> Option<usize> {
    let mut depth = 0;
    let mut chars = s.char_indices();
    while let Some((_, c)) = chars.next() {
        if c != '\\' {
            if !(c.is_alphanumeric() || matches!(c, '_' | ',' | '?' | '\u{a0}')) {
                return None;
            }
            continue;
        }
        match chars.next()? {
            (_, '<' | '(') => depth += 1,
            (i, '>' | ')') => {
                depth -= 1;
                if depth == 0 {
                    return Some(i + 1);
                }
            }
            (_, '.' | '_' | '[' | ']') => {}
            _ => return None,
        }
    }
    None
}

/// `text` without Markdown escapes and no-break spaces.
fn plain(text: &str) -> String {
    let text = text.replace(NBSP, " ").replace('\u{a0}', " ");
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => out.extend(chars.next()),
            _ => out.push(c),
        }
    }
    out
}

fn code_span(code: &str) -> String {
    if code.contains('`') { format!("`` {code} ``") } else { format!("`{code}`") }
}

/// Appends escaped `text` with the escapes Markdown doesn't need taken out, as `\(…\)` reads as
/// maths to some renderers, and those added that Roslyn leaves out (`$` and `~`).
fn relax(out: &mut String, text: &str) {
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match c {
            '\u{a0}' => out.push(' '),
            '$' | '~' => out.extend(['\\', c]),
            '\\' => match chars.next() {
                Some(p @ ('(' | ')' | '{' | '}' | '!')) => out.push(p),
                // `1.` and `-` at the start of a line make a list.
                Some(p @ ('.' | '-')) if !out.chars().all(|c| c.is_ascii_digit() || c == ' ') => out.push(p),
                Some(p) => out.extend(['\\', p]),
                None => out.push('\\'),
            },
            _ => out.push(c),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The inputs are what roslyn-language-server 5 answers for `///` comments.

    #[test]
    fn references_become_code() {
        for (from, to) in [
            ("\\(default&nbsp;id, oldest first\\) \\(see&nbsp;x\\)", "(default `id`, oldest first) (see `x`)"),
            (
                "Pass&nbsp;Page\\<T\\>\\.NextCursor&nbsp;back as&nbsp;Cursor&nbsp;for the next page\\.",
                "Pass `Page<T>.NextCursor` back as `Cursor` for the next page.",
            ),
            (
                "for descending \\(default&nbsp;OrganizationMemberViewModel\\.CreatedAt, oldest first\\)\\.",
                "for descending (default `OrganizationMemberViewModel.CreatedAt`, oldest first).",
            ),
            (
                "true&nbsp;if the&nbsp;Dictionary\\<TKey,&nbsp;TValue\\>&nbsp;contains an element; otherwise,&nbsp;false\\.",
                "`true` if the `Dictionary<TKey, TValue>` contains an element; otherwise, `false`.",
            ),
            (
                "Page\\<T\\>&nbsp;first\\.&nbsp;`a`&nbsp;`b`&nbsp;and&nbsp;true&nbsp;or&nbsp;false&nbsp;if \\(Page\\<T\\>&nbsp;or not\\)\\.",
                "`Page<T>` first. `a` `b` and `true` or `false` if (`Page<T>` or not).",
            ),
            (
                "as \\{&nbsp;Page\\<T\\>\\.Data,&nbsp;Page\\<T\\>\\.NextCursor&nbsp;\\}\\. Filter by&nbsp;Status:&nbsp;OrganizationUserStatus; leave it out for all of them\\.&nbsp;Sort&nbsp;is&nbsp;ViewModel\\.CreatedAt&nbsp;or&nbsp;ViewModel\\.LastName, with a leading '\\-' for descending\\.&nbsp;Limit&nbsp;is at least 1 \\(default&nbsp;Paging\\.DefaultLimit\\); more than&nbsp;Paging\\.MaxLimit&nbsp;is lowered\\. Another is a&nbsp;404, the same",
                "as { `Page<T>.Data`, `Page<T>.NextCursor` }. Filter by `Status`: `OrganizationUserStatus`; leave it out for all of them. `Sort` is `ViewModel.CreatedAt` or `ViewModel.LastName`, with a leading '-' for descending. `Limit` is at least 1 (default `Paging.DefaultLimit`); more than `Paging.MaxLimit` is lowered. Another is a 404, the same",
            ),
            ("An&nbsp;IEnumerable\\<out&nbsp;T\\>&nbsp;that contains", "An `IEnumerable<out T>` that contains"),
            (
                "Calls&nbsp;Outcome\\<T,&nbsp;TError\\>\\.Map\\(int,&nbsp;string\\)&nbsp;and&nbsp;mapping,&nbsp;x\\.",
                "Calls `Outcome<T, TError>.Map(int, string)` and `mapping`, `x`.",
            ),
            (
                "The integer nearest&nbsp;a\\. If the fractional component of&nbsp;a&nbsp;is halfway",
                "The integer nearest `a`. If the fractional component of `a` is halfway",
            ),
            (
                "The&nbsp;Page\\<T\\>&nbsp;\\(or&nbsp;null\\), see&nbsp;`a_b`\\.",
                "The `Page<T>` (or `null`), see `a_b`.",
            ),
        ] {
            assert_eq!(clean(from), to);
        }
    }

    #[test]
    fn prose_and_existing_markup_stay() {
        for (from, to) in [
            ("A second paragraph with&nbsp;**bold**,&nbsp;_italic_,&nbsp;and more", None),
            ("and&nbsp;[a link](https://example.com/x),&nbsp;[b](https://example.com/y)", None),
            ("a double\\-precision floating\\-point value", Some("a double-precision floating-point value")),
            (
                "Costs $5 \\[brackets\\] \\<tag\\> a\\*b \\_under\\_ ~x~",
                Some("Costs \\$5 \\[brackets\\] \\<tag\\> a\\*b \\_under\\_ \\~x\\~"),
            ),
            ("\\- not a list", Some("\\- not a list")),
            ("2024\\. A year", Some("2024\\. A year")),
        ] {
            assert_eq!(clean(from), to.map_or_else(|| from.replace(NBSP, " "), str::to_owned));
        }
    }

    #[test]
    fn code_split_into_its_parts_is_whole_again() {
        assert_eq!(
            clean("as&nbsp;`{`&nbsp;`Page``<``T``>``.``Data``,`&nbsp;`Page``<``T``>``.``NextCursor`&nbsp;`}`\\."),
            "as `{ Page<T>.Data, Page<T>.NextCursor }`."
        );
        assert_eq!(clean("code&nbsp;``x`y``&nbsp;here"), "code `` x`y `` here");
        assert_eq!(clean("an unclosed ` tick"), "an unclosed ` tick");
    }

    #[test]
    fn lists_sections_and_examples() {
        let from = "```csharp\nint Svc.Get<T>(int id)\n```\n  \nGets it\\.  \n  \n•&nbsp;First&nbsp;`one`  \n•&nbsp;**Term**&nbsp;–Described  \n  \n1\\.&nbsp;One  \n2\\.&nbsp;Two  \n  \nAn example:  \n  \n\n```text\n    var q = 1;\r\n        q++;\r\n    \n```  \n  \nReturns:  \n&nbsp;&nbsp;The&nbsp;id&nbsp;\\(or&nbsp;null\\)\\.  \n  \nExceptions:  \n&nbsp;&nbsp;IOException  \n&nbsp;&nbsp;Foo\\.BarException  \n'q' is not null here\\.  \n";
        assert_eq!(
            clean(from),
            "```csharp\nint Svc.Get<T>(int id)\n```\n\nGets it.  \n\n- First `one`\n- **Term** – Described\n\n1. One\n2. Two\n\nAn example:  \n\n```csharp\nvar q = 1;\n    q++;\n```\n\n**Returns:**  \nThe `id` (or `null`).  \n\n**Exceptions:**  \n- `IOException`\n- `Foo.BarException`\n\n'q' is not null here.  "
        );
        assert_eq!(clean("```text\n{ \"a\": 1 }\n```"), "```json\n{ \"a\": 1 }\n```");
        assert_eq!(
            clean("Types:  \n&nbsp;&nbsp;&nbsp;&nbsp;'a&nbsp;is&nbsp;new&nbsp;\\{&nbsp;int&nbsp;X&nbsp;\\}  "),
            "**Types:**  \n- `'a is new { int X }`"
        );
        assert_eq!(
            clean("T&nbsp;is&nbsp;int  \nTError&nbsp;is&nbsp;List\\<string\\>  "),
            "T is int  \nTError is List\\<string\\>  "
        );
    }
}
