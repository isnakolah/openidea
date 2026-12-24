//! Jira wiki markup ↔ Markdown, for the parts both can say: headings, bullet and numbered
//! lists (nested and mixed), bold, italic, strike-through, `{{code}}`, links, code and
//! `{noformat}` blocks, tables, line breaks, quotes and rules. What Markdown can't hold (panels,
//! info boxes, colours, images, user mentions…) is converted to the nearest Markdown and named in
//! `lossy`, so a caller can warn before sending converted text back to Jira.

use crate::model::JiraConversion;
use std::collections::BTreeSet;

/// Jira wiki markup as Markdown.
pub fn wiki_to_markdown(wiki: &str) -> JiraConversion {
    let mut lossy = BTreeSet::new();
    let text = wiki_blocks(&normalize(wiki), &mut lossy);
    JiraConversion { text, lossy: lossy.into_iter().collect() }
}

/// Markdown as Jira wiki markup.
pub fn markdown_to_wiki(markdown: &str) -> JiraConversion {
    let mut lossy = BTreeSet::new();
    let text = md_blocks(&normalize(markdown), &mut lossy);
    JiraConversion { text, lossy: lossy.into_iter().collect() }
}

fn normalize(s: &str) -> String {
    s.replace("\r\n", "\n").replace('\r', "\n")
}

type Lossy = BTreeSet<String>;

fn flag(lossy: &mut Lossy, what: &str) {
    lossy.insert(what.to_owned());
}

// ---------------------------------------------------------------------------------------------
// Wiki → Markdown: blocks

/// `{name}` or `{name:params}` at the start of `line`: the params and what follows the tag.
fn macro_open<'a>(line: &'a str, name: &str) -> Option<(&'a str, &'a str)> {
    let rest = line.strip_prefix('{')?.strip_prefix(name)?;
    if let Some(after) = rest.strip_prefix('}') {
        return Some(("", after));
    }
    let rest = rest.strip_prefix(':')?;
    let end = rest.find('}')?;
    Some((&rest[..end], &rest[end + 1..]))
}

/// The lines of a `{name}` block opened on `lines[start]` (after the tag), up to its closing
/// `{name}`; returns them and the index of the line after the block.
fn macro_body(lines: &[&str], start: usize, after_open: &str, name: &str) -> (Vec<String>, usize) {
    let close = format!("{{{name}}}");
    let mut body = Vec::new();
    if let Some(at) = after_open.find(&close) {
        body.push(after_open[..at].to_owned());
        return (body, start + 1);
    }
    if !after_open.trim().is_empty() {
        body.push(after_open.to_owned());
    }
    let mut i = start + 1;
    while i < lines.len() {
        if let Some(at) = lines[i].find(&close) {
            let before = &lines[i][..at];
            if !before.trim().is_empty() {
                body.push(before.to_owned());
            }
            return (body, i + 1);
        }
        body.push(lines[i].to_owned());
        i += 1;
    }
    (body, i)
}

/// A `key=value|key=value` macro parameter.
fn param<'a>(params: &'a str, key: &str) -> Option<&'a str> {
    params.split('|').find_map(|p| p.split_once('=').filter(|(k, _)| k.trim() == key).map(|(_, v)| v.trim()))
}

const BOXES: [(&str, &str); 4] = [("info", "Info"), ("note", "Note"), ("warning", "Warning"), ("tip", "Tip")];

fn quote_lines(md: &str) -> Vec<String> {
    md.lines().map(|l| if l.is_empty() { ">".to_owned() } else { format!("> {l}") }).collect()
}

/// A wiki list line: its markers (`*`, `#`, `-`) and its text.
fn wiki_list_item(line: &str) -> Option<(&str, &str)> {
    let t = line.trim_start();
    let markers_len = t.chars().take_while(|c| matches!(c, '*' | '#' | '-')).count();
    if markers_len == 0 {
        return None;
    }
    let (markers, rest) = t.split_at(markers_len);
    if markers.contains('-') && markers.len() > 1 {
        return None;
    }
    let text = rest.strip_prefix(' ')?;
    if text.trim().is_empty() {
        return None;
    }
    Some((markers, text.trim_start()))
}

fn wiki_heading(line: &str) -> Option<(usize, &str)> {
    let t = line.trim_start();
    let rest = t.strip_prefix('h')?;
    let level = rest.chars().next()?.to_digit(10)? as usize;
    let text = rest[1..].strip_prefix(". ").or_else(|| rest[1..].strip_prefix('.').filter(|r| r.is_empty()))?;
    (1..=6).contains(&level).then_some((level, text.trim()))
}

