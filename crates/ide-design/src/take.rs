//! Takes raw pages from the capture or the converter into the book.
//!
//! They hand over a folder: `drop.json` and the files it names. Everything is brought into the book's
//! form here, and only what differs is written, so a second run right after the first changes no file.
//! This is the one door into the book for what a machine drew, so it is also where private words are
//! looked for: a built state or a proposed page with one stays outside, the others go in.

use crate::check::Finding;
use crate::compose::{MOST_PICTURE, icons_in, icons_of};
use crate::css::{self, EARLIER, Item, Sheets};
use crate::files::{self, Read, page_folder, state_file};
use crate::foundations::is_foundation;
use crate::markup::{self, Element};
use crate::model::*;
use crate::names::{Spot, free, is_id, slug};
use crate::{FOLDER, MOST_DRAWING, WHOLE_BOOK, digest, private, screens, used_classes};
use ide_core::{IdeError, IdeResult};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};

const BETWEEN_FRAMES: f64 = 80.0;
const BETWEEN_ROWS: f64 = 160.0;
const EARLIER_HEAD: &str =
    "/* Rules the product no longer has and Coming Next still uses. The capture keeps them. */\n";

/// `drop.json`.
#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Drop {
    /// Every screen is in it: what is not here is gone.
    full: bool,
    pages: Vec<DropPage>,
    frames: Vec<DropFrame>,
    /// In the order the product loads them.
    sheets: Vec<DropFile>,
    icons: Vec<DropFile>,
    pictures: Vec<DropFile>,
    fonts: Vec<DropFile>,
    entries: Vec<DropEntry>,
    /// Screens that could not be drawn this time, `page/frame`. They keep their old drawings.
    failed: Vec<String>,
    /// The command that writes the built side, for `book.json`.
    capture: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DropPage {
    id: String,
    title: String,
    #[serde(default)]
    group: Option<DropGroup>,
    #[serde(default)]
    own_styles: bool,
    #[serde(default)]
    rows: Vec<DesignRow>,
    /// The file of the page's own styles. Coming Next only.
    #[serde(default)]
    css: Option<String>,
    /// What the person is to choose. Coming Next only. The frames say which option they draw.
    #[serde(default)]
    choice: Option<DropChoice>,
}

// What is missing here refuses its page and not the whole drop.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct DropChoice {
    question: String,
    options: Vec<DropOption>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct DropOption {
    letter: String,
    title: String,
    tradeoff: String,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum DropGroup {
    Title(String),
    Whole { id: String, title: String },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DropFrame {
    /// `page/frame`
    id: String,
    title: String,
    caption: Option<String>,
    row: Option<String>,
    width: f64,
    height: f64,
    option: Option<String>,
    entry: Option<String>,
    becomes: Option<String>,
    states: Vec<DropState>,
}

#[derive(Debug, Deserialize)]
struct DropState {
    id: String,
    title: String,
    width: Option<f64>,
    height: Option<f64>,
    file: String,
}

#[derive(Debug, Deserialize)]
struct DropFile {
    name: String,
    #[serde(default)]
    source: Option<String>,
    file: String,
}

#[derive(Debug, Deserialize)]
struct DropEntry {
    id: String,
    kind: DesignKind,
    name: String,
    state: Option<DesignState>,
    value: Option<String>,
    frame: Option<String>,
    #[serde(default)]
    uses: Vec<String>,
    width: Option<u32>,
    path: Option<String>,
}

/// What [`take`] did.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Taken {
    pub frames: usize,
    pub states: usize,
    /// Drawings by their spot.
    pub new: Vec<String>,
    pub changed: Vec<String>,
    pub gone: Vec<String>,
    /// What did not go into the book, and why. The path is that of the file in the drop.
    pub refused: Vec<Finding>,
    /// The ten largest drawings and their bytes.
    pub largest: Vec<(String, usize)>,
    /// Paths in the book that were written or removed.
    pub written: Vec<String>,
    /// A list of private words was looked for, not only the patterns.
    pub listed: bool,
}

impl Taken {
    /// What the command line says.
    pub fn told(&self) -> String {
        let mut out = format!(
            "{} frames, {} states: {} new, {} changed, {} gone. {} files written.\n",
            self.frames,
            self.states,
            self.new.len(),
            self.changed.len(),
            self.gone.len(),
            self.written.len()
        );
        for (what, spots) in [("new", &self.new), ("changed", &self.changed), ("gone", &self.gone)] {
            for spot in spots.iter().take(40) {
                out.push_str(&format!("  {what} {spot}\n"));
            }
            if spots.len() > 40 {
                out.push_str(&format!("  … {} more {what}\n", spots.len() - 40));
            }
        }
        if !self.largest.is_empty() {
            let largest: Vec<String> =
                self.largest.iter().map(|(spot, size)| format!("{spot} {} KB", size.div_ceil(1024))).collect();
            out.push_str(&format!("Largest: {}\n", largest.join(", ")));
        }
        for finding in &self.refused {
            out.push_str(&format!("Not taken: {finding}\n"));
        }
        if !self.listed {
            out.push_str(&format!("No private list ({}): only the patterns were looked for.\n", private::LIST));
        }
        out
    }
}

/// Takes the drop into a shelf of the project's book. `only`: these frames (`page/frame`) or pages.
pub fn take(root: &Path, drop: &Path, shelf: DesignShelf, only: Option<&[String]>) -> IdeResult<Taken> {
    let words = private::listed()?;
    let folder = std::fs::canonicalize(drop).map_err(files::io(drop))?;
    let file = folder.join("drop.json");
    let text = std::fs::read(&file).map_err(files::io(&file))?;
    let mut drop: Drop =
        serde_json::from_slice(&text).map_err(|e| IdeError::invalid(format!("drop.json can't be read: {e}")))?;
    drop.full &= only.is_none();
    if let Some(only) = only {
        let known = |o: &str| drop.frames.iter().any(|f| f.id == o || page_of(&f.id) == o);
        if let Some(unknown) = only.iter().find(|o| !known(o)) {
            return Err(IdeError::not_found(format!("drop.json has no frame or page {unknown}")));
        }
        let wanted = |id: &str| only.iter().any(|o| o == id || id.split('/').next() == Some(o.as_str()));
        drop.frames.retain(|f| wanted(&f.id));
        let pages: BTreeSet<String> = drop.frames.iter().map(|f| page_of(&f.id).to_owned()).collect();
        drop.pages.retain(|p| pages.contains(&p.id));
        drop.entries.retain(|e| e.frame.as_deref().is_none_or(wanted));
    }
    let before = files::read(root)?.unwrap_or(Read { book: DesignBook::default(), digests: BTreeMap::new() });
    let mut taking = Taking {
        root,
        folder,
        shelf,
        book: before.book.clone(),
        before,
        taken: Taken { listed: words.is_some(), ..Taken::default() },
        words: words.unwrap_or_default(),
        pictures: HashMap::new(),
        picture_bytes: BTreeMap::new(),
        fonts: BTreeSet::new(),
        icons: BTreeMap::new(),
        known_icons: BTreeSet::new(),
        put: BTreeMap::new(),
        gone: BTreeSet::new(),
        kept: BTreeSet::new(),
    };
    taking.pictures(&drop)?;
    if shelf == DesignShelf::Built {
        taking.fonts(&drop)?;
    }
    taking.read_icons(&drop)?;
    taking.pages(&drop)?;
    if shelf == DesignShelf::Built {
        // After the pages: what stays in the book keeps the styles and icons it names.
        taking.sheets(&drop)?;
        taking.icons(&drop)?;
        taking.entries(&drop)?;
        if drop.capture.is_some() {
            taking.book.capture.clone_from(&drop.capture);
            // It is that command that draws, unless the book says who does.
            if !taking.book.built_said {
                taking.book.built_by = DesignBuiltBy::usual(taking.book.capture.as_deref());
            }
        }
    }
    taking.write(drop.full)
}

fn page_of(id: &str) -> &str {
    id.split('/').next().unwrap_or_default()
}

struct Taking<'a> {
    root: &'a Path,
    folder: PathBuf,
    shelf: DesignShelf,
    before: Read,
    /// As it will be.
    book: DesignBook,
    taken: Taken,
    words: Vec<String>,
    /// The name in the drop and the one in the book.
    pictures: HashMap<String, String>,
    picture_bytes: BTreeMap<String, Vec<u8>>,
    fonts: BTreeSet<String>,
    /// Those of the drop.
    icons: BTreeMap<String, Element>,
    /// Icons a drawing may name without its shapes.
    known_icons: BTreeSet<String>,
    /// Path in the book and content.
    put: BTreeMap<String, Vec<u8>>,
    gone: BTreeSet<String>,
    /// Built pages that stay although they are not taken: they were refused.
    kept: BTreeSet<String>,
}

