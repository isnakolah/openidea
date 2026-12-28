//! Reads and writes the book's files.
//!
//! One bad file never takes the others with it: it is told in the book's `trouble`, and what it holds
//! can't be changed until it can be read again. Nothing is read or written through a link.

use crate::model::*;
use crate::names::{Spot, is_id};
use crate::saved::{
    self, ENTRIES, FORMAT, SavedBook, SavedBookComment, SavedComment, SavedEntry, SavedLeft, SavedPage,
};
use crate::{FOLDER, MOST_DRAWING, WHOLE_BOOK, digest, markup, screens};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

pub(crate) const BOOK: &str = "book.json";
/// What git is told about the book's files.
pub(crate) const ATTRIBUTES: &str = ".gitattributes";
const MOST_PAGE: u64 = 1 << 20;
const MOST_FRAMES: usize = 5000;
/// `next/<page>/from/<file>` is the deepest there is.
const DEEPEST: usize = 6;

/// Contents by their path in the book. Only small files, no drawings.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Files(pub BTreeMap<String, Vec<u8>>);

/// The book as its files hold it, and the digest of every file.
#[derive(Clone, Debug, PartialEq)]
pub struct Read {
    pub book: DesignBook,
    pub digests: BTreeMap<String, String>,
}

pub(crate) fn io(path: &Path) -> impl FnOnce(std::io::Error) -> IdeError + '_ {
    move |e| IdeError::new(ErrorKind::Io, format!("{}: {e}", path.display()))
}

// ---------------------------------------------------------------------------------------------
// Places

fn is_link(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

/// The file of a path in the book. Every folder on the way must be a real one of the project.
fn place(root: &Path, path: &str) -> IdeResult<PathBuf> {
    let plain = |part: &str| !part.is_empty() && !part.starts_with('.') && !part.contains(['\\', ':', '\0']);
    if !path.is_empty() && path != ATTRIBUTES && !path.split('/').all(plain) {
        return Err(IdeError::invalid(format!("\"{path}\" is no file of the design book")));
    }
    let mut at = root.to_path_buf();
    for part in FOLDER.split('/').chain(path.split('/').filter(|p| !p.is_empty())) {
        at.push(part);
        if is_link(&at) {
            return Err(IdeError::invalid(format!(
                "{} is a link. The design book is not read or written through it",
                at.display()
            )));
        }
    }
    Ok(at)
}

pub(crate) fn shelf_folder(shelf: DesignShelf) -> &'static str {
    match shelf {
        DesignShelf::Built => "built",
        DesignShelf::Next => "next",
    }
}

/// The folder of a page in the book, `next/add-from-ticket`.
pub fn page_folder(shelf: DesignShelf, page: &str) -> String {
    format!("{}/{page}", shelf_folder(shelf))
}

pub(crate) fn state_file(shelf: DesignShelf, page: &str, frame: &str, state: &str) -> String {
    format!("{}/{frame}.{state}.html", page_folder(shelf, page))
}

/// Where the built drawing is kept that a state was copied from.
pub fn from_file(page: &str, frame: &str, state: &str) -> String {
    format!("{}/from/{frame}.{state}.html", page_folder(DesignShelf::Next, page))
}

fn is_drawing(path: &str) -> bool {
    (path.starts_with("built/") || path.starts_with("next/")) && path.ends_with(".html")
}

/// Every file of the book with its size, and what is there but can't be used.
#[derive(Default)]
pub(crate) struct Listing {
    pub files: BTreeMap<String, u64>,
    pub trouble: Vec<(String, String)>,
}

pub(crate) fn list(root: &Path) -> IdeResult<Listing> {
    let folder = place(root, "")?;
    let mut listing = Listing::default();
    if folder.is_dir() {
        walk(&folder, "", 1, &mut listing);
    }
    Ok(listing)
}

