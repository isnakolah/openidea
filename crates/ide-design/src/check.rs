//! Says whether the app will take the book as it is, and what in it is likely a mistake.
//!
//! A bad finding names what is wrong in the words of the one who has to mend it. It never repeats a
//! private value or an address: the output is public.

use crate::files::{self, BOOK, Listing, from_file, page_folder, shelf_folder, state_file};
use crate::model::*;
use crate::names::{Spot, is_id};
use crate::private;
use crate::saved::{self, ENTRIES};
use crate::{FOLDER, MOST_DRAWING, WHOLE_BOOK, digest, readme, screens};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use regex::Regex;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fmt;
use std::path::Path;
use std::sync::LazyLock;

const LARGE_DRAWING: u64 = 96 << 10;
const MOST_PICTURE: u64 = 2 << 20;
const MOST_STATES: usize = 24;
const MANY_FRAMES: usize = 60;
/// Text files beyond this are not looked through for private words.
const MOST_TEXT: u64 = 8 << 20;
const ICONS: &str = "icons.html";
const ORDER: &str = "styles/order.txt";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Finding {
    /// In the book.
    pub path: String,
    /// From 1.
    pub line: Option<u32>,
    /// The book must not be committed like this. Else it is a warning.
    pub bad: bool,
    pub text: String,
}

impl fmt::Display for Finding {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.path)?;
        if let Some(line) = self.line {
            write!(f, ":{line}")?;
        }
        write!(f, "  {}{}", if self.bad { "" } else { "warning: " }, self.text)
    }
}

/// Everything there is to say about the project's book; nothing when it has none.
pub fn check(root: &Path, private_words: &[String]) -> IdeResult<Vec<Finding>> {
    let read = match files::read(root) {
        Ok(Some(read)) => read,
        Ok(None) => return Ok(Vec::new()),
        Err(e) if e.kind == ErrorKind::Io => return Err(e),
        Err(IdeError { message, .. }) => {
            return Ok(vec![Finding { path: BOOK.into(), line: None, bad: true, text: message }]);
        }
    };
    let listing = files::list(root)?;
    let folder = root.join(FOLDER);
    let mut check = Check { folder: &folder, listing: &listing, book: &read.book, named: HashSet::new(), out: vec![] };
    check.troubles();
    check.names();
    let shared = check.shared();
    check.pages();
    check.drawings(&shared);
    check.same_screen();
    check.entries();
    check.screens();
    check.book_comments();
    check.form();
    check.unnamed();
    check.private(private_words);
    let mut out = check.out;
    out.sort_by(|a, b| (&a.path, a.line, !a.bad, &a.text).cmp(&(&b.path, b.line, !b.bad, &b.text)));
    out.dedup();
    Ok(out)
}

/// Writes every drawing and JSON file in its one form and answers which ones changed. A file that
/// can't be read is left for [`check`] to name.
pub fn fix(root: &Path) -> IdeResult<Vec<String>> {
    let folder = root.join(FOLDER);
    let mut changed = Vec::new();
    for path in files::list(root)?.files.keys().filter(|p| has_form(p)) {
        let before = std::fs::read(folder.join(path)).map_err(files::io(&folder.join(path)))?;
        if files::written(path, &before).is_ok_and(|after| after != before) {
            files::put(root, path, &before)?;
            changed.push(path.clone());
        }
    }
    Ok(changed)
}

/// Whether the file has a form of its own: drawings and JSON, not styles, icons and pictures.
fn has_form(path: &str) -> bool {
    path.ends_with(".json") || path.ends_with(".html") && path != ICONS
}

/// The styles and icons all drawings share.
struct Shared {
    /// Every sheet and the classes it has a rule for.
    sheets: BTreeMap<String, BTreeSet<String>>,
    icons: HashSet<String>,
}

impl Shared {
    fn has_rule(&self, class: &str) -> bool {
        self.sheets.values().any(|classes| classes.contains(class))
    }
}

struct Check<'a> {
    folder: &'a Path,
    listing: &'a Listing,
    book: &'a DesignBook,
    /// Files something in the book names.
    named: HashSet<String>,
    out: Vec<Finding>,
}

