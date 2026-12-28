//! What an agent reads of the book: the same words from the tools and from the command line.
//!
//! An answer never holds a whole drawing unless it was asked for. Sizes are in characters; four are
//! about one token.

use super::arrange::any_page;
use super::{Plan, state_at};
use crate::compose::{Shared, page_css};
use crate::css;
use crate::differ::{self, Compared};
use crate::files::{self, from_file, state_file};
use crate::markup::{self, At, OutlineOptions, cut};
use crate::model::*;
use crate::names::Spot;
use crate::used_classes;
use ide_core::{IdeError, IdeResult};
use serde::Deserialize;
use std::collections::BTreeSet;
use std::path::Path;

pub const MOST_LIST: usize = 4_000;
pub const MOST_ANSWER: usize = 1_200;
pub const MOST_BRIEF: usize = 12_000;
const MOST_PART: usize = 8_000;
const MOST_WHOLE: usize = 40_000;

/// What `design_read` and `openidea-design read` take. `brief` and `task` are for the one who knows the
/// tasks: see [`brief_text`].
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ReadInput {
    pub query: Option<String>,
    /// `page`, `page/frame` or `page/frame/state`
    pub at: Option<String>,
    /// A selector.
    pub part: Option<String>,
    pub text: Option<String>,
    pub find: Option<String>,
    pub diff: bool,
    pub whole: bool,
    /// A class.
    pub styles: Option<String>,
    pub brief: bool,
    pub task: Option<u32>,
}

/// The answer to everything one can read but the brief.
pub fn read_text(root: &Path, book: &DesignBook, shared: &Shared, asked: &ReadInput) -> IdeResult<String> {
    if let Some(class) = &asked.styles {
        let told = shared.sheets.told(class);
        return told.map(|t| shortened(&t, MOST_PART, "Ask for one class of it.")).ok_or_else(|| {
            IdeError::not_found(format!("No sheet of the book has a rule for \"{}\"", class.trim_start_matches('.')))
        });
    }
    let Some(at) = asked.at.as_deref().map(str::trim) else {
        return Ok(list_text(book, asked.query.as_deref()));
    };
    let ways = [asked.part.is_some(), asked.text.is_some(), asked.find.is_some(), asked.diff, asked.whole];
    if ways.iter().filter(|way| **way).count() > 1 {
        return Err(IdeError::invalid("Ask for one of part, text, find, diff and whole"));
    }
    if !at.contains('/') {
        if ways.contains(&true) {
            return Err(IdeError::invalid("Name a frame of the page: page/frame"));
        }
        return page_text(root, book, at);
    }
    let (page, frame, state) = state_at(book, &at.parse::<Spot>()?)?;
    let spot = format!("{}/{}", frame.id, state.id);
    let path = state_file(page.shelf, &page.id, frame.name(), &state.id);
    let html =
        files::drawing_file(root, &path)?.ok_or_else(|| IdeError::not_found(format!("{spot} has no drawing yet")))?;

    let wanted = asked.part.clone().map(At::Selector).or_else(|| asked.text.clone().map(At::Text));
    if let Some(at) = wanted {
        let piece = markup::piece(&html, &at)?;
        let size = piece.chars().count();
        if size > MOST_PART {
            let options = OutlineOptions { lines: 60, ..OutlineOptions::default() };
            let outline = markup::outline(&piece, &options);
            return Ok(format!("That part has {size} characters. Read a smaller one:\n{outline}"));
        }
        return Ok(piece);
    }
    if let Some(text) = &asked.find {
        let found = markup::find(&html, text);
        return Ok(if found.is_empty() { format!("{spot} has no \"{text}\".\n") } else { found.join("\n") + "\n" });
    }
    if asked.diff {
        let Some((from, compared)) = to_built(root, page, frame, state, &html, shared)? else {
            return Err(IdeError::invalid(format!(
                "{spot} was not copied from a built screen, so it has no difference"
            )));
        };
        let moved = if state.moved_on { "\nThe product changed since." } else { "" };
        let told = format!("{spot}, changed from {from}.{moved}\n{}", differ::told(&compared));
        return Ok(shortened(&told, MOST_PART, "Read the parts that are named."));
    }
    if asked.whole {
        let size = html.chars().count();
        if size >= MOST_WHOLE {
            return Err(IdeError::invalid(format!(
                "{spot} has {size} characters. Read its outline (at alone), then a piece with part or text"
            )));
        }
        return Ok(html);
    }
    let (width, height) = size_of(frame, state);
    Ok(format!("{spot} {width}×{height}\n{}", markup::outline(&html, &OutlineOptions::default())))
}