/// Splits a wiki table row into cells; `|` inside `[…]` and `{{…}}`, and `\|`, belongs to the cell.
fn wiki_row(line: &str) -> (bool, Vec<String>) {
    let t = line.trim();
    let header = t.starts_with("||");
    let chars: Vec<char> = t.chars().collect();
    let mut cells = Vec::new();
    let mut cur = String::new();
    let (mut bracket, mut code) = (0i32, false);
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if !code && c == '{' && chars.get(i + 1) == Some(&'{') {
            code = true;
            cur.push_str("{{");
            i += 2;
            continue;
        }
        if code && c == '}' && chars.get(i + 1) == Some(&'}') {
            code = false;
            cur.push_str("}}");
            i += 2;
            continue;
        }
        // `\|` is a bar in the text. In `\\|` the bar ends the cell, after a line break.
        if !code && c == '\\' && matches!(chars.get(i + 1), Some('|' | '\\')) {
            if chars[i + 1] == '\\' {
                cur.push(c);
            }
            cur.push(chars[i + 1]);
            i += 2;
            continue;
        }
        if !code && c == '[' {
            bracket += 1;
        } else if !code && c == ']' {
            bracket = (bracket - 1).max(0);
        }
        if c == '|' && bracket == 0 && !code {
            cells.push(std::mem::take(&mut cur));
            while chars.get(i + 1) == Some(&'|') {
                i += 1;
            }
        } else {
            cur.push(c);
        }
        i += 1;
    }
    cells.push(cur);
    // The empty pieces before the first and after the last bar.
    if cells.first().is_some_and(|c| c.trim().is_empty()) {
        cells.remove(0);
    }
    if cells.last().is_some_and(|c| c.trim().is_empty()) {
        cells.pop();
    }
    (header, cells.into_iter().map(|c| c.trim().to_owned()).collect())
}

/// A Markdown table row. A bar ends a cell there even inside code, unless it is escaped.
fn md_row(cells: &[String]) -> String {
    let cells: Vec<String> = cells.iter().map(|c| c.replace('|', "\\|")).collect();
    format!("| {} |", cells.join(" | "))
}

/// Text from [`wiki_inline`] with its line breaks written as `with`.
fn broken(text: &str, with: &str) -> String {
    text.trim_matches(BREAK).replace(BREAK, with)
}

fn wiki_blocks(wiki: &str, lossy: &mut Lossy) -> String {
    let lines: Vec<&str> = wiki.split('\n').collect();
    let mut out: Vec<String> = Vec::new();
    // Numbering and marker widths of the open list, by depth.
    let mut numbers: Vec<u32> = Vec::new();
    let mut widths: Vec<usize> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        let t = line.trim();
        let in_list = wiki_list_item(line).is_some() && !t.starts_with("----");
        if !in_list {
            numbers.clear();
            widths.clear();
        }
        if let Some((params, after)) = macro_open(t, "code") {
            let (body, next) = macro_body(&lines, i, after, "code");
            let first = params.split('|').next().unwrap_or("").trim();
            let lang = param(params, "language").or_else(|| (!first.contains('=')).then_some(first)).unwrap_or("");
            if params.split('|').any(|p| p.contains('=') && !p.trim().starts_with("language=")) {
                flag(lossy, "code block options");
            }
            out.push(format!("```{lang}"));
            out.extend(body);
            out.push("```".into());
            i = next;
            continue;
        }
        if let Some((_, after)) = macro_open(t, "noformat") {
            let (body, next) = macro_body(&lines, i, after, "noformat");
            out.push("```noformat".into());
            out.extend(body);
            out.push("```".into());
            i = next;
            continue;
        }
        if let Some((params, after)) = macro_open(t, "quote") {
            let (body, next) = macro_body(&lines, i, after, "quote");
            if !params.is_empty() {
                flag(lossy, "quote options");
            }
            out.extend(quote_lines(&wiki_blocks(&body.join("\n"), lossy)));
            i = next;
            continue;
        }
        if let Some((params, after)) = macro_open(t, "panel") {
            let (body, next) = macro_body(&lines, i, after, "panel");
            flag(lossy, "panel");
            let mut md = String::new();
            if let Some(title) = param(params, "title").filter(|t| !t.is_empty()) {
                md.push_str(&format!("**{title}**\n\n"));
            }
            md.push_str(&wiki_blocks(&body.join("\n"), lossy));
            out.extend(quote_lines(&md));
            i = next;
            continue;
        }
        if let Some((name, label, params, after)) =
            BOXES.iter().find_map(|(n, l)| macro_open(t, n).map(|(p, a)| (*n, *l, p, a)))
        {
            let (body, next) = macro_body(&lines, i, after, name);
            flag(lossy, &format!("{name} box"));
            let title = param(params, "title").filter(|t| !t.is_empty()).unwrap_or(label);
            let md = format!("**{title}**\n\n{}", wiki_blocks(&body.join("\n"), lossy));
            out.extend(quote_lines(&md));
            i = next;
            continue;
        }
        if let Some((params, after)) = macro_open(t, "expand") {
            let (body, next) = macro_body(&lines, i, after, "expand");
            flag(lossy, "expand");
            let title = param(params, "title").unwrap_or(if params.contains('=') { "" } else { params.trim() });
            if !title.is_empty() {
                out.push(format!("#### {}\n", broken(&wiki_inline(title, lossy), " ")));
            }
            out.push(wiki_blocks(&body.join("\n"), lossy));
            i = next;
            continue;
        }
        if let Some((level, text)) = wiki_heading(line) {
            out.push(format!("{} {}", "#".repeat(level), broken(&wiki_inline(text, lossy), " ")));
            i += 1;
            continue;
        }
        if let Some(text) = t.strip_prefix("bq. ") {
            out.push(format!("> {}", broken(&wiki_inline(text, lossy), "  \n> ")));
            i += 1;
            continue;
        }
        if t.len() >= 4 && t.chars().all(|c| c == '-') {
            out.push("***".into());
            i += 1;
            continue;
        }
        if t.starts_with('|') {
            let mut rows = Vec::new();
            while i < lines.len() && lines[i].trim().starts_with('|') {
                rows.push(wiki_row(lines[i]));
                i += 1;
            }
            let columns = rows.iter().map(|(_, c)| c.len()).max().unwrap_or(0);
            let pad = |mut cells: Vec<String>, lossy: &mut Lossy| {
                cells = cells.iter().map(|c| broken(&wiki_inline(c, lossy), "<br>")).collect();
                cells.resize(columns, String::new());
                cells
            };
            let separator = md_row(&vec!["---".to_owned(); columns]);
            let mut rows = rows.into_iter();
            match rows.next() {
                Some((true, cells)) => {
                    out.push(md_row(&pad(cells, lossy)));
                    out.push(separator);
                }
                Some((false, cells)) => {
                    flag(lossy, "table without a header row");
                    out.push(md_row(&vec![String::new(); columns]));
                    out.push(separator);
                    out.push(md_row(&pad(cells, lossy)));
                }
                None => {}
            }
            for (header, cells) in rows {
                if header {
                    flag(lossy, "header cells inside a table");
                }
                out.push(md_row(&pad(cells, lossy)));
            }
            continue;
        }
        if in_list && let Some((markers, text)) = wiki_list_item(line) {
            let depth = markers.chars().count();
            let kind = markers.chars().last().unwrap_or('*');
            numbers.resize(depth, 0);
            widths.resize(depth, 2);
            let marker = if kind == '#' {
                numbers[depth - 1] += 1;
                format!("{}. ", numbers[depth - 1])
            } else {
                numbers[depth - 1] = 0;
                "- ".to_owned()
            };
            let indent: usize = widths[..depth - 1].iter().sum();
            widths[depth - 1] = marker.len();
            let next_line = format!("  \n{}", " ".repeat(indent + marker.len()));
            let text = broken(&wiki_inline(text, lossy), &next_line);
            out.push(format!("{}{marker}{text}", " ".repeat(indent)));
            i += 1;
            continue;
        }
        out.push(broken(&wiki_inline(line.trim_end(), lossy), "  \n"));
        i += 1;
    }
    out.join("\n")
}