impl Taking<'_> {
    fn bytes(&self, name: &str) -> IdeResult<Vec<u8>> {
        // The folder may be anywhere; what it names is in it.
        let path = std::fs::canonicalize(self.folder.join(name)).map_err(|e| not_there(name, &e))?;
        if !path.starts_with(&self.folder) {
            return Err(IdeError::invalid(format!("drop.json names a file outside its folder: {name}")));
        }
        std::fs::read(&path).map_err(|e| not_there(name, &e))
    }

    fn text(&self, name: &str) -> IdeResult<String> {
        String::from_utf8(self.bytes(name)?).map_err(|_| IdeError::invalid(format!("{name} is not UTF-8 text")))
    }

    fn old(&self, path: &str) -> Option<String> {
        std::fs::read_to_string(self.root.join(FOLDER).join(path)).ok()
    }

    /// Whether nothing in the book that could name something else is unread. The list of screens names nothing.
    fn is_all_read(&self) -> bool {
        let list = format!("{FOLDER}/{}", screens::LIST);
        self.before.book.trouble.iter().all(|t| t.path.starts_with(&list))
    }

    fn refuse(&mut self, path: &str, line: Option<u32>, text: impl Into<String>) {
        self.taken.refused.push(Finding { path: path.to_owned(), line, bad: true, text: text.into() });
    }

    /// Refuses `path` when its text holds something private, and says so.
    fn is_private(&mut self, path: &str, text: &str) -> bool {
        let found = private::scan(text, &self.before.book.samples, &self.words);
        for (line, kind) in &found {
            self.refuse(path, Some(*line), kind.text());
        }
        !found.is_empty()
    }

    // Shared files

    fn pictures(&mut self, drop: &Drop) -> IdeResult<()> {
        for picture in &drop.pictures {
            let bytes = self.bytes(&picture.file)?;
            let Some(kind) = kind_of(&bytes) else {
                self.refuse(&picture.file, None, "no picture the book can hold: png, jpg, webp, gif or svg");
                continue;
            };
            if bytes.len() as u64 > MOST_PICTURE {
                self.refuse(&picture.file, None, format!("{} KB. A picture has at most 2 MB", bytes.len() / 1024));
                continue;
            }
            if kind == "svg" && self.is_private(&picture.file, &String::from_utf8_lossy(&bytes)) {
                continue;
            }
            let name = format!("{}.{kind}", digest(&bytes));
            self.pictures.insert(picture.name.clone(), name.clone());
            self.picture_bytes.insert(name, bytes);
        }
        Ok(())
    }

    /// The address in the book for one that names a picture of the drop.
    fn address(&self, address: &str) -> Option<String> {
        let name = address.strip_prefix("book:pictures/").unwrap_or(address);
        self.pictures.get(name).map(|name| format!("book:pictures/{name}"))
    }

    fn with_pictures(&self, css: &str) -> String {
        css::map_addresses(css, |address| self.address(address))
    }

    fn fonts(&mut self, drop: &Drop) -> IdeResult<()> {
        for font in &drop.fonts {
            if !css::is_font(&font.name) {
                self.refuse(&font.file, None, "a font's file is called <name>.woff2");
                continue;
            }
            self.fonts.insert(font.name.clone());
            let bytes = self.bytes(&font.file)?;
            self.put.insert(format!("fonts/{}", font.name), bytes);
        }
        Ok(())
    }

    fn sheets(&mut self, drop: &Drop) -> IdeResult<()> {
        if drop.sheets.is_empty() {
            return Ok(());
        }
        let old_order: Vec<String> =
            self.old("styles/order.txt").unwrap_or_default().lines().map(str::to_owned).collect();
        let mut old: BTreeMap<String, String> = BTreeMap::new();
        for name in old_order.iter().filter(|name| css::is_sheet(name)) {
            old.extend(self.old(&format!("styles/{name}.css")).map(|text| (name.clone(), text)));
        }
        let mut new: BTreeMap<String, String> = BTreeMap::new();
        for sheet in &drop.sheets {
            match self.sheet(sheet, old.get(&sheet.name).filter(|_| !drop.full))? {
                Some(text) => {
                    new.insert(sheet.name.clone(), text);
                }
                // Refused: the one the book has stays.
                None => new.extend(old.get(&sheet.name).map(|text| (sheet.name.clone(), text.clone()))),
            }
        }
        let named: Vec<Item> = drop.sheets.iter().map(|sheet| Item::Line(sheet.name.clone())).collect();
        let order = if drop.full {
            named
        } else {
            for (name, text) in old.iter().filter(|(name, _)| name.as_str() != EARLIER) {
                new.entry(name.clone()).or_insert_with(|| text.clone());
            }
            let old: Vec<Item> = old_order.iter().map(|name| Item::Line(name.clone())).collect();
            css::merged(&old, named)
        };
        let mut order: Vec<String> = order
            .into_iter()
            .filter_map(|item| match item {
                Item::Line(name) if name != EARLIER && new.contains_key(&name) => Some(name),
                _ => None,
            })
            .collect();
        let mut seen = BTreeSet::new();
        order.retain(|name| seen.insert(name.clone()));

        let was = Sheets::of(old_order.iter().filter_map(|name| Some((name.as_str(), old.get(name)?.as_str()))));
        let now = Sheets::of(order.iter().map(|name| (name.as_str(), new[name].as_str())));
        let earlier = self.earlier(&was, &now, old.get(EARLIER).filter(|_| !drop.full));
        if earlier.is_empty() {
            if old.contains_key(EARLIER) {
                self.gone.insert(format!("styles/{EARLIER}.css"));
            }
        } else {
            order.push(EARLIER.to_owned());
            new.insert(EARLIER.to_owned(), format!("{EARLIER_HEAD}{}", css::written(&earlier)));
        }
        for name in old.keys().filter(|name| !new.contains_key(*name)) {
            self.gone.insert(format!("styles/{name}.css"));
        }
        for (name, text) in new {
            self.put.insert(format!("styles/{name}.css"), text.into_bytes());
        }
        self.put.insert("styles/order.txt".into(), (order.join("\n") + "\n").into_bytes());
        Ok(())
    }

    /// One sheet in the book's form; with `old`, what this run did not see of it stays.
    fn sheet(&mut self, sheet: &DropFile, old: Option<&String>) -> IdeResult<Option<String>> {
        if !css::is_sheet(&sheet.name) || matches!(sheet.name.as_str(), EARLIER | "order") {
            self.refuse(&sheet.file, None, format!("\"{}\" can't be the name of a sheet", sheet.name));
            return Ok(None);
        }
        let text = self.text(&sheet.file)?;
        if self.is_private(&sheet.file, &text) {
            return Ok(None);
        }
        let text = css::map_addresses(&text, |address| {
            let last = address.split(['?', '#']).next().and_then(|a| a.rsplit('/').next()).unwrap_or_default();
            if self.fonts.contains(last) { Some(format!("book:fonts/{last}")) } else { self.address(address) }
        });
        let mut items = match css::parse(&text) {
            Ok(items) => items,
            Err(e) => {
                self.refuse(&sheet.file, None, e.message);
                return Ok(None);
            }
        };
        css::without_foreign_fonts(&mut items);
        css::with_shown(&mut items);
        if let Some(address) = css::outside(&css::written(&items)) {
            self.refuse(&sheet.file, None, format!("it loads {address} from outside the book"));
            return Ok(None);
        }
        if let Some(old) = old.and_then(|old| css::parse(old).ok()) {
            items = css::merged(&old, items);
        }
        let source = sheet.source.as_deref().map(|s| s.replace("*/", "")).filter(|s| !s.trim().is_empty());
        let head = source.map(|source| format!("/* {} */\n", source.trim())).unwrap_or_default();
        Ok(Some(format!("{head}{}", css::written(&items))))
    }

    /// Rules and tokens the product had until now, and that a drawing which stays needs to look as it was
    /// drawn. `whole`: the sheet of a run that may take nothing away.
    fn earlier(&self, was: &Sheets, now: &Sheets, whole: Option<&String>) -> Vec<Item> {
        let (mut used, mut tokens) = (BTreeSet::new(), BTreeSet::new());
        for (path, text) in self.staying(true) {
            tokens.extend(css::tokens_in(&text));
            if path.ends_with(".html") {
                used.extend(used_classes(&text));
            }
        }
        if let Some(whole) = whole {
            let whole = Sheets::of(std::iter::once((EARLIER, whole.as_str())));
            used.extend(whole.classes().cloned());
            tokens.extend(whole.tokens().iter().cloned());
        }
        let gone: BTreeSet<String> =
            used.iter().filter(|class| was.knows(class) && !now.knows(class)).cloned().collect();
        let mut items = was.kept_for(&gone, &used);
        tokens.extend(css::tokens_in(&css::written(&items)));

        let mut lines = BTreeMap::new();
        let mut left: Vec<String> = tokens.into_iter().collect();
        while let Some(name) = left.pop() {
            if now.has_token(&name) || lines.contains_key(&name) {
                continue;
            }
            if let Some(value) = was.token(&name) {
                left.extend(css::tokens_in(value));
                lines.insert(name.clone(), format!("{name}: {value}"));
            }
        }
        if !lines.is_empty() {
            let lines = lines.into_values().map(Item::Line).collect();
            items.insert(0, Item::Block(css::Block { head: ":root".into(), items: lines }));
        }
        items
    }

    /// The drawings and pages' styles of the book that this run neither writes nor takes away: Coming
    /// Next, and what is built and was refused or could not be drawn. With `shared`, only those that use
    /// the product's sheets.
    fn staying(&self, shared: bool) -> Vec<(&str, String)> {
        let own: BTreeSet<String> =
            self.book.pages.iter().filter(|p| p.own_styles).map(|p| page_folder(p.shelf, &p.id) + "/").collect();
        let paths = self.before.digests.keys().filter(|path| {
            let drawn = path.ends_with(".html") && (path.starts_with("built/") || path.starts_with("next/"));
            (drawn || path.ends_with("/page.css"))
                && !self.put.contains_key(*path)
                && !self.gone.contains(*path)
                && !(shared && own.iter().any(|folder| path.starts_with(folder)))
        });
        paths.filter_map(|path| Some((path.as_str(), self.old(path)?))).collect()
    }

    fn read_icons(&mut self, drop: &Drop) -> IdeResult<()> {
        self.known_icons = icons_of(&self.old("icons.html").unwrap_or_default()).into_keys().collect();
        for icon in &drop.icons {
            let text = self.text(&icon.file)?;
            if self.is_private(&icon.file, &text) {
                continue;
            }
            match markup::parse(&text) {
                Ok(mut el) if el.tag == "svg" && !icon.name.trim().is_empty() => {
                    for name in ["class", "id", "width", "height", "role", "focusable", "aria-hidden"] {
                        el.set_attr(name, None);
                    }
                    el.set_attr("data-icon", Some(&icon.name));
                    self.known_icons.insert(icon.name.clone());
                    self.icons.insert(icon.name.clone(), el);
                }
                Ok(_) => self.refuse(&icon.file, None, "an icon is one <svg> with a name"),
                Err(e) => self.refuse(&icon.file, None, e.message),
            }
        }
        Ok(())
    }

    fn icons(&mut self, drop: &Drop) -> IdeResult<()> {
        if drop.icons.is_empty() {
            return Ok(());
        }
        let mut icons = icons_of(&self.old("icons.html").unwrap_or_default());
        if drop.full {
            // An icon goes when no drawing names it. One that was refused keeps what the book has.
            let mut used: BTreeSet<String> = drop.icons.iter().map(|icon| icon.name.clone()).collect();
            for (_, html) in self.staying(false).iter().filter(|(path, _)| path.ends_with(".html")) {
                if let Ok(root) = markup::parse(html) {
                    icons_in(&root, &mut used);
                }
            }
            for (path, content) in self.put.iter().filter(|(path, _)| path.ends_with(".html")) {
                let html = std::str::from_utf8(content).unwrap_or_default();
                match markup::parse(html) {
                    Ok(root) => icons_in(&root, &mut used),
                    Err(e) => return Err(IdeError::internal(format!("{path}: {}", e.message))),
                }
            }
            icons.retain(|name, _| used.contains(name));
        }
        icons.extend(std::mem::take(&mut self.icons));
        let lines: String = icons.values().map(|icon| markup::line(icon) + "\n").collect();
        self.put.insert("icons.html".into(), lines.into_bytes());
        Ok(())
    }

    fn entries(&mut self, drop: &Drop) -> IdeResult<()> {
        let mut seen = BTreeSet::new();
        for entry in &drop.entries {
            let place = format!("drop.json, entry {}", entry.id);
            let said = [Some(&entry.name), entry.value.as_ref(), entry.path.as_ref()];
            let said = said.into_iter().flatten().map(String::as_str).chain(entry.uses.iter().map(String::as_str));
            seen.insert(entry.id.clone());
            if self.is_private(&place, &said.collect::<Vec<_>>().join("\n")) {
                continue;
            }
            if !is_id(&entry.id) {
                self.refuse(&place, None, "an entry's id has only a to z, 0 to 9 and \"-\"");
                continue;
            }
            let there = self.book.entries.iter().position(|e| e.id == entry.id);
            if there.is_some_and(|at| !self.book.entries[at].captured) {
                self.refuse(&place, None, "somebody made an entry of this name. Rename one of the two");
                continue;
            }
            let path = entry.path.as_ref().map(|path| self.address(path).unwrap_or_else(|| path.clone()));
            let new = DesignEntry {
                id: entry.id.clone(),
                kind: entry.kind,
                name: entry.name.clone(),
                state: entry.state.unwrap_or(DesignState::InUse),
                value: entry.value.clone(),
                // The page it is drawn on may have been refused.
                frame: entry.frame.clone().filter(|id| self.book.frames.iter().any(|f| f.id == *id)),
                uses: entry.uses.clone(),
                width: entry.width,
                path,
                captured: true,
                versions: there.map(|at| self.book.entries[at].versions.clone()).unwrap_or_default(),
            };
            match there {
                Some(at) => self.book.entries[at] = new,
                None => self.book.entries.push(new),
            }
        }
        if drop.full {
            self.retire(drop, &seen);
        }
        // An entry that was refused, or that is gone. What can't be read may still have it.
        if self.is_all_read() {
            let entries: BTreeSet<&str> = self.book.entries.iter().map(|e| e.id.as_str()).collect();
            let built: BTreeSet<&str> =
                self.book.pages.iter().filter(|p| p.shelf == DesignShelf::Built).map(|p| p.id.as_str()).collect();
            for f in self.book.frames.iter_mut().filter(|f| built.contains(f.page.as_str())) {
                f.entry = f.entry.take().filter(|entry| entries.contains(entry.as_str()));
            }
        }
        Ok(())
    }

    /// Entries of the capture that the product no longer has. One that somebody still names stays, retired.
    fn retire(&mut self, drop: &Drop, seen: &BTreeSet<String>) {
        let mut named: BTreeSet<String> = BTreeSet::new();
        named.extend(self.book.comments.iter().filter(|c| c.page == WHOLE_BOOK).filter_map(|c| c.frame.clone()));
        let next = |f: &&DesignFrame| self.book.pages.iter().any(|p| p.id == f.page && p.shelf == DesignShelf::Next);
        named.extend(self.book.frames.iter().filter(next).filter_map(|f| f.entry.clone()));
        named.extend(self.book.entries.iter().filter(|e| !e.captured).flat_map(|e| e.uses.iter().cloned()));

        let frames: BTreeSet<&str> = self.book.frames.iter().map(|f| f.id.as_str()).collect();
        // They are read from the code (`foundations`), unless the project's own capture brings them.
        let brings_foundations = drop.entries.iter().any(|e| is_foundation(e.kind));
        let kept = &self.kept;
        self.book.entries.retain_mut(|e| {
            if !e.captured || seen.contains(&e.id) {
                return true;
            }
            if !brings_foundations && e.frame.is_none() && is_foundation(e.kind) {
                return true;
            }
            if e.frame.as_ref().is_some_and(|f| drop.failed.contains(f) || kept.contains(page_of(f))) {
                return true;
            }
            e.state = DesignState::Retired;
            e.frame = e.frame.take().filter(|f| frames.contains(f.as_str()));
            named.contains(&e.id)
        });
    }

    // Pages

    fn pages(&mut self, drop: &Drop) -> IdeResult<()> {
        let mut places: HashMap<Option<String>, f64> = HashMap::new();
        for page in &drop.pages {
            let frames: Vec<&DropFrame> = drop.frames.iter().filter(|f| page_of(&f.id) == page.id).collect();
            if frames.is_empty() {
                continue;
            }
            let taken = self.page(drop, page, &frames)?;
            let at = self.book.pages.iter().position(|p| p.id == page.id && p.shelf == self.shelf);
            if !taken {
                self.kept.insert(page.id.clone());
            }
            if let Some(at) = at.filter(|_| drop.full && self.shelf == DesignShelf::Built) {
                let place = places.entry(self.book.pages[at].group.clone()).or_default();
                *place += 10.0;
                self.book.pages[at].place = *place;
            }
        }
        for frame in drop.frames.iter().filter(|f| !drop.pages.iter().any(|p| p.id == page_of(&f.id))) {
            self.refuse(&frame.id, None, "drop.json has no page for this frame");
        }
        if drop.full && self.shelf == DesignShelf::Built {
            self.leave(drop);
        }
        Ok(())
    }

    /// Built pages of which no screen is left.
    fn leave(&mut self, drop: &Drop) {
        let stays = |p: &DesignPage| {
            let drawn = drop.frames.iter().any(|f| page_of(&f.id) == p.id) && drop.pages.iter().any(|d| d.id == p.id);
            p.shelf != DesignShelf::Built
                || p.problem.is_some()
                || drawn
                || self.kept.contains(&p.id)
                || drop.failed.iter().any(|f| page_of(f) == p.id)
        };
        let gone: Vec<String> = self.book.pages.iter().filter(|p| !stays(p)).map(|p| p.id.clone()).collect();
        for page in gone {
            let folder = format!("{}/", page_folder(DesignShelf::Built, &page));
            self.gone.extend(self.before.digests.keys().filter(|path| path.starts_with(&folder)).cloned());
            for f in self.book.frames.iter().filter(|f| f.page == page) {
                self.taken.gone.extend(f.states.iter().map(|s| format!("{}/{}", f.id, s.id)));
            }
            self.book.pages.retain(|p| p.id != page);
            self.book.frames.retain(|f| f.page != page);
            self.book.comments.retain(|c| c.page != page);
        }
    }

    /// Takes one page. `false`: it was refused and the book's own stays.
    fn page(&mut self, drop: &Drop, page: &DropPage, frames: &[&DropFrame]) -> IdeResult<bool> {
        let place = format!("drop.json, page {}", page.id);
        if !is_id(&page.id) || page.id == WHOLE_BOOK {
            let why = if page.id == WHOLE_BOOK {
                "\"book\" is kept for comments on the whole design book. Give the page another name"
            } else {
                "a page's id has only a to z, 0 to 9 and \"-\""
            };
            self.refuse(&place, None, why);
            return Ok(false);
        }
        let there = self.book.pages.iter().find(|p| p.id == page.id).cloned();
        if let Some(there) = &there {
            if there.shelf != self.shelf {
                self.refuse(&place, None, "the other shelf has a page of this name. Rename one of the two");
                return Ok(false);
            }
            if there.problem.is_some() {
                self.refuse(&place, None, "the book's page of this name can't be read. Fix its page.json first");
                return Ok(false);
            }
        }

        // Private words first. A proposal that has one leaves nothing in the book, not even in part. On Built
        // only that state is left out: the others are screens of their own.
        let mut raw = Vec::new();
        let mut private = self.is_private(&place, &said(page, frames));
        for state in frames.iter().flat_map(|f| &f.states) {
            let html = self.text(&state.file)?;
            let refused = self.is_private(&state.file, &html);
            private |= refused && self.shelf == DesignShelf::Next;
            raw.push((!refused).then_some(html));
        }
        let mut own = None;
        if let Some(file) = page.css.as_ref().filter(|_| self.shelf == DesignShelf::Next) {
            let text = self.text(file)?;
            private |= self.is_private(file, &text);
            match css::tidy(&self.with_pictures(&text)) {
                Ok(css) => match css::outside(&css) {
                    None => own = Some(css),
                    Some(address) => {
                        self.refuse(file, None, format!("it loads {address} from outside the book"));
                        return Ok(false);
                    }
                },
                Err(e) => {
                    self.refuse(file, None, e.message);
                    return Ok(false);
                }
            }
        }
        if private {
            return Ok(false);
        }
        let mut choice = there.as_ref().and_then(|there| there.choice.clone());
        if let Some(asked) = page.choice.as_ref().filter(|_| self.shelf == DesignShelf::Next) {
            match offered(asked, frames, there.as_ref()) {
                Ok(offered) => choice = Some(offered),
                Err(why) => {
                    self.refuse(&place, None, why);
                    return Ok(false);
                }
            }
            // Nothing can be chosen from half of the options.
            let htmls = raw.iter().flatten();
            for (state, html) in frames.iter().flat_map(|f| &f.states).zip(htmls) {
                if let Err(e) = self.drawing(html) {
                    self.refuse(
                        &state.file,
                        None,
                        format!("{} Its page offers a choice, so all of it waits", e.message),
                    );
                    return Ok(false);
                }
            }
        }

        let old: Vec<DesignFrame> = self.book.frames.iter().filter(|f| f.page == page.id).cloned().collect();
        let mut raw = raw.into_iter();
        let mut new: Vec<DesignFrame> = Vec::new();
        for frame in frames {
            let htmls: Vec<Option<String>> = raw.by_ref().take(frame.states.len()).collect();
            let before = old.iter().find(|f| f.id == frame.id);
            if let Some(frame) = self.frame(page, frame, htmls, before) {
                new.push(frame);
            }
        }
        let whole = drop.full || self.shelf == DesignShelf::Next;
        let mut all: Vec<DesignFrame> = Vec::new();
        for f in &old {
            if let Some(at) = new.iter().position(|n| n.id == f.id) {
                if !whole {
                    all.push(new.remove(at));
                }
            } else if !whole || drop.failed.contains(&f.id) || frames.iter().any(|d| d.id == f.id) {
                all.push(f.clone());
            } else {
                self.taken.gone.extend(f.states.iter().map(|s| format!("{}/{}", f.id, s.id)));
            }
        }
        // In a whole page the order is that of the drop, and what could not be drawn stands last.
        if whole {
            new.append(&mut all);
            all = new;
        } else {
            all.append(&mut new);
        }
        if all.is_empty() {
            return Ok(false);
        }

        let mut rows = page.rows.clone();
        if let Some(there) = there.as_ref().filter(|_| !whole) {
            let kept = there.rows.iter().filter(|r| !page.rows.iter().any(|n| n.id == r.id));
            rows = kept.cloned().chain(rows).collect();
            rows.sort_by_key(|r| there.rows.iter().position(|t| t.id == r.id).unwrap_or(usize::MAX));
        }
        for f in &mut all {
            f.row = f.row.take().filter(|row| rows.iter().any(|r| r.id == *row));
        }
        rows.retain(|r| all.iter().any(|f| f.row.as_ref() == Some(&r.id)));
        lay_out(&rows, &mut all);

        let group = self.group(page.group.as_ref());
        let last = self.book.pages.iter().filter(|p| p.shelf == self.shelf && p.group == group).map(|p| p.place);
        let last = last.fold(0.0, f64::max) + 10.0;
        let mut now = there.clone().unwrap_or(DesignPage { place: last, ..DesignPage::default() });
        if there.is_some_and(|there| there.group != group) {
            now.place = last;
            now.part = None;
        }
        now.id.clone_from(&page.id);
        now.shelf = self.shelf;
        now.title.clone_from(&page.title);
        now.group = group;
        now.own_styles = page.own_styles;
        now.rows = rows;
        now.choice = choice;
        self.settle_files(&now, &old, &all, own);
        match self.book.pages.iter_mut().find(|p| p.id == page.id) {
            Some(there) => *there = now,
            None => self.book.pages.push(now),
        }
        self.book
            .comments
            .retain(|c| c.page != page.id || c.frame.as_ref().is_none_or(|on| all.iter().any(|f| f.id == *on)));
        self.book.frames.retain(|f| f.page != page.id);
        self.book.frames.extend(all);
        Ok(true)
    }

    /// The files of a page that are no longer named, and its styles.
    fn settle_files(&mut self, page: &DesignPage, old: &[DesignFrame], new: &[DesignFrame], css: Option<String>) {
        let names = |frames: &[DesignFrame]| -> BTreeSet<String> {
            let states = frames.iter().flat_map(|f| f.states.iter().map(move |s| (f.name().to_owned(), s)));
            let files = states.flat_map(|(frame, s)| {
                let from = s.from.is_some().then(|| files::from_file(&page.id, &frame, &s.id));
                [Some(state_file(page.shelf, &page.id, &frame, &s.id)), from]
            });
            files.flatten().collect()
        };
        let now = names(new);
        self.gone.extend(names(old).into_iter().filter(|path| !now.contains(path)));
        let gone = old.iter().filter_map(|f| Some((f, new.iter().find(|n| n.id == f.id)?)));
        let gone = gone.flat_map(|(f, now)| {
            let left = f.states.iter().filter(|s| !now.states.iter().any(|n| n.id == s.id));
            left.map(|s| format!("{}/{}", f.id, s.id)).collect::<Vec<_>>()
        });
        self.taken.gone.extend(gone);
        if page.shelf == DesignShelf::Next {
            let path = format!("{}/page.css", page_folder(page.shelf, &page.id));
            match css.filter(|css| !css.is_empty()) {
                Some(css) => {
                    self.put.insert(path, css.into_bytes());
                }
                None if self.before.digests.contains_key(&path) => {
                    self.gone.insert(path);
                }
                None => {}
            }
        }
    }

    /// One frame with the drawings that could be taken; a state that could not keeps its old one. `None` for
    /// one that was refused already.
    fn frame(
        &mut self,
        page: &DropPage,
        frame: &DropFrame,
        htmls: Vec<Option<String>>,
        before: Option<&DesignFrame>,
    ) -> Option<DesignFrame> {
        let name = match frame.id.parse::<Spot>() {
            Ok(Spot { frame, state: None, .. }) => frame,
            _ => {
                self.refuse(&frame.id, None, "a frame is named page/frame");
                return None;
            }
        };
        let mut states: Vec<DesignFrameState> = Vec::new();
        for (state, html) in frame.states.iter().zip(htmls) {
            if !is_id(&state.id) || states.iter().any(|s| s.id == state.id) {
                self.refuse(&state.file, None, format!("\"{}\" can't be the id of a state here", state.id));
                continue;
            }
            let spot = format!("{}/{}", frame.id, state.id);
            let path = state_file(self.shelf, &page.id, &name, &state.id);
            let html = html.and_then(|html| match self.drawing(&html) {
                Ok(html) => Some(html),
                Err(e) => {
                    self.refuse(&state.file, None, e.message);
                    None
                }
            });
            let Some(html) = html else {
                states.extend(before.and_then(|f| f.states.iter().find(|s| s.id == state.id)).cloned());
                continue;
            };
            let digest = digest(&html);
            match self.before.digests.get(&path) {
                None => self.taken.new.push(spot.clone()),
                Some(was) if *was != digest => self.taken.changed.push(spot.clone()),
                Some(_) => {}
            }
            self.taken.states += 1;
            self.taken.largest.push((spot, html.len()));
            let size = |own: Option<f64>, whole: f64| own.map(f64::round).filter(|side| *side != whole.round());
            states.push(DesignFrameState {
                id: state.id.clone(),
                title: state.title.clone(),
                width: size(state.width, frame.width),
                height: size(state.height, frame.height),
                digest: Some(digest),
                bytes: html.len() as u32,
                ..DesignFrameState::default()
            });
            self.put.insert(path, html.into_bytes());
        }
        if states.is_empty() {
            return None;
        }
        self.taken.frames += 1;
        let filled = |text: &Option<String>| text.clone().filter(|t| !t.trim().is_empty());
        Some(DesignFrame {
            id: frame.id.clone(),
            page: page.id.clone(),
            title: frame.title.clone(),
            caption: filled(&frame.caption),
            row: filled(&frame.row),
            width: frame.width.round(),
            height: frame.height.round(),
            option: filled(&frame.option),
            entry: filled(&frame.entry),
            becomes: filled(&frame.becomes).filter(|_| self.shelf == DesignShelf::Next),
            states,
            ..DesignFrame::default()
        })
    }

    /// A raw drawing in the book's form, its pictures and icons by name.
    fn drawing(&self, html: &str) -> IdeResult<String> {
        fn settle(el: &mut Element, taking: &Taking<'_>) {
            for (_, value) in &mut el.attrs {
                if let Some(name) = taking.address(value) {
                    *value = name;
                } else if value.contains("url(") {
                    *value = taking.with_pictures(value);
                }
            }
            if el.tag == "svg" && el.attr("data-icon").is_some_and(|name| taking.known_icons.contains(name)) {
                el.children.clear();
            }
            for child in &mut el.children {
                match child {
                    markup::Node::Element(child) => settle(child, taking),
                    markup::Node::Text(text) if el.tag == "style" => *text = taking.with_pictures(text),
                    markup::Node::Text(_) => {}
                }
            }
        }
        // The names of the drop are no addresses the book allows, so they are changed before it looks.
        let nodes = markup::nodes(html, &[])?;
        let html: String = nodes
            .into_iter()
            .map(|node| match node {
                markup::Node::Element(mut el) => {
                    settle(&mut el, self);
                    markup::raw(&el)
                }
                markup::Node::Text(text) => markup::collapse(&text).replace('<', "&lt;"),
            })
            .collect();
        let html = markup::tidy(&html)?;
        let mut pictures = BTreeSet::new();
        pictures_in(&html, &mut pictures);
        let there = |name: &String| {
            self.picture_bytes.contains_key(name) || self.before.digests.contains_key(&format!("pictures/{name}"))
        };
        if let Some(missing) = pictures.iter().find(|name| !there(name)) {
            return Err(IdeError::invalid(format!("it shows the picture {missing}, which was not taken")));
        }
        if html.len() > MOST_DRAWING {
            let (size, most) = (html.len().div_ceil(1024), MOST_DRAWING >> 10);
            return Err(IdeError::invalid(format!("{size} KB. A drawing has at most {most} KB")));
        }
        Ok(html)
    }

    fn group(&mut self, group: Option<&DropGroup>) -> Option<String> {
        let (id, title) = match group? {
            DropGroup::Title(title) => (None, title),
            DropGroup::Whole { id, title } => (Some(id), title),
        };
        let known = self.book.groups.iter().find(|g| Some(&g.id) == id || g.title.eq_ignore_ascii_case(title));
        if let Some(known) = known.or_else(|| self.book.groups.iter().find(|g| g.id == *title)) {
            return Some(known.id.clone());
        }
        let wanted = id.filter(|id| is_id(id)).cloned().unwrap_or_else(|| slug(title, "group"));
        let id = free(&wanted, |id| self.book.groups.iter().any(|g| g.id == id));
        self.book.groups.push(DesignGroup { id: id.clone(), title: title.clone(), ..DesignGroup::default() });
        Some(id)
    }

    // Writing

    /// Somebody may have changed `book.json` since the take began.
    fn follow_book(&mut self) -> IdeResult<()> {
        let there = std::fs::read(self.root.join(FOLDER).join(files::BOOK)).ok().map(digest);
        if there.is_none() || there.as_ref() == self.before.digests.get(files::BOOK) {
            return Ok(());
        }
        let Some(Read { book: now, digests }) = files::read(self.root)? else { return Ok(()) };
        put_into(&mut self.book, &self.before.book, now);
        self.before.digests.extend(digests.into_iter().filter(|(path, _)| path == files::BOOK));
        Ok(())
    }

    fn write(mut self, full: bool) -> IdeResult<Taken> {
        self.settle_pictures(full)?;
        self.follow_book()?;
        let mut last = files::book_files(&self.book)?.0;
        for stem in crate::saved::ENTRIES.map(|(stem, _)| format!("entries/{stem}.json")) {
            let unread = self.before.book.trouble.iter().any(|t| t.path.ends_with(&stem));
            if self.before.digests.contains_key(&stem) && !last.contains_key(&stem) && !unread {
                self.gone.insert(stem);
            }
        }
        for page in self.book.pages.iter().filter(|p| p.shelf == self.shelf && p.problem.is_none()) {
            last.extend(files::page_files(&self.book, &page.id)?.0);
        }
        let folders = self
            .book
            .pages
            .iter()
            .filter(|p| p.shelf == self.shelf && p.problem.is_none())
            .map(|p| page_folder(p.shelf, &p.id));
        for folder in folders.collect::<Vec<_>>() {
            let was = self.before.book.comments.iter().map(|c| format!("{folder}/comments/{}.json", c.id));
            self.gone.extend(was.filter(|path| self.before.digests.contains_key(path) && !last.contains_key(path)));
        }
        // The files that name others come after them.
        for (path, content) in std::mem::take(&mut self.put).into_iter().chain(last) {
            if self.before.digests.get(&path) != Some(&digest(&content)) {
                files::put(self.root, &path, &content)?;
                self.taken.written.push(path);
            }
        }
        for path in std::mem::take(&mut self.gone) {
            if self.before.digests.contains_key(&path) {
                files::remove(self.root, &path)?;
                self.taken.written.push(path);
            }
        }
        self.taken.largest.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        self.taken.largest.truncate(10);
        Ok(self.taken)
    }

    /// Writes the pictures something names. After a full run those that nothing names go.
    fn settle_pictures(&mut self, full: bool) -> IdeResult<()> {
        let mut used = BTreeSet::new();
        for content in self.put.values() {
            if let Ok(text) = std::str::from_utf8(content) {
                pictures_in(text, &mut used);
            }
        }
        for entry in &self.book.entries {
            let path = entry.path.as_deref().unwrap_or_default();
            pictures_in(path, &mut used);
            // An asset may name its picture without the prefix.
            used.extend(path.strip_prefix("pictures/").map(str::to_owned));
        }
        // A file that can't be read may name any of them.
        if full && self.is_all_read() {
            let texts = self.before.digests.keys().filter(|path| {
                [".html", ".css"].iter().any(|end| path.ends_with(end))
                    && !self.gone.contains(*path)
                    && !self.put.contains_key(*path)
            });
            for path in texts {
                pictures_in(&self.old(path).unwrap_or_default(), &mut used);
            }
            let mut fonts = BTreeSet::new();
            let sheets = self.before.digests.keys().filter(|path| path.ends_with(".css") && !self.gone.contains(*path));
            for path in sheets.filter(|path| !self.put.contains_key(*path)) {
                names_in(&self.old(path).unwrap_or_default(), "book:fonts/", &mut fonts);
            }
            for text in self.put.values().filter_map(|content| std::str::from_utf8(content).ok()) {
                names_in(text, "book:fonts/", &mut fonts);
            }
            let there = self.before.digests.keys().filter(|path| {
                path.strip_prefix("fonts/").is_some_and(|name| !fonts.contains(name)) && !self.put.contains_key(*path)
            });
            self.gone.extend(there.cloned());
            let there = self.before.digests.keys().filter_map(|path| path.strip_prefix("pictures/"));
            self.gone.extend(there.filter(|name| !used.contains(*name)).map(|name| format!("pictures/{name}")));
        }
        for (name, bytes) in std::mem::take(&mut self.picture_bytes) {
            if used.contains(&name) {
                self.put.insert(format!("pictures/{name}"), bytes);
            }
        }
        Ok(())
    }
}