/// What is different to the built drawing a state was copied from, and that one's name.
fn to_built(
    root: &Path,
    page: &DesignPage,
    frame: &DesignFrame,
    state: &DesignFrameState,
    html: &str,
    shared: &Shared,
) -> IdeResult<Option<(String, Compared)>> {
    let Some(from) = &state.from else { return Ok(None) };
    let Some(first) = files::drawing_file(root, &from_file(&page.id, frame.name(), &state.id))? else {
        return Ok(None);
    };
    let css = if page.own_styles { String::new() } else { page_css(root, page)? };
    Ok(Some((from.clone(), differ::compare(&first, html, &css, &shared.sheets)?)))
}

fn size_of(frame: &DesignFrame, state: &DesignFrameState) -> (f64, f64) {
    (state.width.unwrap_or(frame.width), state.height.unwrap_or(frame.height))
}

fn shortened(text: &str, most: usize, how: &str) -> String {
    if text.chars().count() <= most {
        return text.to_owned();
    }
    let mut out = String::new();
    let mut size = how.chars().count() + 40;
    let mut lines = text.lines();
    for line in lines.by_ref() {
        size += line.chars().count() + 1;
        if size > most {
            break;
        }
        out.push_str(line);
        out.push('\n');
    }
    out + &format!("… {} lines more. {how}\n", lines.count() + 1)
}

/// Where a page of Coming Next stands, in few words.
fn stands(page: &DesignPage) -> String {
    let number = page.task.as_ref().and_then(|t| t.number);
    let standing = page.standing.unwrap_or_else(|| match &page.choice {
        _ if page.task.is_some() => DesignStanding::Task,
        Some(DesignChoice { state: ChoiceState::Open, .. }) => DesignStanding::Offered,
        Some(_) => DesignStanding::Chosen,
        None => DesignStanding::Drawn,
    });
    let of = number.map_or_else(String::new, |n| format!(" #{n}"));
    match standing {
        DesignStanding::Drawn => "drawn".into(),
        DesignStanding::Offered => "waits for a choice".into(),
        DesignStanding::Chosen => {
            format!("{} is chosen", page.choice.as_ref().and_then(|c| c.chosen.as_deref()).unwrap_or("one"))
        }
        DesignStanding::Task if page.approval.as_ref().is_some_and(|a| a.kept) => "approved".into(),
        DesignStanding::Task if number.is_none() => "a task of another copy".into(),
        DesignStanding::Task => format!("task{of}"),
        DesignStanding::Building => format!("being built by{of}"),
        DesignStanding::Built => format!("built by{of}, waits for the capture"),
    }
}