fn walk(folder: &Path, prefix: &str, depth: usize, into: &mut Listing) {
    let entries = match std::fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(e) => return into.trouble.push((prefix.trim_end_matches('/').to_owned(), e.to_string())),
    };
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            into.trouble.push((prefix.trim_end_matches('/').to_owned(), "A file here has an unreadable name.".into()));
            continue;
        };
        // The system's own files, and a write that is under way.
        if name.starts_with('.') {
            continue;
        }
        let path = format!("{prefix}{name}");
        match entry.metadata() {
            Ok(m) if m.file_type().is_symlink() => into.trouble.push((path, "This is a link. It is not read.".into())),
            Ok(m) if m.is_dir() && depth < DEEPEST => walk(&entry.path(), &format!("{path}/"), depth + 1, into),
            Ok(m) if m.is_file() => {
                into.files.insert(path, m.len());
            }
            Ok(_) => into.trouble.push((path, "This is no file of the design book.".into())),
            Err(e) => into.trouble.push((path, e.to_string())),
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Reading

/// The whole book; `None` when the project has none. What can't be read is in `trouble`.
pub fn read(root: &Path) -> IdeResult<Option<Read>> {
    load(root, None)
}

/// The book again after `changed` files (paths in the book) changed. Drawings that did not are not
/// opened, and a page that can't be read any more keeps its title and place.
pub fn reread(root: &Path, before: &Read, changed: &BTreeSet<String>) -> IdeResult<Read> {
    load(root, Some((before, changed)))?.ok_or_else(|| IdeError::not_found("The project's design book is gone"))
}

/// What a drawing's file has to say without being parsed.
#[derive(Clone, Default)]
struct Look {
    digest: Option<String>,
    bytes: u32,
    problem: Option<String>,
}

struct Reader<'a> {
    folder: PathBuf,
    listing: Listing,
    /// Drawings and shared files known from before, by path.
    known: HashMap<&'a str, &'a str>,
    /// Pages known from before.
    pages: HashMap<&'a str, &'a DesignPage>,
    digests: BTreeMap<String, String>,
    book: DesignBook,
}

fn load(root: &Path, before: Option<(&Read, &BTreeSet<String>)>) -> IdeResult<Option<Read>> {
    let listing = list(root)?;
    if !listing.files.contains_key(BOOK) {
        if listing.files.is_empty() && listing.trouble.is_empty() {
            return Ok(None);
        }
        return Err(IdeError::invalid(format!("{FOLDER} has files but no {BOOK}. The design book can't be read")));
    }
    let mut reader = Reader {
        folder: place(root, "")?,
        listing,
        known: HashMap::new(),
        pages: HashMap::new(),
        digests: BTreeMap::new(),
        book: DesignBook::default(),
    };
    if let Some((before, changed)) = before {
        reader.remember(before, changed);
    }
    reader.book_file()?;
    for (path, text) in std::mem::take(&mut reader.listing.trouble) {
        reader.trouble(&path, None, text);
    }
    reader.screens();
    reader.entries();
    reader.shelves();
    reader.comments();
    reader.left();
    reader.rest();
    Ok(Some(Read { book: reader.book, digests: reader.digests }))
}

impl<'a> Reader<'a> {
    fn remember(&mut self, before: &'a Read, changed: &BTreeSet<String>) {
        // A drawing that had a problem is looked at again.
        let mut again = HashSet::new();
        let shelves: HashMap<&str, DesignShelf> = before.book.pages.iter().map(|p| (p.id.as_str(), p.shelf)).collect();
        for f in &before.book.frames {
            let Some(shelf) = shelves.get(f.page.as_str()) else { continue };
            for s in f.states.iter().filter(|s| s.problem.is_some() || s.digest.is_none()) {
                again.insert(state_file(*shelf, &f.page, f.name(), &s.id));
            }
        }
        let known = before.digests.iter().filter(|(path, _)| !changed.contains(*path) && !again.contains(*path));
        self.known = known.map(|(path, digest)| (path.as_str(), digest.as_str())).collect();
        self.pages = before.book.pages.iter().map(|p| (p.id.as_str(), p)).collect();
    }