// ---------------------------------------------------------------------------------------------
// Markdown → Wiki: blocks

/// A Markdown list line: its indent, marker width, kind (`*` or `#`) and text.
fn md_list_item(line: &str) -> Option<(usize, usize, char, &str)> {
    let indent = line.len() - line.trim_start_matches(' ').len();
    let t = &line[indent..];
    let (marker_len, kind) = if t.starts_with("- ") || t.starts_with("* ") || t.starts_with("+ ") {
        (2, '*')
    } else {
        let digits = t.chars().take_while(char::is_ascii_digit).count();
        if digits == 0 || digits > 9 {
            return None;
        }
        let rest = &t[digits..];
        if !(rest.starts_with(". ") || rest.starts_with(") ")) {
            return None;
        }
        (digits + 2, '#')
    };
    let text = t[marker_len..].trim_start();
    (!text.is_empty()).then_some((indent, indent + marker_len, kind, text))
}

fn md_heading(line: &str) -> Option<(usize, &str)> {
    let level = line.chars().take_while(|c| *c == '#').count();
    if !(1..=6).contains(&level) {
        return None;
    }
    let rest = &line[level..];
    if rest.is_empty() {
        return Some((level, ""));
    }
    rest.strip_prefix(' ').map(|t| (level, t.trim().trim_end_matches('#').trim_end()))
}

fn is_rule(t: &str) -> bool {
    let t: String = t.chars().filter(|c| !c.is_whitespace()).collect();
    t.len() >= 3 && (t.chars().all(|c| c == '-') || t.chars().all(|c| c == '*') || t.chars().all(|c| c == '_'))
}

/// Splits a Markdown table row into cells; `|` inside backticks belongs to the cell.
fn md_cells(line: &str) -> Vec<String> {
    let t = line.trim();
    let t = t.strip_prefix('|').unwrap_or(t);
    let t = t.strip_suffix('|').unwrap_or(t);
    let mut cells = Vec::new();
    let mut cur = String::new();
    let mut code = false;
    let mut chars = t.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\\' if chars.peek() == Some(&'|') => {
                cur.push('|');
                chars.next();
            }
            '`' => {
                code = !code;
                cur.push(c);
            }
            '|' if !code => cells.push(std::mem::take(&mut cur)),
            _ => cur.push(c),
        }
    }
    cells.push(cur);
    cells.into_iter().map(|c| c.trim().to_owned()).collect()
}

/// A table cell in wiki markup: `<br>` is a line break, and a bar outside code and links is escaped.
fn md_cell(cell: &str, lossy: &mut Lossy) -> String {
    let mut text = String::with_capacity(cell.len());
    let mut code = false;
    let mut rest = cell;
    while let Some(c) = rest.chars().next() {
        let tag = ["<br>", "<br/>", "<br />"].into_iter().find(|tag| !code && rest.starts_with(tag));
        code ^= c == '`';
        text.push(if tag.is_some() { BREAK } else { c });
        rest = &rest[tag.map_or(c.len_utf8(), str::len)..];
    }
    let wiki = md_inline(&text, lossy);
    let mut out = String::with_capacity(wiki.len());
    let (mut bracket, mut code) = (0i32, false);
    let mut chars = wiki.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '{' if chars.peek() == Some(&'{') => code = true,
            '}' if chars.peek() == Some(&'}') => code = false,
            '[' if !code => bracket += 1,
            ']' if !code => bracket = (bracket - 1).max(0),
            '|' if !code && bracket == 0 => out.push('\\'),
            BREAK => {
                out.push_str("\\\\ ");
                continue;
            }
            _ => {}
        }
        out.push(c);
    }
    out
}