/// One line per page, at most 4,000 characters. Every word of `query` is in a page's or a frame's name.
pub fn list_text(book: &DesignBook, query: Option<&str>) -> String {
    let words: Vec<String> = query.unwrap_or_default().split_whitespace().map(str::to_lowercase).collect();
    let has = |text: String| {
        let text = text.to_lowercase();
        words.iter().all(|word| text.contains(word))
    };
    let mut lines = Vec::new();
    let mut heads = BTreeSet::new();
    for shelf in [DesignShelf::Next, DesignShelf::Built] {
        for page in book.pages.iter().filter(|p| p.shelf == shelf) {
            let group = page.group.as_ref().and_then(|g| book.groups.iter().find(|b| b.id == *g));
            let group = group.map_or("Other", |g| g.title.as_str());
            let name = format!("{} {} {group}", page.id, page.title);
            let frames: Vec<&DesignFrame> = book.frames.iter().filter(|f| f.page == page.id).collect();
            let found: Vec<&DesignFrame> = if has(name.clone()) {
                frames.clone()
            } else {
                frames.iter().filter(|f| has(format!("{name} {} {}", f.name(), f.title))).copied().collect()
            };
            if found.is_empty() && !has(name) {
                continue;
            }
            let end = match shelf {
                _ if page.problem.is_some() => "can't be read".to_owned(),
                DesignShelf::Next => stands(page),
                DesignShelf::Built => {
                    let names: Vec<&str> = found.iter().map(|f| f.name()).collect();
                    names.join(", ")
                }
            };
            let end = if shelf == DesignShelf::Next && !words.is_empty() && found.len() < frames.len() {
                format!("{end}: {}", found.iter().map(|f| f.name()).collect::<Vec<_>>().join(", "))
            } else {
                end
            };
            let head = match shelf {
                DesignShelf::Next => "Coming Next (page \"title\": where it stands)".to_owned(),
                DesignShelf::Built => format!("Built, {group} (page \"title\": frames)"),
            };
            let head = heads.insert(head.clone()).then_some(head);
            let short = format!("  {} \"{}\": {} frames", page.id, page.title, found.len());
            lines.push((head, format!("  {} \"{}\": {end}", page.id, page.title), short, shelf));
        }
    }
    if lines.is_empty() {
        return if words.is_empty() {
            "The design book is empty.\n".into()
        } else {
            format!("Nothing in the design book is called \"{}\".\n", query.unwrap_or_default().trim())
        };
    }
    // A full shelf: how many frames a built page has says enough to ask for it.
    let size: usize = lines.iter().map(|(head, line, ..)| wide(head.as_deref()) + wide(Some(line))).sum();
    let brief = size > MOST_LIST;
    let mut out = String::new();
    let mut size = 0;
    for (n, (head, line, short, shelf)) in lines.iter().enumerate() {
        let line = if brief && *shelf == DesignShelf::Built { short } else { line };
        size += wide(head.as_deref()) + wide(Some(line));
        if size > MOST_LIST - 40 {
            out.push_str(&format!("… {} more. Give `query`.\n", lines.len() - n));
            break;
        }
        for text in head.iter().chain([line]) {
            out.push_str(text);
            out.push('\n');
        }
    }
    out
}

fn wide(line: Option<&str>) -> usize {
    line.map_or(0, |line| line.chars().count() + 1)
}