    fn trouble(&mut self, path: &str, page: Option<&str>, text: impl Into<String>) {
        let path = if path.is_empty() { FOLDER.to_owned() } else { format!("{FOLDER}/{path}") };
        self.book.trouble.push(DesignTrouble { path, page: page.map(Into::into), text: text.into() });
    }

    fn content(&mut self, path: &str) -> Result<Vec<u8>, String> {
        let bytes = std::fs::read(self.folder.join(path)).map_err(|e| format!("It can't be read: {e}"))?;
        self.digests.insert(path.to_owned(), digest(&bytes));
        Ok(bytes)
    }

    fn parsed<T: serde::de::DeserializeOwned>(&mut self, path: &str) -> Result<T, String> {
        let bytes = self.content(path)?;
        saved::parse(&bytes)
    }

    fn book_file(&mut self) -> IdeResult<()> {
        #[derive(serde::Deserialize)]
        struct Format {
            format: u32,
        }
        let refused = |why: String| IdeError::invalid(format!("{FOLDER}/{BOOK}: {why}"));
        let bytes = self.content(BOOK).map_err(refused)?;
        let Format { format } = saved::parse(&bytes).map_err(refused)?;
        if format > FORMAT {
            return Err(IdeError::unavailable("The design book was written by a newer OpenIDEA"));
        }
        if format < FORMAT {
            return Err(IdeError::new(
                ErrorKind::OutOfSync,
                "The design book has the form of an earlier OpenIDEA and must be brought over first",
            ));
        }
        saved::parse::<SavedBook>(&bytes).map_err(refused)?.put_into(&mut self.book, BOOK);
        Ok(())
    }

    fn screens(&mut self) {
        let paths: Vec<String> =
            self.listing.files.keys().filter(|path| path.starts_with(screens::LIST)).cloned().collect();
        let mut found = screens::Found::default();
        for path in paths {
            let content = self.content(&path);
            found.add(&path, content);
        }
        let (screens, opening, trouble) = found.done();
        (self.book.screens, self.book.opening) = (screens, opening);
        self.book.trouble.extend(trouble);
    }

    fn entries(&mut self) {
        for (stem, kind) in ENTRIES {
            let path = format!("entries/{stem}.json");
            if !self.listing.files.contains_key(&path) {
                continue;
            }
            match self.parsed::<Vec<SavedEntry>>(&path) {
                Ok(entries) => {
                    for e in entries {
                        let entry = e.read(kind, &mut self.book.unknown, &path);
                        self.book.entries.push(entry);
                    }
                }
                Err(why) => self.trouble(&path, None, why),
            }
        }
        // One id names one entry, whichever file it is in.
        let mut seen = HashSet::new();
        let twice: Vec<String> =
            self.book.entries.iter().filter(|e| !seen.insert(e.id.clone())).map(|e| e.id.clone()).collect();
        for id in twice {
            self.trouble("entries", None, format!("Two entries are called \"{id}\"."));
        }
    }

    /// The names of the folders on a shelf.
    fn folders(&self, shelf: DesignShelf) -> BTreeSet<String> {
        let prefix = format!("{}/", shelf_folder(shelf));
        let below = self.listing.files.keys().filter_map(|p| p.strip_prefix(&prefix));
        below.filter_map(|p| p.split_once('/')).map(|(page, _)| page.to_owned()).collect()
    }