fn is_separator_row(line: &str) -> bool {
    let cells = md_cells(line);
    !cells.is_empty()
        && cells.iter().all(|c| {
            let c = c.trim_matches(':');
            !c.is_empty() && c.chars().all(|ch| ch == '-')
        })
}

fn md_blocks(md: &str, lossy: &mut Lossy) -> String {
    let lines: Vec<&str> = md.split('\n').collect();
    let mut out: Vec<String> = Vec::new();
    // The open list: (indent, content column, kind) by depth.
    let mut stack: Vec<(usize, usize, char)> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        let t = line.trim();
        if let Some(fence) = t.strip_prefix("```") {
            let lang = fence.trim();
            out.push(match lang {
                "" => "{code}".to_owned(),
                "noformat" => "{noformat}".to_owned(),
                l => format!("{{code:{l}}}"),
            });
            let close = if lang == "noformat" { "{noformat}" } else { "{code}" };
            i += 1;
            while i < lines.len() && !lines[i].trim().starts_with("```") {
                out.push(lines[i].to_owned());
                i += 1;
            }
            out.push(close.to_owned());
            i += 1;
            stack.clear();
            continue;
        }
        if let Some((indent, content, kind, text)) = md_list_item(line) {
            loop {
                match stack.last() {
                    Some(&(_, col, _)) if indent >= col => break,
                    Some(&(ind, _, _)) if indent >= ind => {
                        stack.pop();
                        break;
                    }
                    Some(_) => {
                        stack.pop();
                    }
                    None => break,
                }
            }
            stack.push((indent, content, kind));
            let markers: String = stack.iter().map(|(_, _, k)| *k).collect();
            out.push(format!("{markers} {}", md_inline(text, lossy)));
            i += 1;
            continue;
        }
        if !stack.is_empty() && !t.is_empty() && line.starts_with(' ') {
            // A list item's continuation: Jira's items are one line.
            if let Some(last) = out.last_mut() {
                last.truncate(last.trim_end().len());
                last.push_str(if lines[i - 1].ends_with("  ") { "\\\\ " } else { " " });
                last.push_str(&md_inline(t, lossy));
            }
            i += 1;
            continue;
        }
        stack.clear();
        if let Some((level, text)) = md_heading(t) {
            out.push(format!("h{level}. {}", md_inline(text, lossy)));
            i += 1;
            continue;
        }
        if is_rule(t) {
            out.push("----".into());
            i += 1;
            continue;
        }
        if t.starts_with('>') {
            let mut body = Vec::new();
            while i < lines.len() && lines[i].trim().starts_with('>') {
                let q = lines[i].trim().trim_start_matches('>');
                body.push(q.strip_prefix(' ').unwrap_or(q).to_owned());
                i += 1;
            }
            if body.len() == 1 {
                out.push(format!("bq. {}", md_inline(&body[0], lossy)));
            } else {
                out.push("{quote}".into());
                out.push(md_blocks(&body.join("\n"), lossy));
                out.push("{quote}".into());
            }
            continue;
        }
        if t.starts_with('|') {
            let mut rows = Vec::new();
            while i < lines.len() && lines[i].trim().starts_with('|') {
                rows.push(lines[i]);
                i += 1;
            }
            let header = rows.len() >= 2 && is_separator_row(rows[1]);
            for (n, row) in rows.iter().enumerate() {
                if header && n == 1 {
                    continue;
                }
                let cells: Vec<String> = md_cells(row).iter().map(|c| md_cell(c, lossy)).collect();
                if header && n == 0 {
                    // A header row with nothing in it stands for a wiki table without one.
                    if cells.iter().all(String::is_empty) {
                        continue;
                    }
                    out.push(format!("||{}||", cells.join("||")));
                } else {
                    out.push(format!("|{}|", cells.join("|")));
                }
            }
            continue;
        }
        out.push(if t.is_empty() { String::new() } else { md_inline(line.trim_end(), lossy) });
        i += 1;
    }
    out.join("\n")
}

// ---------------------------------------------------------------------------------------------
// Inline text

const OPEN: char = '\u{E000}';
const CLOSE: char = '\u{E001}';
const BOLD_OPEN: char = '\u{E002}';
const BOLD_CLOSE: char = '\u{E003}';
/// A line break inside a line: `\\` in wiki markup.
const BREAK: char = '\u{E004}';

/// Text with pieces set aside (code, links) so formatting is not looked for inside them.
struct Stash(Vec<String>);

impl Stash {
    fn put(&mut self, s: String) -> String {
        self.0.push(s);
        format!("{OPEN}{}{CLOSE}", self.0.len() - 1)
    }