/// A page's frames, states, rows, choice and open comments.
pub fn page_text(root: &Path, book: &DesignBook, page: &str) -> IdeResult<String> {
    let page = any_page(book, page)?;
    let mut out = match page.shelf {
        DesignShelf::Built => format!("{} \"{}\", built\n", page.id, page.title),
        DesignShelf::Next => format!("{} \"{}\", coming next: {}\n", page.id, page.title, stands(page)),
    };
    let group = book.groups.iter().find(|g| Some(&g.id) == page.group.as_ref());
    if let Some(group) = group.filter(|_| page.shelf == DesignShelf::Next) {
        let part = group.parts.iter().find(|p| Some(&p.id) == page.part.as_ref());
        if let Some(part) = part {
            out.push_str(&format!("In {}, part \"{}\"\n", group.title, part.title));
        }
        if let Some(story) = &group.story {
            out.push_str(&format!("Story of {}: {story}\n", group.title));
        }
    }
    let mut row = None;
    for f in book.frames.iter().filter(|f| f.page == page.id) {
        if f.row != row {
            row.clone_from(&f.row);
            let title =
                page.rows.iter().find(|r| Some(&r.id) == row.as_ref()).map_or("Without a row", |r| r.title.as_str());
            out.push_str(&format!("Row \"{title}\"\n"));
        }
        let states = f.states.iter().map(|s| {
            let size = match (s.width, s.height) {
                (None, None) => String::new(),
                _ => {
                    let (width, height) = size_of(f, s);
                    format!(" {width}×{height}")
                }
            };
            format!("{}{size}{}", s.id, if s.digest.is_none() { " (no drawing)" } else { "" })
        });
        let states = states.collect::<Vec<_>>().join(", ");
        out.push_str(&format!("  {} \"{}\" {}×{}: {states}", f.name(), f.title, f.width, f.height));
        if let Some(option) = &f.option {
            out.push_str(&format!("; option {option}"));
        }
        if page.shelf == DesignShelf::Next {
            out.push_str(&format!("; becomes {}", f.screen()));
        }
        if let Some(holder) = &f.holder {
            out.push_str(&format!("; {holder} draws it"));
        }
        out.push('\n');
    }
    if let Some(choice) = &page.choice {
        out.push_str(&choice_text(choice));
    }
    for c in book.comments.iter().filter(|c| c.page == page.id && c.state != CommentState::Resolved) {
        let on = c.frame.as_deref().and_then(|f| f.split_once('/')).map_or("the page", |(_, frame)| frame);
        let text = c.messages.iter().map(|m| cut(&markup::collapse(&m.text), 200)).collect::<Vec<_>>().join(" / ");
        out.push_str(&format!("Comment {} on {on}: {text}\n", c.id));
    }
    let css = page_css(root, page)?;
    if !css.is_empty() {
        out.push_str(&format!("page.css: {} characters\n", css.chars().count()));
    }
    Ok(shortened(&out, MOST_PART, "Name a frame."))
}

fn choice_text(choice: &DesignChoice) -> String {
    let mut out = format!("Choice: {}\n", choice.question);
    for o in &choice.options {
        let chosen = if choice.chosen.as_ref() == Some(&o.letter) { ", chosen" } else { "" };
        let pick = if o.pick { ", recommended" } else { "" };
        out.push_str(&format!("  {} \"{}\"{chosen}{pick}: {}\n", o.letter, o.title, o.tradeoff));
    }
    for (what, text) in [("Note", &choice.note), ("Asked to mix", &choice.mix)] {
        if let Some(text) = text.as_ref().filter(|t| !t.is_empty()) {
            out.push_str(&format!("{what}: {text}\n"));
        }
    }
    out
}

/// The answer to a plan, at most 1,200 characters: what changed, and what in it is likely a mistake.
/// It compares with the files, so ask before the plan is written.
pub fn plan_text(root: &Path, book: &DesignBook, shared: &Shared, plan: &Plan) -> IdeResult<String> {
    let mut out = String::new();
    let mut warnings = BTreeSet::new();
    let content = |path: &str| plan.put.iter().find(|(p, _)| p == path).map(|(_, content)| content.as_str());
    let new_css = content(&format!("{}/page.css", files::page_folder(DesignShelf::Next, &plan.page.id)));
    let css = match new_css {
        Some(css) => css.to_owned(),
        None => page_css(root, &plan.page)?,
    };
    if !book.pages.iter().any(|p| p.id == plan.page.id) {
        out.push_str(&format!("New page {}, \"{}\".\n", plan.page.id, plan.page.title));
    }
    for frame in &plan.frames {
        for state in &frame.states {
            let path = state_file(DesignShelf::Next, &plan.page.id, frame.name(), &state.id);
            let Some(html) = content(&path) else { continue };
            if !plan.page.own_styles {
                warnings.extend(doubts(html, &css, shared));
            }
            let there = book.frames.iter().any(|f| f.id == frame.id && f.states.iter().any(|s| s.id == state.id));
            match files::drawing_file(root, &path)?.filter(|_| there) {
                Some(before) => {
                    let found = differ::compare(&before, html, "", &shared.sheets)?.differences;
                    let count = match found.len() {
                        0 => "No change".to_owned(),
                        1 => "1 change".to_owned(),
                        n => format!("{n} changes"),
                    };
                    out.push_str(&format!("Saved. {count} to {}, state {}.\n", frame.id, state.title));
                    out.push_str(&differ::lines(&found, 600));
                }
                None => {
                    let (width, height) = size_of(frame, state);
                    let from = state.from.as_ref().map(|f| format!(", from {f}")).unwrap_or_default();
                    out.push_str(&format!("Drew {}/{}, {width}×{height}{from}.\n", frame.id, state.id));
                }
            }
        }
    }
    if let Some(new) = new_css {
        let before = css::parse(&page_css(root, &plan.page)?)?;
        let changed: Vec<_> = css::parse(new)?.into_iter().filter(|rule| !before.contains(rule)).collect();
        if !changed.is_empty() {
            out.push_str(&format!("page.css: {}\n", cut(&css::short(&changed), 300)));
        }
    }
    let warnings: String = warnings.iter().map(|w| format!("Look again: {w}\n")).collect();
    let room = MOST_ANSWER - 80 - warnings.chars().count().min(400);
    let mut out = shortened(&out, room, "All are saved.");
    out.push_str(&shortened(&warnings, 400, "Run the check."));
    Ok(out)
}