impl Check<'_> {
    fn bad(&mut self, path: &str, line: impl Into<Option<u32>>, text: impl Into<String>) {
        self.out.push(Finding { path: path.into(), line: line.into(), bad: true, text: text.into() });
    }
    fn warn(&mut self, path: &str, line: impl Into<Option<u32>>, text: impl Into<String>) {
        self.out.push(Finding { path: path.into(), line: line.into(), bad: false, text: text.into() });
    }

    /// The text of a file of the book; `None` when there is none or it is no text.
    fn text(&self, path: &str) -> Option<String> {
        self.listing.files.get(path).filter(|size| **size <= MOST_TEXT)?;
        std::fs::read_to_string(self.folder.join(path)).ok()
    }

    fn page_path(page: &DesignPage) -> String {
        format!("{}/page.json", page_folder(page.shelf, &page.id))
    }

    /// What reading already found, and fields it did not know.
    fn troubles(&mut self) {
        for t in &self.book.trouble {
            let path = t.path.strip_prefix(FOLDER).map_or(t.path.as_str(), |p| p.trim_start_matches('/'));
            self.bad(if path.is_empty() { BOOK } else { path }, None, t.text.clone());
        }
        for (place, fields) in &self.book.unknown {
            let (path, place) = place.split_once('#').unwrap_or((place, ""));
            self.unknown(path, place, &fields.keys().cloned().collect::<Vec<_>>());
        }
    }

    fn names(&mut self) {
        let mut seen: HashMap<String, &str> = HashMap::new();
        for path in self.listing.files.keys() {
            if let Some(other) = seen.insert(path.to_lowercase(), path) {
                self.bad(path, None, format!("differs from {other} only by upper and lower case"));
            }
        }
        let mut groups = HashSet::new();
        for g in &self.book.groups {
            if !is_id(&g.id) {
                self.bad(BOOK, None, format!("\"{}\" can't be a group's id: a to z, 0 to 9 and \"-\"", g.id));
            }
            if !groups.insert(&g.id) {
                self.bad(BOOK, None, format!("two groups are called \"{}\"", g.id));
            }
            let mut parts = HashSet::new();
            for p in &g.parts {
                if !is_id(&p.id) {
                    let text = format!("\"{}\" can't be a part's id: a to z, 0 to 9 and \"-\"", p.id);
                    self.bad(BOOK, None, text);
                }
                if !parts.insert(&p.id) {
                    self.bad(BOOK, None, format!("two parts of \"{}\" are called \"{}\"", g.id, p.id));
                }
            }
        }
        for l in &self.book.left {
            let path = format!("left/{}.json", l.page);
            if !is_id(&l.page) {
                self.bad(&path, None, "a page's name has only a to z, 0 to 9 and \"-\"");
            }
            self.named.insert(path);
        }
        self.named.extend([BOOK, ORDER, ICONS, readme::FILE, screens::OPEN].map(String::from));
        self.named.extend(ENTRIES.map(|(stem, _)| format!("entries/{stem}.json")));
    }

    fn shared(&mut self) -> Shared {
        let mut shared = Shared { sheets: BTreeMap::new(), icons: HashSet::new() };
        for (i, name) in self.text(ORDER).unwrap_or_default().lines().enumerate() {
            let (line, name) = (i as u32 + 1, name.trim());
            if name.is_empty() {
                continue;
            }
            let path = format!("styles/{name}.css");
            if shared.sheets.contains_key(name) {
                self.bad(ORDER, line, format!("the sheet \"{name}\" is named twice"));
            }
            let Some(css) = self.text(&path) else {
                self.bad(ORDER, line, format!("the sheet \"{name}\" is not in the book"));
                continue;
            };
            if saved::has_conflict(&css) {
                self.bad(&path, None, saved::CONFLICT);
            }
            self.addresses(&path, 1, &css);
            shared.sheets.insert(name.to_owned(), ruled(&css));
            self.named.insert(path);
        }
        if let Some(icons) = self.text(ICONS) {
            if saved::has_conflict(&icons) {
                self.bad(ICONS, None, saved::CONFLICT);
            }
            for tag in Markup::of(&icons).tags {
                let Some(icon) = tag.get("data-icon") else { continue };
                if !shared.icons.insert(icon.to_owned()) {
                    self.bad(ICONS, tag.line, format!("the icon \"{icon}\" is there twice"));
                }
            }
        }
        shared
    }

    fn pages(&mut self) {
        let book = self.book;
        let built: HashSet<&str> = (book.pages.iter().filter(|p| p.shelf == DesignShelf::Built))
            .flat_map(|p| book.frames.iter().filter(move |f| f.page == p.id))
            .map(|f| f.id.as_str())
            .collect();
        for page in book.pages.iter().filter(|p| p.problem.is_none()) {
            let path = Self::page_path(page);
            self.named.insert(path.clone());
            if let Some(group) = page.group.as_ref().filter(|g| !book.groups.iter().any(|b| b.id == **g)) {
                self.bad(&path, None, format!("the group \"{group}\" is not in {BOOK}"));
            }
            if let Some(part) = &page.part {
                let group = book.groups.iter().find(|g| Some(&g.id) == page.group.as_ref());
                if !group.is_some_and(|g| g.parts.iter().any(|p| p.id == *part)) {
                    self.bad(&path, None, format!("the part \"{part}\" is not one of its group in {BOOK}"));
                }
            }
            let mut rows = HashSet::new();
            for r in &page.rows {
                if !rows.insert(r.id.as_str()) {
                    self.bad(&path, None, format!("two rows are called \"{}\"", r.id));
                }
            }
            if let Some(choice) = &page.choice {
                self.choice(&path, choice);
            }
            let frames: Vec<&DesignFrame> = book.frames.iter().filter(|f| f.page == page.id).collect();
            // A Designer draws the options before the choice is offered, so this is no mistake yet.
            if page.shelf == DesignShelf::Next && page.choice.is_none() && frames.iter().any(|f| f.option.is_some()) {
                self.warn(&path, None, "its frames are options and it offers no choice: all of them would be built");
            }
            if frames.len() > MANY_FRAMES {
                self.warn(&path, None, format!("{} frames on one page. Split it at {MANY_FRAMES}", frames.len()));
            }
            for f in frames {
                self.frame(&path, page, f, &built);
            }
            for c in book.comments.iter().filter(|c| c.page == page.id) {
                self.named.insert(format!("{}/comments/{}.json", page_folder(page.shelf, &page.id), c.id));
            }
            if page.shelf == DesignShelf::Next {
                self.named.insert(format!("{}/page.css", page_folder(page.shelf, &page.id)));
            }
        }
    }

    fn choice(&mut self, path: &str, choice: &DesignChoice) {
        let mut letters = HashSet::new();
        for o in &choice.options {
            if !matches!(o.letter.as_str(), "A" | "B" | "C" | "D") {
                self.bad(path, None, format!("\"{}\" is no letter of an option: A to D", o.letter));
            }
            if !letters.insert(o.letter.as_str()) {
                self.bad(path, None, format!("two options are called {}", o.letter));
            }
        }
        if let Some(chosen) = choice.chosen.as_deref().filter(|c| !letters.contains(c)) {
            self.bad(path, None, format!("the option \"{chosen}\" was chosen and is not there"));
        }
    }

    fn frame(&mut self, path: &str, page: &DesignPage, frame: &DesignFrame, built: &HashSet<&str>) {
        let name = frame.name();
        if let Some(row) = frame.row.as_ref().filter(|r| !page.rows.iter().any(|p| p.id == **r)) {
            self.bad(path, None, format!("{name}: the row \"{row}\" is not on this page"));
        }
        if let Some(entry) = frame.entry.as_ref().filter(|e| !self.book.entries.iter().any(|b| b.id == **e)) {
            self.bad(path, None, format!("{name}: the entry \"{entry}\" is not in the book"));
        }
        if let Some(option) = frame.option.as_deref() {
            let there = match &page.choice {
                Some(choice) => choice.options.iter().any(|o| o.letter == option),
                None => matches!(option, "A" | "B" | "C" | "D"),
            };
            if !there {
                self.bad(path, None, format!("{name}: the option \"{option}\" is not there"));
            }
        }
        let becomes = frame.becomes.as_deref().map(|b| b.parse::<Spot>().ok().filter(|spot| spot.state.is_none()));
        if becomes == Some(None) {
            self.bad(path, None, format!("{name}: \"becomes\" is written page/frame"));
        }
        if frame.states.len() > MOST_STATES {
            self.bad(path, None, format!("{name}: {} states. A frame has at most {MOST_STATES}", frame.states.len()));
        }
        let mut gone = BTreeSet::new();
        for s in &frame.states {
            self.named.insert(state_file(page.shelf, &page.id, name, &s.id));
            let Some(from) = &s.from else { continue };
            let copy = from_file(&page.id, name, &s.id);
            if !self.listing.files.contains_key(&copy) {
                self.bad(path, None, format!("{name}, {}: {copy} is missing, the drawing it was copied from", s.id));
            }
            self.named.insert(copy);
            match from.parse::<Spot>() {
                Err(_) => {
                    self.bad(path, None, format!("{name}, {}: \"from\" is written page/frame/state", s.id));
                }
                Ok(spot) if !built.contains(spot.frame_id().as_str()) => {
                    gone.insert(spot.frame_id());
                }
                Ok(_) => {}
            }
        }
        for from in gone {
            // A name Built does not have is a new screen, unless something was copied from it.
            let field = if frame.becomes.as_ref() == Some(&from) { "\"from\" and \"becomes\"" } else { "\"from\"" };
            self.warn(path, None, format!("{name}: the built screen {from} is gone, named by {field}"));
        }
    }

    /// Every class of the Built drawings.
    fn built_classes(&self) -> HashSet<String> {
        let drawings = self.listing.files.keys().filter(|p| p.starts_with("built/") && p.ends_with(".html"));
        let texts = drawings.filter_map(|path| self.text(path));
        texts.flat_map(|html| Markup::of(&html).classes().map(|(_, c)| c.to_owned()).collect::<Vec<_>>()).collect()
    }

    /// What is wrong with a state that can't be shown, and what is to be done. Its file may be gone from the
    /// book and be only in the app of the one who drew it, so all is said here.
    fn unshown(&mut self, path: &str, spot: &str, state: &DesignFrameState, problem: &str) {
        let text = if state.bytes as usize > MOST_DRAWING {
            format!(
                "{spot}: the drawing is {} KB. At most {} KB are shown. Cut it or draw it again",
                state.bytes.div_ceil(1024),
                MOST_DRAWING >> 10
            )
        } else if state.bytes == 0 && !self.listing.files.contains_key(path) {
            format!(
                "{spot}: the drawing's file is missing. Draw it again; the app may still have it among the earlier \
                 drawings. One of more than {} KB must be cut first",
                MOST_DRAWING >> 10
            )
        } else {
            format!("{spot}: {problem}")
        };
        self.bad(path, None, text);
    }

    fn drawings(&mut self, shared: &Shared) {
        let book = self.book;
        let built = self.built_classes();
        for page in book.pages.iter().filter(|p| p.problem.is_none()) {
            let css_path = format!("{}/page.css", page_folder(page.shelf, &page.id));
            let css = self.text(&css_path).unwrap_or_default();
            if saved::has_conflict(&css) {
                self.bad(&css_path, None, saved::CONFLICT);
            }
            self.addresses(&css_path, 1, &css);
            let own = ruled(&css);
            let mut used = BTreeSet::new();
            for f in book.frames.iter().filter(|f| f.page == page.id) {
                for s in &f.states {
                    let path = state_file(page.shelf, &page.id, f.name(), &s.id);
                    if let Some(problem) = &s.problem {
                        let spot = format!("page {}, frame {}, state {}", page.id, f.name(), s.id);
                        self.unshown(&path, &spot, s, problem);
                        continue;
                    }
                    if u64::from(s.bytes) > LARGE_DRAWING {
                        self.warn(&path, None, format!("{} KB. A drawing is best under 96 KB", s.bytes / 1024));
                    }
                    let Some(html) = self.text(&path) else { continue };
                    let markup = Markup::of(&html);
                    self.closed(&path, &markup);
                    used.extend(markup.classes().map(|(_, class)| class.to_owned()));
                    if !page.own_styles {
                        self.styles(&path, page.shelf, &markup, &own, shared, &built);
                    }
                    self.icons(&path, &markup, shared);
                    if s.from.is_some() {
                        let copy = from_file(&page.id, f.name(), &s.id);
                        if let Some(html) = self.text(&copy) {
                            self.closed(&copy, &Markup::of(&html));
                        }
                    }
                }
            }
            let unused: Vec<&str> = own.difference(&used).map(String::as_str).collect();
            if !unused.is_empty() {
                self.warn(&css_path, None, format!("rules for what no frame uses: {}", unused.join(", ")));
            }
        }
    }

    /// Nothing in a drawing runs, leads elsewhere or loads from outside.
    fn closed(&mut self, path: &str, markup: &Markup) {
        for tag in &markup.tags {
            match tag.name.as_str() {
                "script" => self.bad(path, tag.line, "a script. A drawing is a still picture"),
                "link" | "meta" | "base" | "iframe" | "object" | "embed" => {
                    self.bad(path, tag.line, format!("<{}> has no place in a drawing", tag.name));
                }
                "html" | "head" | "body" => {
                    self.bad(path, tag.line, format!("<{}>: a drawing is one element, not a document", tag.name));
                }
                _ => {}
            }
            for (name, value) in &tag.attributes {
                match name.as_str() {
                    "action" | "formaction" => self.bad(path, tag.line, "a form that sends something"),
                    "href" | "xlink:href" | "ping" if tag.name == "a" || name == "ping" => {
                        if !value.is_empty() && !value.starts_with('#') {
                            self.bad(path, tag.line, "a link that leads out of the drawing");
                        }
                    }
                    "src" | "href" | "xlink:href" | "poster" | "background" | "data" => {
                        self.address(path, tag.line, value);
                    }
                    "srcset" => {
                        for one in value.split(',').filter_map(|part| part.split_whitespace().next()) {
                            self.address(path, tag.line, one);
                        }
                    }
                    "style" => self.addresses(path, tag.line, value),
                    _ if name.starts_with("on") => {
                        self.bad(path, tag.line, format!("a handler, {name}. Nothing runs in a drawing"));
                    }
                    _ => {}
                }
            }
        }
        for (line, css) in &markup.styles {
            self.addresses(path, *line, css);
        }
    }

    /// The addresses in styles that begin on `line`.
    fn addresses(&mut self, path: &str, line: u32, css: &str) {
        for (i, text) in css.lines().enumerate() {
            let line = line + i as u32;
            for url in URL.captures_iter(text) {
                let url = url[1].trim().trim_matches(['"', '\'']);
                self.address(path, line, url);
            }
            if text.to_ascii_lowercase().contains("@import") {
                self.bad(path, line, "an @import. Styles are in the book's sheets or in page.css");
            }
        }
    }

    fn address(&mut self, path: &str, line: impl Into<Option<u32>>, address: &str) {
        let address = address.trim();
        if let Some(file) = address.strip_prefix("book:") {
            if (file.starts_with("pictures/") || file.starts_with("fonts/")) && self.listing.files.contains_key(file) {
                self.named.insert(file.to_owned());
            } else {
                self.bad(path, line, format!("{file} is not in the book"));
            }
        } else if !(address.is_empty()
            || address.starts_with('#')
            || address.starts_with("data:image/")
            || address.starts_with("data:font/"))
        {
            self.bad(path, line, "an address outside the book. Pictures are book:pictures/…");
        }
    }

    fn styles(
        &mut self,
        path: &str,
        shelf: DesignShelf,
        markup: &Markup,
        own: &BTreeSet<String>,
        shared: &Shared,
        built: &HashSet<String>,
    ) {
        let mut here = own.clone();
        for (_, css) in &markup.styles {
            here.extend(ruled(css));
        }
        let mut said = HashSet::new();
        for (line, class) in markup.classes() {
            let Some((sheet, _)) = class.split_once("__") else { continue };
            if here.contains(class) || shared.has_rule(class) || !said.insert(class) {
                continue;
            }
            if sheet == "new" {
                self.warn(path, line, format!("page.css has no rule for \"{class}\""));
            } else if !shared.sheets.contains_key(sheet) {
                // In another product it may be a name of its own that no rule is for.
                if built.contains(class) {
                    continue;
                }
                let near = nearest(sheet, shared.sheets.keys());
                let near = near.map(|n| format!(". Did you mean \"{n}\"?")).unwrap_or_default();
                self.bad(path, line, format!("the sheet \"{sheet}\" is not in the book{near}"));
            } else if shelf == DesignShelf::Next {
                self.warn(path, line, format!("the sheet \"{sheet}\" has no rule for \"{class}\""));
            }
        }
        if shelf == DesignShelf::Next {
            for tag in &markup.tags {
                let style = tag.get("style").map(|s| URL.replace_all(s, ""));
                if style.is_some_and(|s| COLOUR.is_match(&s)) {
                    self.warn(path, tag.line, "a colour that is no token. Use var(--…)");
                }
            }
        }
    }

    fn icons(&mut self, path: &str, markup: &Markup, shared: &Shared) {
        for tag in &markup.tags {
            let Some(icon) = tag.get("data-icon").filter(|i| !shared.icons.contains(*i)) else { continue };
            let near = nearest(icon, shared.icons.iter());
            let near = near.map(|n| format!(". Did you mean \"{n}\"?")).unwrap_or_default();
            self.bad(path, tag.line, format!("the icon \"{icon}\" is not in the book{near}"));
        }
    }

    /// Two proposals for one screen: nobody could tell which one is to be built.
    fn same_screen(&mut self) {
        let book = self.book;
        let mut seen: BTreeMap<(String, Option<&str>), &str> = BTreeMap::new();
        for page in &book.pages {
            // The other half of a conflict stands beside the first until the person removes one.
            if page.shelf == DesignShelf::Built || page.problem.is_some() || page.copy_of.is_some() {
                continue;
            }
            for f in book.frames.iter().filter(|f| f.page == page.id) {
                if let Some(other) = seen.insert((f.screen(), f.option.as_deref()), &f.id) {
                    let text = format!("{} and {other} both become {}", f.name(), f.screen());
                    self.bad(&Self::page_path(page), None, text);
                }
            }
        }
    }

    fn entries(&mut self) {
        let book = self.book;
        let ids: HashSet<&str> = book.entries.iter().map(|e| e.id.as_str()).collect();
        let frames: HashSet<&str> = book.frames.iter().map(|f| f.id.as_str()).collect();
        for e in &book.entries {
            let stem = ENTRIES.iter().find(|(_, kind)| *kind == e.kind).map_or("", |(stem, _)| *stem);
            let path = format!("entries/{stem}.json");
            if !is_id(&e.id) {
                self.bad(&path, None, format!("\"{}\" can't be an entry's id: a to z, 0 to 9 and \"-\"", e.id));
            }
            if let Some(frame) = e.frame.as_deref().filter(|f| !frames.contains(f)) {
                self.bad(&path, None, format!("{}: the frame \"{frame}\" is not in the book", e.id));
            }
            for used in e.uses.iter().filter(|u| !ids.contains(u.as_str())) {
                self.bad(&path, None, format!("{}: the entry \"{used}\" is not in the book", e.id));
            }
            match e.path.as_deref() {
                Some(file) if file.starts_with("book:") => self.address(&path, None, file),
                // The picture of an asset may be named without the prefix.
                Some(file) if self.listing.files.contains_key(file) => {
                    self.named.insert(file.to_owned());
                }
                _ => {}
            }
        }
    }

    /// The list of screens. What can't be read in it was told with the other troubles.
    fn screens(&mut self) {
        let listing = self.listing;
        for path in listing.files.keys().filter(|path| path.starts_with(screens::LIST)) {
            self.named.insert(path.clone());
            let Ok(bytes) = std::fs::read(self.folder.join(path)) else { continue };
            for (place, names) in screens::unknown(path, &bytes) {
                self.unknown(path, &place, &names);
            }
        }
    }

    fn unknown(&mut self, path: &str, place: &str, names: &[String]) {
        let at = if place.is_empty() { String::new() } else { format!(" at {place}") };
        let what = if names.len() == 1 { "field" } else { "fields" };
        let names: Vec<String> = names.iter().map(|f| format!("\"{f}\"")).collect();
        self.warn(path, None, format!("unknown {what} {}{at}", names.join(", ")));
    }

    /// Comments on the book itself: each is about an entry that is there.
    fn book_comments(&mut self) {
        let book = self.book;
        for c in book.comments.iter().filter(|c| c.page == WHOLE_BOOK) {
            let path = format!("comments/{}.json", c.id);
            if let Some(entry) = c.frame.as_ref().filter(|id| !book.entries.iter().any(|e| e.id == **id)) {
                self.bad(&path, None, format!("the entry \"{entry}\" is not in the book"));
            }
            self.named.insert(path);
        }
    }

    fn form(&mut self) {
        let told: HashSet<String> = self.out.iter().filter(|f| f.bad).map(|f| f.path.clone()).collect();
        for (path, size) in &self.listing.files {
            if path.starts_with("pictures/") && *size > MOST_PICTURE {
                self.bad(path, None, format!("{} KB. A picture has at most 2 MB", size / 1024));
            }
            if !has_form(path) || *size > MOST_TEXT {
                continue;
            }
            let Ok(bytes) = std::fs::read(self.folder.join(path)) else { continue };
            match files::written(path, &bytes) {
                Ok(written) if digest(&written) == digest(&bytes) => {}
                Ok(_) => self.bad(path, None, "not in the written form. The command `fix` puts it right"),
                // What is wrong with it was said better already.
                Err(_) if told.contains(path) => {}
                Err(e) => self.bad(path, None, e.message),
            }
        }
    }

    fn unnamed(&mut self) {
        let book = self.book;
        let unread: Vec<String> = (book.trouble.iter())
            .filter_map(|t| t.path.strip_prefix(FOLDER)?.strip_prefix('/'))
            .map(|path| path.trim_end_matches("page.json").to_owned())
            .collect();
        for path in self.listing.files.keys() {
            // Nobody knows what an unreadable page names.
            let known = self.named.contains(path) || unread.iter().any(|u| path.starts_with(u.as_str()));
            if !known {
                let what = match path.split('/').next() {
                    Some("styles") => format!("{ORDER} does not name this sheet"),
                    Some(shelf) if [DesignShelf::Built, DesignShelf::Next].map(shelf_folder).contains(&shelf) => {
                        "no page.json names this file".to_owned()
                    }
                    _ => "nothing in the book names this file".to_owned(),
                };
                self.bad(path, None, what);
            }
        }
    }

    fn private(&mut self, words: &[String]) {
        const TEXT: [&str; 6] = [".html", ".json", ".css", ".txt", ".svg", ".md"];
        let samples = &self.book.samples;
        for path in self.listing.files.keys() {
            for (_, kind) in private::scan(path, samples, words) {
                self.bad(path, None, format!("{} in the file's name", kind.text()));
            }
            if !TEXT.iter().any(|end| path.ends_with(end)) {
                continue;
            }
            let Some(text) = self.text(path) else { continue };
            for (line, kind) in private::scan(&text, samples, words) {
                self.bad(path, line, kind.text());
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Reading markup and styles by line. The parser that builds a tree does not keep lines.

static URL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)url\(([^)]*)\)").expect("a fixed pattern"));
static COLOUR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color)\(").expect("a fixed pattern")
});