/// What `book.json` says `now`, with only what the take itself brought to `mine` since `was`.
fn put_into(mine: &mut DesignBook, was: &DesignBook, now: DesignBook) {
    let is_in = |all: &[DesignGroup], g: &DesignGroup| all.iter().any(|one| one.id == g.id);
    let new: Vec<_> =
        mine.groups.iter().filter(|g| !is_in(&was.groups, g) && !is_in(&now.groups, g)).cloned().collect();
    mine.groups = now.groups;
    mine.groups.extend(new);
    if mine.capture == was.capture || now.built_said {
        mine.capture = now.capture;
    }
    mine.built_said = now.built_said;
    mine.built_by = if now.built_said { now.built_by } else { DesignBuiltBy::usual(mine.capture.as_deref()) };
    mine.samples = now.samples;
    (mine.foundations_read, mine.foundations_left) = (now.foundations_read, now.foundations_left);
    let of_it = format!("{}#", files::BOOK);
    mine.unknown.retain(|place, _| !place.starts_with(&of_it));
    mine.unknown.extend(now.unknown.into_iter().filter(|(place, _)| place.starts_with(&of_it)));
}

fn not_there(name: &str, e: &std::io::Error) -> IdeError {
    IdeError::invalid(format!("drop.json names {name}, which can't be read: {e}"))
}