/// What a drawing names and the book does not have.
fn doubts(html: &str, css: &str, shared: &Shared) -> Vec<String> {
    let mut out = Vec::new();
    let classes = used_classes(html);
    for missing in shared.sheets.missing(&classes) {
        let near = missing.near.map(|n| format!(". Did you mean \"{n}\"?")).unwrap_or_default();
        out.push(if missing.has_sheet {
            format!("the sheet \"{}\" has no rule for \"{}\"", missing.sheet, missing.class)
        } else {
            format!("the sheet \"{}\" is not in the book{near}", missing.sheet)
        });
    }
    for class in classes.iter().filter(|class| class.starts_with(css::NEW)) {
        if !css.contains(&format!(".{class}")) && !html.contains(&format!(".{class}")) {
            out.push(format!("no style for \"{class}\". Give it in css"));
        }
    }
    let mut own = BTreeSet::new();
    if let Ok(items) = css::parse(css) {
        css::tokens_of(&items, &mut own);
    }
    for token in css::tokens_in(html).union(&css::tokens_in(css)) {
        let given = shared.sheets.has_token(token) || own.contains(token) || html.contains(&format!("{token}:"));
        if !given {
            out.push(format!("the book has no token {token}"));
        }
    }
    if let Ok(root) = markup::parse(html) {
        let mut icons = BTreeSet::new();
        crate::compose::icons_in(&root, &mut icons);
        for icon in icons.iter().filter(|icon| !shared.has_icon(icon)) {
            let near = css::nearest(icon, shared.icons());
            let near = near.map(|n| format!(". Did you mean \"{n}\"?")).unwrap_or_default();
            out.push(format!("the icon \"{icon}\" is not in the book{near}"));
        }
    }
    out
}