    fn shelves(&mut self) {
        let mut pages: Vec<(DesignPage, Vec<DesignFrame>)> = Vec::new();
        for shelf in [DesignShelf::Built, DesignShelf::Next] {
            for id in self.folders(shelf) {
                let folder = page_folder(shelf, &id);
                if !is_id(&id) {
                    self.trouble(&folder, None, "A page's folder has only a to z, 0 to 9 and \"-\" in its name.");
                } else if id == WHOLE_BOOK {
                    self.trouble(&folder, None, "\"book\" is the book itself. Rename this folder.");
                } else if pages.iter().any(|(p, _)| p.id == id) {
                    self.trouble(&folder, None, "A page of this name is on the Built shelf. Rename this folder.");
                } else {
                    let page = self.page(shelf, &id);
                    pages.push(page);
                }
            }
        }
        let order: HashMap<String, usize> =
            self.book.groups.iter().enumerate().map(|(i, g)| (g.id.clone(), i)).collect();
        let group = |p: &DesignPage| p.group.as_ref().and_then(|g| order.get(g)).copied().unwrap_or(usize::MAX);
        pages.sort_by(|(a, _), (b, _)| {
            group(a)
                .cmp(&group(b))
                .then(a.place.total_cmp(&b.place))
                .then_with(|| a.title.cmp(&b.title))
                .then_with(|| a.id.cmp(&b.id))
        });
        for (mut page, frames) in pages {
            if self.book.frames.len() + frames.len() > MOST_FRAMES {
                let why = "The book has more than 5,000 frames. This page is not shown.";
                self.trouble(&format!("{}/page.json", page_folder(page.shelf, &page.id)), Some(&page.id), why);
                page.problem = Some(why.into());
            } else {
                self.book.frames.extend(frames);
            }
            self.book.pages.push(page);
        }
        self.moved_on();
    }

    fn page(&mut self, shelf: DesignShelf, id: &str) -> (DesignPage, Vec<DesignFrame>) {
        let path = format!("{}/page.json", page_folder(shelf, id));
        let read = match self.listing.files.get(&path) {
            None => Err("The file is missing.".to_owned()),
            Some(size) if *size > MOST_PAGE => Err("It is larger than 1 MB.".to_owned()),
            Some(_) => self.parsed::<SavedPage>(&path),
        };
        let read = read.and_then(|page| {
            let (page, mut frames) = page.read(id, shelf, &mut self.book.unknown, &path);
            sound(&frames)?;
            for f in &mut frames {
                let frame = f.name().to_owned();
                for s in &mut f.states {
                    let look = self.look(&state_file(shelf, id, &frame, &s.id));
                    (s.digest, s.bytes, s.problem) = (look.digest, look.bytes, look.problem);
                }
            }
            Ok((page, frames))
        });
        read.unwrap_or_else(|why| {
            let prefix = format!("{path}#");
            self.book.unknown.retain(|place, _| !place.starts_with(&prefix));
            self.trouble(&path, Some(id), why.clone());
            let before = self.pages.get(id).filter(|p| p.shelf == shelf);
            let page = DesignPage {
                id: id.to_owned(),
                shelf,
                title: before.map_or_else(|| id.to_owned(), |p| p.title.clone()),
                group: before.and_then(|p| p.group.clone()),
                place: before.map_or(0.0, |p| p.place),
                problem: Some(why),
                ..DesignPage::default()
            };
            (page, Vec::new())
        })
    }

    fn look(&mut self, path: &str) -> Look {
        let Some(&size) = self.listing.files.get(path) else {
            return Look { problem: Some("The drawing's file is missing.".into()), ..Look::default() };
        };
        let bytes = u32::try_from(size).unwrap_or(u32::MAX);
        if size > MOST_DRAWING as u64 {
            return Look { bytes, problem: Some(too_large(size)), digest: None };
        }
        if let Some(digest) = self.known.get(path) {
            let digest = (*digest).to_owned();
            self.digests.insert(path.to_owned(), digest.clone());
            return Look { digest: Some(digest), bytes, problem: None };
        }
        match self.content(path) {
            Err(problem) => Look { bytes, problem: Some(problem), digest: None },
            Ok(content) => match drawn(&content) {
                Err(problem) => Look { bytes, problem: Some(problem), digest: None },
                Ok(_) => Look { digest: self.digests.get(path).cloned(), bytes, problem: None },
            },
        }
    }