struct Tag {
    line: u32,
    name: String,
    attributes: Vec<(String, String)>,
}

impl Tag {
    fn get(&self, name: &str) -> Option<&str> {
        self.attributes.iter().find(|(n, _)| n == name).map(|(_, value)| value.as_str())
    }
}

/// The tags of a drawing and the content of its `<style>`, each with its line.
struct Markup {
    tags: Vec<Tag>,
    styles: Vec<(u32, String)>,
}

impl Markup {
    fn of(html: &str) -> Self {
        let mut reader = TagReader { html, at: 0, counted: 0, line: 1 };
        let (mut tags, mut styles) = (Vec::new(), Vec::new());
        while let Some(tag) = reader.next_tag() {
            // Their content is no markup.
            if matches!(tag.name.as_str(), "style" | "script" | "textarea" | "title") {
                let line = reader.line_here();
                let content = reader.until_end_of(&tag.name);
                if tag.name == "style" {
                    styles.push((line, content.to_owned()));
                }
            }
            tags.push(tag);
        }
        Self { tags, styles }
    }

    fn classes(&self) -> impl Iterator<Item = (u32, &str)> {
        self.tags.iter().flat_map(|tag| {
            tag.get("class").unwrap_or_default().split_ascii_whitespace().map(move |class| (tag.line, class))
        })
    }
}