/// The words of a page that go into its `page.json`.
/// The choice a page has after the take: open, as a Designer offers one. One the person answered stays.
fn offered(asked: &DropChoice, frames: &[&DropFrame], there: Option<&DesignPage>) -> Result<DesignChoice, String> {
    let question = asked.question.trim();
    if question.is_empty() {
        return Err("its choice has no question".into());
    }
    if asked.options.len() < 2 {
        return Err("a choice needs at least two options".into());
    }
    let mut letters = BTreeSet::new();
    for o in &asked.options {
        if !matches!(o.letter.as_str(), "A" | "B" | "C" | "D") {
            return Err(format!("\"{}\" is no letter of an option: A to D", o.letter));
        }
        if !letters.insert(o.letter.as_str()) {
            return Err(format!("two options of its choice are called {}", o.letter));
        }
        if o.title.trim().is_empty() {
            return Err(format!("option {} of its choice has no title", o.letter));
        }
        if !frames.iter().any(|f| f.option.as_deref() == Some(o.letter.as_str()) && !f.states.is_empty()) {
            return Err(format!("option {} of its choice has no frame on this page", o.letter));
        }
    }
    let drawn = |f: &&DropFrame| f.option.clone().filter(|o| !o.trim().is_empty() && !letters.contains(o.as_str()));
    if let Some(other) = frames.iter().find_map(drawn) {
        return Err(format!("a frame draws option {other}, which its choice does not have"));
    }

    let before = there.and_then(|there| there.choice.as_ref());
    // To ask for a mix is an answer too.
    if let Some(answered) = before.filter(|c| c.state == ChoiceState::Chosen || c.mix.is_some()) {
        let same = answered.options.iter().map(|o| o.letter.as_str()).collect::<BTreeSet<_>>() == letters;
        return if same {
            Ok(answered.clone())
        } else {
            Err("its choice is answered in the book, and the drop has other options".into())
        };
    }
    let options = asked.options.iter().map(|o| ChoiceOption {
        letter: o.letter.clone(),
        title: o.title.trim().to_owned(),
        tradeoff: o.tradeoff.trim().to_owned(),
        pick: false,
    });
    let choice = DesignChoice {
        question: question.to_owned(),
        options: options.collect(),
        state: ChoiceState::Open,
        chosen: None,
        by: None,
        note: None,
        mix: None,
        at_ms: None,
    };
    if there.is_some_and(|there| there.task.is_some()) && before != Some(&choice) {
        return Err("a task was made of this page, so nothing new can be chosen on it".into());
    }
    Ok(choice)
}