    /// Compares the copy a state came from with what Built shows now.
    fn moved_on(&mut self) {
        let built: HashSet<&str> =
            self.book.pages.iter().filter(|p| p.shelf == DesignShelf::Built).map(|p| p.id.as_str()).collect();
        let mut now: HashMap<String, Option<String>> = HashMap::new();
        for f in self.book.frames.iter().filter(|f| built.contains(f.page.as_str())) {
            now.insert(f.id.clone(), f.states.first().and_then(|s| s.digest.clone()));
            for s in &f.states {
                now.insert(format!("{}/{}", f.id, s.id), s.digest.clone());
            }
        }
        let mut frames = std::mem::take(&mut self.book.frames);
        for f in &mut frames {
            let name = f.name().to_owned();
            for s in &mut f.states {
                let Some(now) = s.from.as_ref().and_then(|from| now.get(from)).and_then(Option::as_ref) else {
                    continue;
                };
                let was = self.look(&from_file(&f.page, &name, &s.id)).digest;
                s.moved_on = was.is_some_and(|was| was != *now);
            }
        }
        self.book.frames = frames;
    }

    fn comments(&mut self) {
        let mut seen = HashSet::new();
        let pages =
            self.book.pages.iter().map(|p| (p.id.clone(), format!("{}/comments/", page_folder(p.shelf, &p.id))));
        let mut places: Vec<(String, String)> = pages.collect();
        places.push((WHOLE_BOOK.to_owned(), "comments/".to_owned()));
        for (page, prefix) in places {
            let whole = page == WHOLE_BOOK;
            // The book itself is no page the trouble could be shown on.
            let on = (!whole).then_some(page.as_str());
            let names: Vec<String> = self
                .listing
                .files
                .range(prefix.clone()..)
                .map_while(|(path, _)| path.strip_prefix(&prefix))
                .filter_map(|name| name.strip_suffix(".json"))
                .map(Into::into)
                .collect();
            let mut comments = Vec::new();
            for id in names {
                let path = format!("{prefix}{id}.json");
                if !is_id(&id) {
                    self.trouble(&path, on, "A comment's name has only a to z, 0 to 9 and \"-\".");
                    continue;
                }
                if !seen.insert(id.clone()) {
                    self.trouble(&path, on, "Another comment of the book has this name.");
                    continue;
                }
                let read = if whole {
                    let saved = self.parsed::<SavedBookComment>(&path);
                    saved.map(|c| c.read(&id, &mut self.book.unknown, &path))
                } else {
                    let saved = self.parsed::<SavedComment>(&path);
                    saved.map(|c| c.read(&id, &page, &mut self.book.unknown, &path))
                };
                match read {
                    Ok(comment) => comments.push(comment),
                    Err(why) => self.trouble(&path, on, why),
                }
            }
            number(&mut comments);
            self.book.comments.extend(comments);
        }
    }

    fn left(&mut self) {
        let names: Vec<String> = self
            .listing
            .files
            .keys()
            .filter_map(|p| p.strip_prefix("left/")?.strip_suffix(".json"))
            .map(Into::into)
            .collect();
        for page in names {
            let path = format!("left/{page}.json");
            match self.parsed::<SavedLeft>(&path) {
                Ok(l) => {
                    let left = l.read(&page, &mut self.book.unknown, &path);
                    self.book.left.push(left);
                }
                Err(why) => self.trouble(&path, None, why),
            }
        }
        self.book.left.sort_by(|a, b| b.on.cmp(&a.on).then_with(|| a.page.cmp(&b.page)));
    }

    /// Digests of the files nobody had to open: styles, fonts, pictures and what does not belong here.
    fn rest(&mut self) {
        let paths: Vec<String> =
            self.listing.files.keys().filter(|p| !self.digests.contains_key(*p)).cloned().collect();
        for path in paths {
            if let Some(known) = self.known.get(path.as_str()) {
                self.digests.insert(path, (*known).to_owned());
                continue;
            }
            match digest_of(&self.folder.join(&path)) {
                Ok(digest) => {
                    self.digests.insert(path, digest);
                }
                Err(e) => self.trouble(&path, None, format!("It can't be read: {e}")),
            }
        }
    }
}