struct TagReader<'a> {
    html: &'a str,
    at: usize,
    /// Up to where `line` is counted.
    counted: usize,
    line: u32,
}

impl<'a> TagReader<'a> {
    fn left(&self) -> &'a str {
        &self.html[self.at..]
    }

    fn line_here(&mut self) -> u32 {
        self.line += self.html[self.counted..self.at].bytes().filter(|b| *b == b'\n').count() as u32;
        self.counted = self.at;
        self.line
    }

    /// Goes to the next character that is one of `ends`, and answers what was before it.
    fn until(&mut self, ends: impl Fn(char) -> bool) -> &'a str {
        let left = self.left();
        let length = left.find(ends).unwrap_or(left.len());
        self.at += length;
        &left[..length]
    }

    fn next_tag(&mut self) -> Option<Tag> {
        loop {
            self.until(|c| c == '<');
            let left = self.left();
            if left.is_empty() {
                return None;
            }
            if left.starts_with("<!--") {
                self.at += left.find("-->").map_or(left.len(), |end| end + 3);
            } else if left[1..].starts_with(|c: char| c.is_ascii_alphabetic()) {
                break;
            } else {
                self.at += 1;
            }
        }
        let line = self.line_here();
        self.at += 1;
        let name = self.until(|c| c.is_whitespace() || c == '/' || c == '>').to_ascii_lowercase();
        let mut attributes = Vec::new();
        loop {
            self.until(|c| !c.is_whitespace() && c != '/');
            match self.left().chars().next() {
                None => break,
                Some('>') => {
                    self.at += 1;
                    break;
                }
                Some(_) => attributes.push(self.attribute()),
            }
        }
        Some(Tag { line, name, attributes })
    }

    fn attribute(&mut self) -> (String, String) {
        let start = self.at;
        // A name may begin with "=", or this would stand still.
        self.at += self.left().chars().next().map_or(0, char::len_utf8);
        self.until(|c| c.is_whitespace() || matches!(c, '=' | '/' | '>'));
        let name = self.html[start..self.at].to_ascii_lowercase();
        let after = self.left().trim_start();
        let Some(value) = after.strip_prefix('=') else { return (name, String::new()) };
        let value = value.trim_start();
        self.at = self.html.len() - value.len();
        let value = match value.chars().next() {
            Some(quote @ ('"' | '\'')) => {
                self.at += 1;
                let value = self.until(|c| c == quote);
                self.at = (self.at + 1).min(self.html.len());
                value
            }
            _ => self.until(|c| c.is_whitespace() || c == '>'),
        };
        (name, plain_text(value))
    }

    fn until_end_of(&mut self, name: &str) -> &'a str {
        let left = self.left();
        let end = left.to_ascii_lowercase().find(&format!("</{name}")).unwrap_or(left.len());
        self.at += end;
        &left[..end]
    }
}