/// What one who builds a page needs, exact enough to build from, at most 12,000 characters.
pub fn brief_text(root: &Path, book: &DesignBook, shared: &Shared, page: &str) -> IdeResult<String> {
    let page = any_page(book, page)?;
    let chosen = page.choice.as_ref().and_then(|c| c.chosen.as_deref());
    let mut head = format!("Design of {}.", page.title);
    if let Some(choice) = &page.choice {
        if let Some(option) = choice.options.iter().find(|o| Some(o.letter.as_str()) == chosen) {
            head.push_str(&format!(" {} is chosen: \"{}\".", option.letter, option.title));
        }
        if let Some(note) = choice.note.as_ref().filter(|n| !n.is_empty()) {
            head.push_str(&format!("\nNote of the choice: {note}"));
        }
    }
    head.push('\n');

    let meant = |f: &&DesignFrame| f.page == page.id && (f.option.is_none() || f.option.as_deref() == chosen);
    let frames: Vec<&DesignFrame> = book.frames.iter().filter(meant).collect();
    let mut brief =
        Brief { root, book, shared, page, tokens: BTreeSet::new(), parts: BTreeSet::new(), icons: BTreeSet::new() };
    let mut blocks = Vec::new();
    for frame in &frames {
        blocks.push((frame.id.clone(), brief.frame(frame)?));
    }

    let mut tail = String::new();
    let css = page_css(root, page)?;
    let items = css::parse(&css)?;
    brief.tokens.extend(css::tokens_in(&css));
    if !items.is_empty() {
        tail.push_str(&format!(
            "\n{}",
            shortened(&differ::told_styles(&css), 4_000, "They are in the page's page.css.")
        ));
    }
    let named = [("Tokens", &brief.tokens), ("Parts", &brief.parts), ("Icons", &brief.icons)];
    let named = named.iter().filter(|(_, names)| !names.is_empty());
    let named: Vec<String> = named
        .map(|(what, names)| format!("{what}: {}.", names.iter().cloned().collect::<Vec<_>>().join(", ")))
        .collect();
    if !named.is_empty() {
        tail.push_str(&format!("{}\n", cut(&named.join(" "), 1_000)));
    }
    if frames.iter().flat_map(|f| &f.states).any(|s| s.from.is_some()) {
        let moved = frames.iter().filter(|f| f.states.iter().any(|s| s.moved_on)).map(|f| f.name());
        let moved = moved.collect::<Vec<_>>().join(", ");
        let said = if moved.is_empty() { "no".to_owned() } else { format!("yes, {moved}. Keep what is new there") };
        tail.push_str(&format!("The product changed since this was drawn: {said}.\n"));
    }
    let about = |c: &&DesignComment| {
        let on = c.frame.as_ref();
        c.page == page.id && c.state != CommentState::Resolved && on.is_none_or(|on| frames.iter().any(|f| f.id == *on))
    };
    for c in book.comments.iter().filter(about) {
        let said = c.messages.iter().enumerate().map(|(n, m)| {
            let text = cut(&markup::collapse(&m.text), 400);
            format!("{}: \"{text}\"", if n == 0 { "Asked" } else { "Answered" })
        });
        tail.push_str(&format!("Comment: {}\n", said.collect::<Vec<_>>().join(" ")));
    }
    if let Some(capture) = &book.capture {
        let screens: Vec<String> = frames.iter().map(|f| f.screen()).collect();
        tail.push_str(&format!("Capture: {}\n", capture.replace("{frames}", &screens.join(","))));
    }

    let tail = shortened(&tail, 6_000, "Read the page for the rest.");
    let mut room = MOST_BRIEF.saturating_sub(wide(Some(&head)) + wide(Some(&tail)) + 400);
    let mut out = head;
    let mut later = Vec::new();
    for (id, block) in blocks {
        let size = wide(Some(&block));
        if size <= room {
            room -= size;
            out.push('\n');
            out.push_str(&block);
        } else {
            later.push(id);
        }
    }
    out.push_str(&tail);
    if !later.is_empty() {
        let named = later.iter().take(6).cloned().collect::<Vec<_>>().join(", ");
        let more = if later.len() > 6 { format!(" and {} more", later.len() - 6) } else { String::new() };
        out.push_str(&format!("Read on with at and diff: {named}{more}\n"));
    }
    Ok(cut(&out, MOST_BRIEF))
}

struct Brief<'a> {
    root: &'a Path,
    book: &'a DesignBook,
    shared: &'a Shared,
    page: &'a DesignPage,
    tokens: BTreeSet<String>,
    /// Components that what is new is made of.
    parts: BTreeSet<String>,
    icons: BTreeSet<String>,
}