fn said(page: &DropPage, frames: &[&DropFrame]) -> String {
    let group = match &page.group {
        Some(DropGroup::Title(title) | DropGroup::Whole { title, .. }) => title.as_str(),
        None => "",
    };
    let mut out = vec![page.id.as_str(), page.title.as_str(), group];
    out.extend(page.rows.iter().map(|r| r.title.as_str()));
    if let Some(choice) = &page.choice {
        out.push(&choice.question);
        out.extend(choice.options.iter().flat_map(|o| [o.letter.as_str(), o.title.as_str(), o.tradeoff.as_str()]));
    }
    for f in frames {
        out.extend([f.id.as_str(), f.title.as_str()]);
        out.extend([&f.caption, &f.row, &f.entry, &f.becomes].into_iter().filter_map(|text| text.as_deref()));
        out.extend(f.states.iter().flat_map(|s| [s.id.as_str(), s.title.as_str()]));
    }
    out.join("\n")
}

fn pictures_in(text: &str, out: &mut BTreeSet<String>) {
    names_in(text, "book:pictures/", out);
}

/// The names of files that stand behind `folder`.
fn names_in(text: &str, folder: &str, out: &mut BTreeSet<String>) {
    for rest in text.split(folder).skip(1) {
        let end = rest.find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')));
        out.insert(rest[..end.unwrap_or(rest.len())].to_owned());
    }
}