fn plain_text(value: &str) -> String {
    if !value.contains('&') {
        return value.to_owned();
    }
    let quotes = value.replace("&quot;", "\"").replace("&#34;", "\"").replace("&apos;", "'").replace("&#39;", "'");
    quotes.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

/// The classes a stylesheet has a rule for.
fn ruled(css: &str) -> BTreeSet<String> {
    let mut classes = BTreeSet::new();
    let mut left = css;
    while let Some(at) = left.find(['.', '/', '"', '\'']) {
        let found = left.as_bytes()[at];
        left = &left[at + 1..];
        match found {
            b'.' => {
                let mut class = String::new();
                let mut chars = left.chars();
                while let Some(c) = chars.next() {
                    match c {
                        '\\' => class.extend(escaped(&mut chars)),
                        '-' | '_' => class.push(c),
                        c if c.is_alphabetic() || !class.is_empty() && c.is_alphanumeric() => class.push(c),
                        _ => break,
                    }
                }
                if !class.is_empty() {
                    classes.insert(class);
                }
            }
            b'/' => {
                if let Some(comment) = left.strip_prefix('*') {
                    left = comment.find("*/").map_or("", |end| &comment[end + 2..]);
                }
            }
            quote => {
                // An unclosed quote ends with its line.
                let end = left.find([char::from(quote), '\n']).map_or(left.len(), |end| end + 1);
                left = &left[end..];
            }
        }
    }
    classes
}

/// The character an escape in a name stands for: itself, or the one with this number, `\\31 `.
fn escaped(chars: &mut std::str::Chars<'_>) -> Option<char> {
    let rest = chars.as_str();
    let digits = rest.bytes().take(6).take_while(u8::is_ascii_hexdigit).count();
    if digits == 0 {
        return chars.next();
    }
    let after = &rest[digits..];
    *chars = after.strip_prefix(' ').unwrap_or(after).chars();
    u32::from_str_radix(&rest[..digits], 16).ok().and_then(char::from_u32)
}

/// The name that was probably meant: at most two letters away.
fn nearest<'a>(wanted: &str, names: impl Iterator<Item = &'a String>) -> Option<&'a str> {
    let near = names.map(|name| (distance(wanted, name), name.as_str())).filter(|(far, _)| *far <= 2);
    near.min().filter(|(far, _)| *far < wanted.chars().count()).map(|(_, name)| name)
}