    fn restore(&self, s: &str) -> String {
        let mut out = String::with_capacity(s.len());
        let mut rest = s;
        while let Some(at) = rest.find(OPEN) {
            out.push_str(&rest[..at]);
            let after = &rest[at + OPEN.len_utf8()..];
            match after.find(CLOSE) {
                Some(end) => {
                    let idx: usize = after[..end].parse().unwrap_or(usize::MAX);
                    out.push_str(self.0.get(idx).map_or("", String::as_str));
                    rest = &after[end + CLOSE.len_utf8()..];
                }
                None => {
                    rest = after;
                }
            }
        }
        out.push_str(rest);
        out
    }
}

fn is_word(c: char) -> bool {
    c.is_alphanumeric()
}

/// Replaces `delim`text`delim` with `open`text`close` where the delimiters stand at word edges
/// and hug the text (no space inside them).
fn pairs(s: &str, delim: &str, open: &str, close: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let d: Vec<char> = delim.chars().collect();
    let n = d.len();
    let at = |i: usize| i + n <= chars.len() && chars[i..i + n] == d[..];
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        let opens = at(i)
            && (i == 0 || !is_word(chars[i - 1]))
            && chars.get(i + n).is_some_and(|c| !c.is_whitespace() && *c != d[0]);
        if opens {
            let start = i + n;
            let mut k = start + 1;
            let mut found = None;
            while k + n <= chars.len() {
                if at(k) && !chars[k - 1].is_whitespace() && chars.get(k + n).is_none_or(|c| !is_word(*c) && *c != d[0])
                {
                    found = Some(k);
                    break;
                }
                k += 1;
            }
            if let Some(k) = found {
                out.push_str(open);
                out.extend(&chars[start..k]);
                out.push_str(close);
                i = k + n;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// `<tag`, `</tag` or `<br/>` outside an autolink.
fn has_html_tag(text: &str) -> bool {
    text.match_indices('<').any(|(at, _)| {
        let rest = &text[at + 1..];
        let rest = rest.strip_prefix('/').unwrap_or(rest);
        rest.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && !is_url(rest)
    })
}

fn backticked(code: &str) -> String {
    if code.contains('`') { format!("`` {code} ``") } else { format!("`{code}`") }
}

fn is_url(s: &str) -> bool {
    ["https://", "http://", "mailto:", "ftp://"].iter().any(|p| s.starts_with(p))
}

/// Marks each `\\` as a [`BREAK`], without the spaces around it. One that begins a word is a path of
/// a shared folder (`\\server\files`).
fn mark_breaks(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("\\\\") {
        out.push_str(&rest[..at]);
        let after = &rest[at + 2..];
        let begins = out.chars().next_back().is_none_or(|c| c.is_whitespace() || "|[(\"'".contains(c));
        if begins && after.starts_with(|c: char| !c.is_whitespace() && c != '\\') {
            out.push_str("\\\\");
            rest = after;
        } else {
            out.truncate(out.trim_end().len());
            out.push(BREAK);
            rest = after.trim_start();
        }
    }
    out.push_str(rest);
    out
}

/// Sets signs aside that a backslash takes the meaning from, each as `written` has it.
fn set_escapes_aside(text: &str, stash: &mut Stash, written: impl Fn(char) -> Option<String>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        let Some(&next) = chars.peek() else {
            out.push(c);
            break;
        };
        if let Some(sign) = written(next) {
            chars.next();
            out.push_str(&stash.put(sign));
        } else {
            out.push(c);
            // The second of two is no escape of what follows.
            if next == '\\' {
                chars.next();
                out.push(next);
            }
        }
    }
    out
}

/// Inline wiki markup as Markdown; line breaks stay [`BREAK`]s, for [`broken`].
fn wiki_inline(text: &str, lossy: &mut Lossy) -> String {
    let mut stash = Stash(Vec::new());
    let mut s = String::with_capacity(text.len());
    // {{code}}
    let mut rest = text;
    while let Some(at) = rest.find("{{") {
        let after = &rest[at + 2..];
        let Some(end) = after.find("}}") else { break };
        s.push_str(&rest[..at]);
        s.push_str(&stash.put(backticked(&after[..end])));
        rest = &after[end + 2..];
    }
    s.push_str(rest);
    let s = mark_breaks(&s);
    // [text|url], [url], [~user]
    let mut linked = String::with_capacity(s.len());
    let mut rest = s.as_str();
    while let Some(at) = rest.find('[') {
        let after = &rest[at + 1..];
        let Some(end) = after.find(']') else { break };
        let inner = &after[..end];
        linked.push_str(&rest[..at]);
        let md = if let Some((label, url)) = inner.rsplit_once('|').filter(|(_, u)| !u.trim().is_empty()) {
            let label = wiki_inline(&stash.restore(label), lossy);
            let url = url.trim();
            if url.starts_with('~') || url.starts_with('^') {
                flag(lossy, "links to users or attachments");
            }
            Some(format!("[{label}]({url})"))
        } else if let Some(user) = inner.strip_prefix('~') {
            flag(lossy, "user mentions");
            Some(format!("@{user}"))
        } else if is_url(inner.trim()) {
            Some(format!("<{}>", inner.trim()))
        } else {
            None
        };
        match md {
            Some(md) => linked.push_str(&stash.put(md)),
            None => {
                linked.push('[');
                linked.push_str(inner);
                linked.push(']');
            }
        }
        rest = &after[end + 1..];
    }
    linked.push_str(rest);
    // !image.png! and !image.png|thumbnail!
    let mut imaged = String::with_capacity(linked.len());
    let mut rest = linked.as_str();
    while let Some(at) = rest.find('!') {
        let after = &rest[at + 1..];
        let end = after.find('!');
        let candidate = end.map(|e| &after[..e]);
        match candidate {
            Some(inner)
                if !inner.is_empty()
                    && !inner.starts_with(char::is_whitespace)
                    && !inner.split('|').next().unwrap_or("").contains(char::is_whitespace)
                    && inner.split('|').next().unwrap_or("").contains('.') =>
            {
                flag(lossy, "images");
                imaged.push_str(&rest[..at]);
                let src = inner.split('|').next().unwrap_or("");
                imaged.push_str(&stash.put(format!("![]({src})")));
                rest = &after[end.unwrap_or(0) + 1..];
            }
            _ => {
                imaged.push_str(&rest[..=at]);
                rest = after;
            }
        }
    }
    imaged.push_str(rest);
    // {color:…}text{color}
    let mut plain = imaged;
    if plain.contains("{color") {
        flag(lossy, "text colours");
        while let Some(at) = plain.find("{color") {
            let Some(end) = plain[at..].find('}') else { break };
            plain.replace_range(at..at + end + 1, "");
        }
    }
    let plain = set_escapes_aside(&plain, &mut stash, |c| "*_-~".contains(c).then(|| format!("\\{c}")));
    let bold = pairs(&plain, "*", &BOLD_OPEN.to_string(), &BOLD_CLOSE.to_string());
    let italic = pairs(&bold, "_", "*", "*");
    let struck = pairs(&italic, "-", "~~", "~~");
    let md = struck.replace([BOLD_OPEN, BOLD_CLOSE], "**");
    stash.restore(&md)
}

fn md_inline(text: &str, lossy: &mut Lossy) -> String {
    if has_html_tag(text) {
        flag(lossy, "HTML tags");
    }
    let mut stash = Stash(Vec::new());
    // `code` and ``code``
    let chars: Vec<char> = text.chars().collect();
    let mut s = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '`' {
            let ticks = chars[i..].iter().take_while(|c| **c == '`').count();
            let start = i + ticks;
            let mut k = start;
            let mut found = None;
            while k < chars.len() {
                if chars[k] == '`' {
                    let run = chars[k..].iter().take_while(|c| **c == '`').count();
                    if run == ticks {
                        found = Some(k);
                        break;
                    }
                    k += run;
                } else {
                    k += 1;
                }
            }
            if let Some(k) = found {
                let mut code: String = chars[start..k].iter().collect();
                if ticks > 1 {
                    code = code.trim().to_owned();
                }
                s.push_str(&stash.put(format!("{{{{{code}}}}}")));
                i = k + ticks;
                continue;
            }
        }
        s.push(chars[i]);
        i += 1;
    }
    // ![alt](src), [text](url), <url>
    let mut linked = String::with_capacity(s.len());
    let mut rest = s.as_str();
    loop {
        let next_link = rest.find('[');
        let next_auto = rest.find('<');
        let at = match (next_link, next_auto) {
            (Some(a), Some(b)) => a.min(b),
            (Some(a), None) | (None, Some(a)) => a,
            (None, None) => break,
        };
        if rest[at..].starts_with('<') {
            let after = &rest[at + 1..];
            if let Some(end) = after.find('>')
                && is_url(&after[..end])
                && !after[..end].contains(char::is_whitespace)
            {
                linked.push_str(&rest[..at]);
                linked.push_str(&stash.put(format!("[{}]", &after[..end])));
                rest = &after[end + 1..];
                continue;
            }
            linked.push_str(&rest[..=at]);
            rest = &rest[at + 1..];
            continue;
        }
        let image = at > 0 && rest[..at].ends_with('!');
        let after = &rest[at + 1..];
        let parsed = after.find("](").and_then(|mid| {
            let label = &after[..mid];
            let tail = &after[mid + 2..];
            let end = tail.find(')')?;
            (!label.contains('[')).then(|| (label, &tail[..end], mid + 2 + end + 1))
        });
        match parsed {
            Some((label, url, used)) => {
                let url = url.trim();
                if image {
                    linked.push_str(&rest[..at - 1]);
                    linked.push_str(&stash.put(format!("!{url}!")));
                } else {
                    linked.push_str(&rest[..at]);
                    let label = md_inline(&stash.restore(label), lossy);
                    let wiki = if label == url { format!("[{url}]") } else { format!("[{label}|{url}]") };
                    linked.push_str(&stash.put(wiki));
                }
                rest = &after[used..];
            }
            None => {
                linked.push_str(&rest[..=at]);
                rest = after;
            }
        }
    }
    linked.push_str(rest);
    // Both know `\*`; `\<` is only Markdown's.
    let linked = set_escapes_aside(&linked, &mut stash, |c| {
        if "*_-~".contains(c) { Some(format!("\\{c}")) } else { "<>.#()&:".contains(c).then(|| c.to_string()) }
    });
    let bold = pairs(&linked, "**", &BOLD_OPEN.to_string(), &BOLD_CLOSE.to_string());
    let bold = pairs(&bold, "__", &BOLD_OPEN.to_string(), &BOLD_CLOSE.to_string());
    let italic = pairs(&bold, "*", "_", "_");
    let struck = pairs(&italic, "~~", "-", "-");
    let wiki = struck.replace([BOLD_OPEN, BOLD_CLOSE], "*");
    stash.restore(&wiki)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn md(wiki: &str) -> String {
        wiki_to_markdown(wiki).text
    }

    fn wiki(md: &str) -> String {
        markdown_to_wiki(md).text
    }

    fn round_trip(source: &str) {
        let there = wiki_to_markdown(source);
        assert!(there.lossy.is_empty(), "{source:?} is lossy: {:?}", there.lossy);
        let back = markdown_to_wiki(&there.text);
        assert_eq!(back.text, source, "\nvia Markdown:\n{}", there.text);
    }

    #[test]
    fn converts_headings() {
        assert_eq!(md("h1. Title\nh3. Smaller"), "# Title\n### Smaller");
        assert_eq!(wiki("## What and why"), "h2. What and why");
        round_trip("h2. What and why\n\nText.\nh6. Deep");
    }

    #[test]
    fn converts_inline_formatting() {
        assert_eq!(
            md("Use *bold*, _italic_, -gone- and {{orders.cycle}} here."),
            "Use **bold**, *italic*, ~~gone~~ and `orders.cycle` here."
        );
        assert_eq!(
            md("snake_case_name stays, 5 * 3 * 2 too, CRT-586 and 2026-12-08 as well"),
            "snake_case_name stays, 5 * 3 * 2 too, CRT-586 and 2026-12-08 as well"
        );
        assert_eq!(md("{{a *not bold* b}}"), "`a *not bold* b`");
        assert_eq!(
            wiki("**bold** and *italic* and _also_ and ~~gone~~ and `x_y`"),
            "*bold* and _italic_ and _also_ and -gone- and {{x_y}}"
        );
        round_trip("A *bold* claim, an _aside_, a -mistake- and {{code}}.");
    }

    #[test]
    fn keeps_escaped_signs_as_signs() {
        assert_eq!(md(r"\*not bold\*, *a\*b* and order\_id"), r"\*not bold\*, **a\*b** and order\_id");
        assert_eq!(wiki(r"Use \<details\>, 1\. and \*this\*"), r"Use <details>, 1. and \*this\*");
        round_trip(r"\*not bold\*, *a\*b* and \\server\files");
    }

    #[test]
    fn converts_links() {
        assert_eq!(
            md("See [the docs|https://example.org/docs] or [https://example.org]."),
            "See [the docs](https://example.org/docs) or <https://example.org>."
        );
        assert_eq!(
            wiki("See [the docs](https://example.org/docs) or <https://example.org>."),
            "See [the docs|https://example.org/docs] or [https://example.org]."
        );
        assert_eq!(md("[*Bold* link|https://e.org]"), "[**Bold** link](https://e.org)");
        assert_eq!(md("[CRT-1] stays"), "[CRT-1] stays");
        round_trip("Read [the spec|https://example.org/spec?a=1&b=2] and [https://example.org] now.");
    }

    #[test]
    fn converts_bullet_and_numbered_lists() {
        assert_eq!(md("* one\n** nested\n* two"), "- one\n  - nested\n- two");
        assert_eq!(md("# first\n# second\n## sub\n#* mixed"), "1. first\n2. second\n   1. sub\n   - mixed");
        assert_eq!(wiki("- one\n  - nested\n- two"), "* one\n** nested\n* two");
        assert_eq!(wiki("1. first\n2. second\n   1. sub\n   - mixed"), "# first\n# second\n## sub\n#* mixed");
        assert_eq!(md(" # Given a scope\n # Given another"), "1. Given a scope\n2. Given another");
        round_trip("* one\n** nested\n*** deeper\n* two\n\n# first\n# second\n## sub\n#* mixed\n# third");
    }

    #[test]
    fn numbers_past_nine_keep_their_children_nested() {
        let wiki_list: String = (1..=10).map(|_| "# item\n").collect::<String>() + "## child";
        let markdown = md(&wiki_list);
        assert!(markdown.ends_with("10. item\n    1. child"), "{markdown}");
        assert_eq!(wiki(&markdown), wiki_list);
    }

    #[test]
    fn converts_code_and_noformat_blocks() {
        assert_eq!(md("{code:java}\nint x = 1; // *not bold*\n{code}"), "```java\nint x = 1; // *not bold*\n```");
        assert_eq!(md("{code}one line{code}"), "```\none line\n```");
        assert_eq!(md("{noformat}\n[raw] *text*\n{noformat}"), "```noformat\n[raw] *text*\n```");
        assert_eq!(wiki("```ts\nconst a = `x`;\n```"), "{code:ts}\nconst a = `x`;\n{code}");
        round_trip(
            "{code:java}\nint x = 1; // *not bold*\n{code}\n\n{code}\nplain\n{code}\n\n{noformat}\n[raw] text\n{noformat}",
        );
        let titled = wiki_to_markdown("{code:title=Foo.java|borderStyle=solid}\nx\n{code}");
        assert_eq!(titled.text, "```\nx\n```");
        assert_eq!(titled.lossy, ["code block options"]);
    }

    #[test]
    fn converts_tables() {
        let source = "||Name||Value||\n|a|{{b}}|\n|c|[d|https://d.example]|";
        assert_eq!(md(source), "| Name | Value |\n| --- | --- |\n| a | `b` |\n| c | [d](https://d.example) |");
        round_trip(source);
        let headless = wiki_to_markdown("|a|b|\n|c|d|");
        assert_eq!(headless.text, "|  |  |\n| --- | --- |\n| a | b |\n| c | d |");
        assert_eq!(headless.lossy, ["table without a header row"]);
        assert_eq!(wiki(&headless.text), "|a|b|\n|c|d|");
        assert_eq!(wiki("| A | B |\n|:--|--:|\n| `x|y` | 2 |"), "||A||B||\n|{{x|y}}|2|");
    }

    #[test]
    fn a_table_without_a_header_keeps_its_rows() {
        let out = wiki_to_markdown("Hours:\n|Mon|11-22|\n|Sun|closed|\nAfter");
        assert_eq!(out.text, "Hours:\n|  |  |\n| --- | --- |\n| Mon | 11-22 |\n| Sun | closed |\nAfter");
        assert_eq!(wiki(&out.text), "Hours:\n|Mon|11-22|\n|Sun|closed|\nAfter");
    }

    #[test]
    fn a_bar_in_a_cell_is_escaped_both_ways() {
        let source = r"||Kind||Values||
|a \| b|{{x|y}}|
|[site|https://e.org]|c|";
        let shown = md(source);
        assert_eq!(
            shown,
            r"| Kind | Values |
| --- | --- |
| a \| b | `x\|y` |
| [site](https://e.org) | c |"
        );
        round_trip(source);
    }

    #[test]
    fn two_backslashes_break_the_line() {
        assert_eq!(md(r"first \\ second\\third"), "first  \nsecond  \nthird");
        assert_eq!(md(r"*both \\ bold*"), "**both  \nbold**");
        assert_eq!(md(r"ends here\\"), "ends here");
        assert_eq!(md(r"in {{a\\b}} and \\server\files"), r"in `a\\b` and \\server\files");
        assert_eq!(md("* one\\\\ more\n* two"), "- one  \n  more\n- two");
        assert_eq!(wiki("- one  \n  more\n- two"), "* one\\\\ more\n* two");
        assert_eq!(md("||A||B||\n|x\\\\|y \\\\ z|"), "| A | B |\n| --- | --- |\n| x | y<br>z |");
        round_trip("||A||B||\n|x|y\\\\ z|");
    }

    #[test]
    fn what_an_expand_hides_stands_under_its_title() {
        let out = wiki_to_markdown("{expand:Steps to repeat}\n* order at 22:01\n{expand}\nAfter");
        assert_eq!(out.text, "#### Steps to repeat\n\n- order at 22:01\nAfter");
        assert_eq!(out.lossy, ["expand"]);
        assert_eq!(md("{expand:title=Log}one line{expand}"), "#### Log\n\none line");
        assert_eq!(md("{expand}one line{expand}"), "one line");
    }

    #[test]
    fn converts_quotes_and_rules() {
        assert_eq!(md("bq. quoted"), "> quoted");
        assert_eq!(md("{quote}\nline a\n\nline b\n{quote}"), "> line a\n>\n> line b");
        assert_eq!(md("text\n----\nmore"), "text\n***\nmore");
        round_trip("bq. quoted\n\n{quote}\nline a\nline b\n{quote}\n\n----");
    }

    #[test]
    fn flags_what_markdown_cannot_hold() {
        let panel = wiki_to_markdown("{panel:title=Heads up|borderColor=#ccc}\nBe *careful*.\n{panel}");
        assert_eq!(panel.text, "> **Heads up**\n>\n> Be **careful**.");
        assert_eq!(panel.lossy, ["panel"]);
        let note = wiki_to_markdown("{note}Mind the gap{note}");
        assert_eq!(note.text, "> **Note**\n>\n> Mind the gap");
        assert_eq!(note.lossy, ["note box"]);
        let rich = wiki_to_markdown("Hi [~jdoe], {color:red}red{color} !shot.png|thumbnail! done!");
        assert_eq!(rich.text, "Hi @jdoe, red ![](shot.png) done!");
        assert_eq!(rich.lossy, ["images", "text colours", "user mentions"]);
        assert_eq!(markdown_to_wiki("a<br>b and <https://e.org>").lossy, ["HTML tags"]);
        assert!(markdown_to_wiki("1 < 2 and <https://e.org>").lossy.is_empty());
    }

    #[test]
    fn reads_a_real_ticket_description() {
        let source = include_str!("../tests/fixtures/description.wiki");
        let out = wiki_to_markdown(source);
        assert!(out.lossy.is_empty(), "{:?}", out.lossy);
        assert!(out.text.starts_with("## What and why\n\nAs a developer"), "{}", out.text);
        assert!(out.text.contains("stored as a `yyyy-MM` string in the `orders.cycle` column"));
        assert!(out.text.contains("\n- which order a customer sees"));
        assert!(out.text.contains("\n## Acceptance criteria\n1. Given a shop"));
        assert!(out.text.contains("\n13. Deploy to production"));
        assert!(out.text.contains("\n***\n*Created by a script.*\n***"));
    }
}