/// What a picture is, by how it begins.
fn kind_of(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG") {
        return Some("png");
    }
    if bytes.starts_with(b"\xff\xd8\xff") {
        return Some("jpg");
    }
    if bytes.starts_with(b"GIF8") {
        return Some("gif");
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        return Some("webp");
    }
    let mut start = std::str::from_utf8(bytes).ok()?.trim_start();
    while let Some((_, after)) = start.strip_prefix("<!--").and_then(|comment| comment.split_once("-->")) {
        start = after.trim_start();
    }
    (start.starts_with("<svg") || start.starts_with("<?xml") && start.contains("<svg")).then_some("svg")
}

/// Frames beside each other, one line per row. Those without a row come first.
fn lay_out(rows: &[DesignRow], frames: &mut [DesignFrame]) {
    let mut y = 0.0;
    for row in std::iter::once(None).chain(rows.iter().map(|r| Some(r.id.as_str()))) {
        let (mut x, mut tall) = (0.0, 0.0_f64);
        for f in frames.iter_mut().filter(|f| f.row.as_deref() == row) {
            let side = |own: fn(&DesignFrameState) -> Option<f64>, whole: f64| {
                f.states.iter().filter_map(own).fold(whole, f64::max)
            };
            let (width, height) = (side(|s| s.width, f.width), side(|s| s.height, f.height));
            (f.x, f.y) = (x, y);
            x += width + BETWEEN_FRAMES;
            tall = tall.max(height);
        }
        if x > 0.0 {
            y += tall + BETWEEN_ROWS;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_was_chosen_while_a_take_ran_stays() {
        let group = |id: &str| DesignGroup { id: id.into(), title: id.into(), ..DesignGroup::default() };
        let was = DesignBook { groups: vec![group("guests")], ..DesignBook::default() };
        let mut mine = DesignBook {
            groups: vec![group("guests"), group("settings")],
            capture: Some("make screens".into()),
            built_by: DesignBuiltBy::Command,
            ..DesignBook::default()
        };
        let now = DesignBook {
            groups: vec![group("staff")],
            built_by: DesignBuiltBy::Browser,
            built_said: true,
            samples: vec!["Noor Bakr".into()],
            ..DesignBook::default()
        };
        let mut silent = mine.clone();
        put_into(&mut mine, &was, now.clone());
        let ids: Vec<_> = mine.groups.iter().map(|g| g.id.as_str()).collect();
        assert_eq!(ids, ["staff", "settings"]);
        assert_eq!((mine.built_by, mine.capture, mine.samples), (DesignBuiltBy::Browser, None, now.samples.clone()));

        // Nobody chose: the command that was brought fills Built.
        put_into(&mut silent, &was, DesignBook { built_said: false, ..now });
        assert_eq!((silent.built_by, silent.capture.as_deref()), (DesignBuiltBy::Command, Some("make screens")));
    }
}