/// A file's digest without holding the file: a stray one may be of any size.
fn digest_of(path: &Path) -> std::io::Result<String> {
    let mut hasher = blake3::Hasher::new();
    hasher.update_reader(std::fs::File::open(path)?)?;
    Ok(hasher.finalize().to_hex()[..32].to_owned())
}

/// Numbers a page's comments in the order they were made.
pub fn number(comments: &mut [DesignComment]) {
    let at = |c: &DesignComment| c.messages.first().map_or(f64::MAX, |m| m.at_ms);
    comments.sort_by(|a, b| at(a).total_cmp(&at(b)).then_with(|| a.id.cmp(&b.id)));
    for (i, c) in comments.iter_mut().enumerate() {
        c.number = i as u32 + 1;
    }
}

/// Whether the frames of a page can be told apart.
fn sound(frames: &[DesignFrame]) -> Result<(), String> {
    let mut seen = HashSet::new();
    for f in frames {
        // An id with a "/" in it would name another page.
        let id = f.id.split_once('/').map_or("", |(_, id)| id);
        if !is_id(id) {
            return Err(format!("\"{id}\" can't be a frame's id. It has a to z, 0 to 9 and \"-\"."));
        }
        if !seen.insert(id) {
            return Err(format!("Two frames are called \"{id}\"."));
        }
        if f.states.is_empty() {
            return Err(format!("The frame \"{id}\" has no state."));
        }
        let mut states = HashSet::new();
        for s in &f.states {
            if !is_id(&s.id) {
                return Err(format!("\"{}\" can't be a state's id. It has a to z, 0 to 9 and \"-\".", s.id));
            }
            if !states.insert(s.id.as_str()) {
                return Err(format!("The frame \"{id}\" has two states called \"{}\".", s.id));
            }
        }
    }
    Ok(())
}

fn too_large(size: u64) -> String {
    format!(
        "The drawing is {} KB. At most {} KB are shown. Cut it or draw it again.",
        size.div_ceil(1024),
        MOST_DRAWING >> 10
    )
}

/// The drawing in a file, as far as that can be told without parsing it.
fn drawn(content: &[u8]) -> Result<&str, String> {
    let text = std::str::from_utf8(content).map_err(|_| "The drawing is not UTF-8 text.".to_owned())?;
    if saved::has_conflict(text) {
        return Err(saved::CONFLICT.into());
    }
    if !text.trim_start().starts_with('<') {
        return Err("The file holds no drawing.".into());
    }
    Ok(text)
}

/// The markup of one drawing.
pub fn drawing(root: &Path, spot: &Spot) -> IdeResult<String> {
    let nothing = || IdeError::not_found(format!("The design book has no drawing {spot}"));
    // A spot can be put together by hand, so its parts are looked at again.
    if ![&spot.page, &spot.frame].into_iter().chain(&spot.state).all(|id| is_id(id)) {
        return Err(nothing());
    }
    for shelf in [DesignShelf::Built, DesignShelf::Next] {
        let path = format!("{}/page.json", page_folder(shelf, &spot.page));
        let page = place(root, &path)?;
        if !page.is_file() {
            continue;
        }
        let state = match &spot.state {
            Some(state) => state.clone(),
            None => {
                let refused = |why: String| IdeError::invalid(format!("{FOLDER}/{path}: {why}"));
                let bytes = std::fs::read(&page).map_err(io(&page))?;
                let page = saved::parse::<SavedPage>(&bytes).map_err(refused)?;
                let (_, frames) = page.read(&spot.page, shelf, &mut BTreeMap::new(), &path);
                let frame = frames.into_iter().find(|f| f.name() == spot.frame).ok_or_else(nothing)?;
                frame.states.into_iter().next().ok_or_else(nothing)?.id
            }
        };
        return drawing_file(root, &state_file(shelf, &spot.page, &spot.frame, &state))?.ok_or_else(nothing);
    }
    Err(nothing())
}