impl Brief<'_> {
    fn frame(&mut self, frame: &DesignFrame) -> IdeResult<String> {
        let mut out = String::new();
        let mut first: Option<String> = None;
        for state in &frame.states {
            let (width, height) = size_of(frame, state);
            let path = state_file(self.page.shelf, &self.page.id, frame.name(), &state.id);
            let html = files::drawing_file(self.root, &path)?;
            let Some(html) = html else {
                out.push_str(&format!("State {} has no drawing.\n", state.title));
                continue;
            };
            let built = to_built(self.root, self.page, frame, state, &html, self.shared)?;
            let Some(before) = &first else {
                out.push_str(&self.opening(frame, state, &html, built.as_ref()));
                first = Some(html);
                continue;
            };
            let compared = match built {
                Some((_, compared)) => compared,
                None => differ::compare(before, &html, "", &self.shared.sheets)?,
            };
            let same = if state.from.is_some() { "" } else { " the same, and" };
            out.push_str(&format!("State {} ({width}×{height}):{same}\n", state.title));
            out.push_str(&self.differences(&compared));
        }
        Ok(out)
    }

    fn opening(
        &mut self,
        frame: &DesignFrame,
        state: &DesignFrameState,
        html: &str,
        built: Option<&(String, Compared)>,
    ) -> String {
        let (width, height) = size_of(frame, state);
        let screen = frame.screen();
        let is_built = |id: &str| {
            self.book.pages.iter().any(|p| p.shelf == DesignShelf::Built && id.split('/').next() == Some(p.id.as_str()))
                && self.book.frames.iter().any(|f| f.id == id)
        };
        let is = if is_built(&screen) { format!("It is {screen}") } else { format!("It is a new screen, {screen}") };
        let title =
            format!("Frame {}, \"{}\", {width}×{height}, state {}. {is}", frame.name(), frame.title, state.title);
        let caption = frame.caption.as_ref().map(|c| format!("{c}\n")).unwrap_or_default();
        match built {
            Some((_, compared)) => {
                let from = if compared.sources.is_empty() { String::new() } else { "; built from ".to_owned() };
                format!(
                    "{title}{from}{}\n{caption}{}",
                    cut(&compared.sources.join(", "), 400),
                    self.differences(compared)
                )
            }
            None => {
                // Nothing to compare with: what it is made of, and where that comes from.
                let mut sources: Vec<&str> = Vec::new();
                for class in &used_classes(html) {
                    self.part(class);
                    sources.extend(self.shared.sheets.source(class).filter(|s| !sources.contains(s)));
                }
                self.look(html);
                let from = if sources.is_empty() {
                    String::new()
                } else {
                    format!("; its parts are from {}", sources.join(", "))
                };
                let options = OutlineOptions { lines: 60, ..OutlineOptions::default() };
                format!("{title}{}\n{caption}{}", cut(&from, 500), markup::outline(html, &options))
            }
        }
    }

    fn differences(&mut self, compared: &Compared) -> String {
        self.tokens.extend(compared.tokens.iter().cloned());
        for now in compared.differences.iter().filter_map(|d| d.now.as_deref()) {
            for class in &used_classes(now) {
                self.part(class);
            }
            self.look(now);
        }
        let lines = differ::lines(&compared.differences, 4_000);
        if lines.is_empty() { "  No difference.\n".into() } else { lines }
    }

    /// A class of a sheet that is one of the product's components, by where its source stands.
    fn part(&mut self, class: &str) {
        let source = self.shared.sheets.source(class).filter(|s| s.contains("/ui/") || s.contains("/components/"));
        if let Some((sheet, _)) = source.and(class.split_once("__")).filter(|(sheet, _)| *sheet != "icons") {
            self.parts.insert(sheet.to_owned());
        }
    }

    fn look(&mut self, markup: &str) {
        for rest in markup.split("data-icon=\"").skip(1) {
            self.icons.extend(rest.split('"').next().map(str::to_owned));
        }
        self.tokens.extend(css::tokens_in(markup));
    }
}