/// How many letters to add, drop or change to get from one word to the other, whatever their case.
fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.to_lowercase().chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.to_lowercase().chars().enumerate() {
        let mut before = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let change = before + usize::from(x != *y);
            before = row[j + 1];
            row[j + 1] = change.min(row[j] + 1).min(before + 1);
        }
    }
    row[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tags_keep_their_lines() {
        let html = "<!-- <b> -->\n<div class=\"a__b\n c\" style=\"background:url(&quot;x&quot;)\">\n  1 < 2\n  <img src=x.png alt='>' hidden/>\n  <style>\n.a > b { }\n</style>\n<p =odd></div>";
        let markup = Markup::of(html);
        let tags: Vec<(u32, &str)> = markup.tags.iter().map(|t| (t.line, t.name.as_str())).collect();
        assert_eq!(tags, [(2, "div"), (5, "img"), (6, "style"), (9, "p")]);
        assert_eq!(markup.classes().collect::<Vec<_>>(), [(2, "a__b"), (2, "c")]);
        assert_eq!(markup.tags[0].get("style"), Some("background:url(\"x\")"));
        assert_eq!((markup.tags[1].get("src"), markup.tags[1].get("alt")), (Some("x.png"), Some(">")));
        assert_eq!(markup.styles, [(6, "\n.a > b { }\n".to_owned())]);
    }

    #[test]
    fn a_tag_that_never_ends_is_read_to_the_end() {
        for html in ["<", "<div", "<div class", "<div class=", "<div class=\"a", "<!--", "<style>.a{", "<é>"] {
            Markup::of(html);
        }
    }

    #[test]
    fn classes_with_rules_are_found() {
        let css = "/* .no */ .a__b:hover, div.c > .d\\:e { margin: 0.5em; content: \".no\" }\n@media print { .f-1 {} .\\32 xl\\:p-1\\.5 {} }";
        assert_eq!(ruled(css).into_iter().collect::<Vec<_>>(), ["2xl:p-1.5", "a__b", "c", "d:e", "f-1"]);
    }

    #[test]
    fn the_nearest_name_is_offered() {
        let names = ["board".to_owned(), "Button".to_owned()];
        assert_eq!(nearest("bord", names.iter()), Some("board"));
        assert_eq!(nearest("button", names.iter()), Some("Button"));
        assert_eq!(nearest("settings", names.iter()), None);
        assert_eq!(nearest("x", names.iter()), None);
    }
}