/// The markup in a file of the book, such as the one a state was copied from; `None` when there is none.
pub fn drawing_file(root: &Path, path: &str) -> IdeResult<Option<String>> {
    if !is_drawing(path) {
        return Err(IdeError::invalid(format!("\"{path}\" is no drawing of the design book")));
    }
    let file = place(root, path)?;
    let size = match std::fs::symlink_metadata(&file) {
        Ok(m) if m.is_file() => m.len(),
        Ok(_) => return Err(IdeError::invalid(format!("{FOLDER}/{path} is no file"))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(io(&file)(e)),
    };
    let refused = |why: String| IdeError::invalid(format!("{FOLDER}/{path}: {why}"));
    if size > MOST_DRAWING as u64 {
        return Err(refused(too_large(size)));
    }
    let content = std::fs::read(&file).map_err(io(&file))?;
    drawn(&content).map(|text| Some(text.to_owned())).map_err(refused)
}

/// The path in the book of a drawing.
pub fn drawing_path(book: &DesignBook, spot: &Spot) -> IdeResult<String> {
    let nothing = || IdeError::not_found(format!("The design book has no drawing {spot}"));
    let page = book.pages.iter().find(|p| p.id == spot.page).ok_or_else(nothing)?;
    let id = spot.frame_id();
    let frame = book.frames.iter().find(|f| f.id == id).ok_or_else(nothing)?;
    let state = match &spot.state {
        Some(state) => frame.states.iter().find(|s| s.id == *state),
        None => frame.states.first(),
    };
    Ok(state_file(page.shelf, &page.id, frame.name(), &state.ok_or_else(nothing)?.id))
}

// ---------------------------------------------------------------------------------------------
// Writing

/// A page's `page.json` and comments as they would be written.
pub fn page_files(book: &DesignBook, page: &str) -> IdeResult<Files> {
    let page = (book.pages.iter().find(|p| p.id == page))
        .ok_or_else(|| IdeError::not_found(format!("The design book has no page {page}")))?;
    let folder = page_folder(page.shelf, &page.id);
    let path = format!("{folder}/page.json");
    if page.problem.is_some() {
        return Err(IdeError::invalid(format!("This page can't be read. Fix {FOLDER}/{path} first.")));
    }
    let mut files = BTreeMap::new();
    let frames = book.frames.iter().filter(|f| f.page == page.id);
    files.insert(path.clone(), saved::pretty(&SavedPage::of(page, frames, &book.unknown, &path))?);
    for c in book.comments.iter().filter(|c| c.page == page.id) {
        let path = format!("{folder}/comments/{}.json", c.id);
        let bytes = saved::pretty(&SavedComment::of(c, &book.unknown, &path))?;
        files.insert(path, bytes);
    }
    Ok(Files(files))
}

/// `book.json`, the entries, the comments on the book itself and the pages that left. A file that could
/// not be read is not among them: what the book knows of it is not all it holds. Nor are the screens:
/// [`crate::screens::put`] writes one.
pub fn book_files(book: &DesignBook) -> IdeResult<Files> {
    let mut files = BTreeMap::new();
    files.insert(BOOK.to_owned(), saved::pretty(&SavedBook::of(book, BOOK))?);
    for (stem, kind) in ENTRIES {
        let path = format!("entries/{stem}.json");
        let mut entries: Vec<_> = book.entries.iter().filter(|e| e.kind == kind).collect();
        if entries.is_empty() {
            continue;
        }
        entries.sort_by(|a, b| a.id.cmp(&b.id));
        let entries: Vec<_> = entries.into_iter().map(|e| SavedEntry::of(e, &book.unknown, &path)).collect();
        files.insert(path, saved::line_by_line(&entries)?);
    }
    for c in book.comments.iter().filter(|c| c.page == WHOLE_BOOK) {
        let path = format!("comments/{}.json", c.id);
        let bytes = saved::pretty(&SavedBookComment::of(c, &book.unknown, &path))?;
        files.insert(path, bytes);
    }
    for l in &book.left {
        let path = format!("left/{}.json", l.page);
        let bytes = saved::pretty(&SavedLeft::of(l, &book.unknown, &path))?;
        files.insert(path, bytes);
    }
    for t in &book.trouble {
        if let Some(path) = t.path.strip_prefix(FOLDER).and_then(|p| p.strip_prefix('/')) {
            files.remove(path);
        }
    }
    Ok(Files(files))
}

/// A file of the book in its one written form: a drawing tidied, JSON with its fields in order, text
/// with `\n` and a final newline. Pictures and fonts stay as they are.
pub fn written(path: &str, bytes: &[u8]) -> IdeResult<Vec<u8>> {
    let refused = |why: String| IdeError::invalid(format!("{FOLDER}/{path}: {why}"));
    if is_drawing(path) {
        return Ok(markup::tidy(drawn(bytes).map_err(refused)?)?.into_bytes());
    }
    if let Some(json) = saved::json(path, bytes) {
        return json.map_err(refused);
    }
    if !(path.ends_with(".css") || path.ends_with(".txt") || path.ends_with(".html")) {
        return Ok(bytes.to_vec());
    }
    let text = std::str::from_utf8(bytes).map_err(|_| refused("It is not UTF-8 text.".into()))?;
    let mut text = text.replace("\r\n", "\n");
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    Ok(text.into_bytes())
}

/// A file of the book as it is; `None` when there is none.
pub(crate) fn content(root: &Path, path: &str) -> IdeResult<Option<Vec<u8>>> {
    let file = place(root, path)?;
    match std::fs::read(&file) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(io(&file)(e)),
    }
}

/// Writes a file that has no written form, such as a drawing that is too large: nothing of it is lost,
/// and reading the book says what is wrong with it.
pub(crate) fn put_as_it_is(root: &Path, path: &str, bytes: &[u8]) -> IdeResult<()> {
    let file = place(root, path)?;
    let folder = file.parent().unwrap_or(root);
    std::fs::create_dir_all(folder).map_err(io(folder))?;
    ide_vfs::write_atomic(&file, bytes)?;
    Ok(())
}

/// Writes one file of the book in its written form and answers its digest. A JSON file that can't be
/// read is left alone.
pub fn put(root: &Path, path: &str, bytes: &[u8]) -> IdeResult<String> {
    let file = place(root, path)?;
    if path.is_empty() {
        return Err(IdeError::invalid("A file of the design book needs a name"));
    }
    let bytes = written(path, bytes)?;
    if is_drawing(path) && bytes.len() > MOST_DRAWING {
        return Err(IdeError::invalid(format!("{FOLDER}/{path}: {}", too_large(bytes.len() as u64))));
    }
    match std::fs::read(&file) {
        Ok(there) if there == bytes => return Ok(digest(&bytes)),
        Ok(there) => {
            if let Some(Err(why)) = saved::json(path, &there) {
                return Err(IdeError::invalid(format!("{FOLDER}/{path}: {why} Nothing is written over it.")));
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let folder = file.parent().unwrap_or(root);
            std::fs::create_dir_all(folder).map_err(io(folder))?;
        }
        Err(e) => return Err(io(&file)(e)),
    }
    ide_vfs::write_atomic(&file, &bytes)?;
    Ok(digest(&bytes))
}

/// Removes one file of the book, and the folders that are empty then.
pub fn remove(root: &Path, path: &str) -> IdeResult<()> {
    let file = place(root, path)?;
    if path.is_empty() {
        return Err(IdeError::invalid("A file of the design book needs a name"));
    }
    match std::fs::remove_file(&file) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(io(&file)(e)),
    }
    let folders = path.split('/').count() - 1;
    for folder in file.ancestors().skip(1).take(folders) {
        // Not empty, or somebody just put something in it.
        if std::fs::remove_dir(folder).is_err() {
            break;
        }
    }
    Ok(())
}
