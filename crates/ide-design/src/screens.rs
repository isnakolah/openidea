//! The list of screens the browser captures, and the files a project's book begins with.
//!
//! One file per screen, `screens/<page>/<frame>.json`, so two who add one do not meet. How all of them
//! are opened is in `screens/open.json`.

use crate::files::{self, BOOK};
use crate::model::*;
use crate::names::{Spot, is_id};
use crate::saved::{self, SavedOpening, SavedScreen};
use crate::{FOLDER, WHOLE_BOOK, readme};
use ide_core::{IdeError, IdeResult};
use std::collections::HashSet;
use std::path::Path;

pub(crate) const LIST: &str = "screens/";
pub(crate) const OPEN: &str = "screens/open.json";
const HOME: &str = "home/home";
const ATTRIBUTES: &str = "* text eol=lf\npictures/** binary\nfonts/** binary\n";

/// The width of a window nobody gave one.
pub const USUAL_WIDTH: f64 = 1280.0;
const LARGEST: f64 = 10_000.0;
const LONGEST_ADDRESS: usize = 2_000;
const MOST_STATES: usize = 24;
const MOST_STEPS: usize = 12;
const MOST_FILE: u64 = 1 << 20;

fn file_of(id: &str) -> String {
    format!("{LIST}{id}.json")
}

// ---------------------------------------------------------------------------------------------
// Reading

/// The screens by place and id, how they are opened, and the files that can't be read. Such a screen is
/// among them and says why.
pub fn read(root: &Path) -> (Vec<DesignScreen>, DesignOpening, Vec<DesignTrouble>) {
    let mut found = Found::default();
    match files::list(root) {
        Ok(listing) => {
            for path in listing.files.keys().filter(|path| path.starts_with(LIST)) {
                let bytes = std::fs::read(root.join(FOLDER).join(path));
                found.add(path, bytes.map_err(|e| format!("It can't be read: {e}")));
            }
        }
        Err(e) => found.trouble(LIST.trim_end_matches('/'), e.message),
    }
    found.done()
}

/// What drawings are shown in: the scheme they were captured in. A project whose own command captures has
/// no list, and is shown dark as this one is; so is one whose scheme is not settled yet.
pub(crate) fn theme(root: &Path) -> &'static str {
    let opening = files::content(root, OPEN).ok().flatten().map(|bytes| opening(&bytes).unwrap_or_default());
    match opening.and_then(|o| o.scheme) {
        Some(DesignScheme::Light) => "light",
        Some(DesignScheme::Dark) | None => "dark",
    }
}

/// What the files of the list say, taken one after the other.
#[derive(Default)]
pub(crate) struct Found {
    screens: Vec<DesignScreen>,
    opening: DesignOpening,
    trouble: Vec<DesignTrouble>,
}

impl Found {
    fn trouble(&mut self, path: &str, text: impl Into<String>) {
        self.trouble.push(DesignTrouble { path: format!("{FOLDER}/{path}"), page: None, text: text.into() });
    }

    pub fn add(&mut self, path: &str, bytes: Result<Vec<u8>, String>) {
        let bytes = bytes.and_then(|bytes| {
            if bytes.len() as u64 > MOST_FILE { Err("It is larger than 1 MB.".to_owned()) } else { Ok(bytes) }
        });
        if path == OPEN {
            match bytes.and_then(|bytes| opening(&bytes)) {
                Ok(opening) => self.opening = opening,
                Err(why) => self.trouble(path, why),
            }
            return;
        }
        let id = match id_of(path) {
            Ok(id) => id,
            Err(why) => return self.trouble(path, why),
        };
        let screen = bytes.and_then(|bytes| screen(&id, &bytes)).unwrap_or_else(|why| {
            self.trouble(path, why.clone());
            let page = id.split('/').next().unwrap_or_default().to_owned();
            DesignScreen { title: id.clone(), id, page, problem: Some(why), ..DesignScreen::default() }
        });
        self.screens.push(screen);
    }

    pub fn done(mut self) -> (Vec<DesignScreen>, DesignOpening, Vec<DesignTrouble>) {
        // One without a place stands behind those that have one.
        let place = |s: &DesignScreen| s.place.unwrap_or(f64::INFINITY);
        self.screens.sort_by(|a, b| place(a).total_cmp(&place(b)).then_with(|| a.id.cmp(&b.id)));
        (self.screens, self.opening, self.trouble)
    }
}

/// The screen a file is for.
fn id_of(path: &str) -> Result<String, String> {
    let id = path.strip_prefix(LIST).and_then(|p| p.strip_suffix(".json"));
    let id = id.ok_or("A screen is a file screens/<page>/<frame>.json.")?;
    named(id)?;
    Ok(id.to_owned())
}

fn named(id: &str) -> Result<(), String> {
    match id.parse::<Spot>() {
        Ok(spot) if spot.state.is_some() => Err("id: a screen is named page/frame, without a state.".into()),
        Ok(spot) if spot.page == WHOLE_BOOK => {
            Err("id: \"book\" is the book itself. Give the page another name.".into())
        }
        Ok(_) if id.trim() == id => Ok(()),
        _ => Err("id: a screen is named page/frame, each with a to z, 0 to 9 and \"-\".".into()),
    }
}

fn screen(id: &str, bytes: &[u8]) -> Result<DesignScreen, String> {
    let screen = saved::parse::<SavedScreen>(bytes)?.read(id)?;
    sound(&screen)?;
    Ok(screen)
}

fn opening(bytes: &[u8]) -> Result<DesignOpening, String> {
    let opening = saved::parse::<SavedOpening>(bytes)?.read();
    match opening.clock.as_deref() {
        Some(clock) if clock != "real" && clock.parse::<jiff::Timestamp>().is_err() => {
            Err(format!("clock: a moment like {}, or \"real\".", saved::CLOCK))
        }
        _ => Ok(opening),
    }
}

/// Fields of one of the list's files that this version does not know, with their place in it.
pub(crate) fn unknown(path: &str, bytes: &[u8]) -> Vec<(String, Vec<String>)> {
    if path == OPEN {
        let names = saved::parse::<SavedOpening>(bytes).map(|o| o.unknown()).unwrap_or_default();
        return if names.is_empty() { Vec::new() } else { vec![(String::new(), names)] };
    }
    saved::parse::<SavedScreen>(bytes).map(|s| s.unknown()).unwrap_or_default()
}

// ---------------------------------------------------------------------------------------------
// What a screen may say

/// Whether the browser can open the screen as it is. Else the field that is wrong, and how it should be.
fn sound(screen: &DesignScreen) -> Result<(), String> {
    named(&screen.id)?;
    filled("title", &screen.title)?;
    filled("page", &screen.page)?;
    if screen.place.is_some_and(|place| !place.is_finite()) {
        return Err("place: a number.".into());
    }
    address(&screen.address)?;
    side("width", screen.width)?;
    screen.height.map_or(Ok(()), |height| side("height", height))?;
    screen.part.as_ref().map_or(Ok(()), target).map_err(|why| format!("part: {why}"))?;
    if !(1..=MOST_STATES).contains(&screen.states.len()) {
        return Err(format!("states: a screen has 1 to {MOST_STATES}, not {}.", screen.states.len()));
    }
    let mut seen = HashSet::new();
    for s in &screen.states {
        if !is_id(&s.id) {
            return Err(format!("states: \"{}\" can't be an id. It has a to z, 0 to 9 and \"-\".", s.id));
        }
        if !seen.insert(s.id.as_str()) {
            return Err(format!("states: two are called \"{}\".", s.id));
        }
        state(s).map_err(|why| format!("states, {}: {why}", s.id))?;
    }
    Ok(())
}

fn state(state: &DesignScreenState) -> Result<(), String> {
    filled("title", &state.title)?;
    state.address.as_deref().map_or(Ok(()), address)?;
    state.width.map_or(Ok(()), |width| side("width", width))?;
    state.height.map_or(Ok(()), |height| side("height", height))?;
    if state.steps.len() > MOST_STEPS {
        return Err(format!("steps: at most {MOST_STEPS}, not {}.", state.steps.len()));
    }
    for (i, step) in state.steps.iter().enumerate() {
        let sound = match step {
            DesignStep::Click(on) | DesignStep::Wait(on) | DesignStep::Fill { target: on, .. } => target(on),
            DesignStep::Press { key } => filled("key", key),
        };
        sound.map_err(|why| format!("step {}: {why}", i + 1))?;
    }
    Ok(())
}

fn filled(field: &str, text: &str) -> Result<(), String> {
    if text.trim().is_empty() { Err(format!("{field}: it is empty.")) } else { Ok(()) }
}

fn target(target: &DesignTarget) -> Result<(), String> {
    filled("role", &target.role)?;
    filled("name", &target.name)?;
    if target.nth == Some(0) { Err("nth: it counts from 1.".into()) } else { Ok(()) }
}

fn side(field: &str, pixels: f64) -> Result<(), String> {
    if (1.0..=LARGEST).contains(&pixels.round()) { Ok(()) } else { Err(format!("{field}: 1 to 10,000 pixels.")) }
}

/// The address is not repeated: with a host it may say whose it is.
fn address(address: &str) -> Result<(), String> {
    // A browser reads "//" and "/\" as the beginning of a host, and leaves out tabs and new lines.
    let plain = address.starts_with('/')
        && !address.starts_with("//")
        && !address.contains(['\\', '#'])
        && !address.contains(|c: char| c.is_whitespace() || c.is_control());
    if !plain {
        return Err("address: only the path and query, beginning with one \"/\", like /orders?page=2. \
                    Without a host the list is right for every port and copy."
            .into());
    }
    if address.len() > LONGEST_ADDRESS {
        return Err(format!("address: at most {LONGEST_ADDRESS} characters."));
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Writing

/// Writes a screen's file. What a newer version put in it stays.
pub fn put(root: &Path, screen: &DesignScreen) -> IdeResult<()> {
    sound(screen).map_err(IdeError::invalid)?;
    if !has_book(root)? {
        return Err(IdeError::not_found(format!("There is no design book here ({FOLDER})")));
    }
    let path = file_of(&screen.id);
    let there = files::content(root, &path)?.and_then(|bytes| saved::parse::<SavedScreen>(&bytes).ok());
    files::put(root, &path, &saved::pretty(&SavedScreen::of(screen, there))?)?;
    Ok(())
}

fn has_book(root: &Path) -> IdeResult<bool> {
    Ok(files::content(root, BOOK)?.is_some())
}

/// How a project's book begins.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Beginning {
    pub built_by: DesignBuiltBy,
    /// For [`DesignBuiltBy::Command`].
    pub capture: Option<String>,
    /// Words the privacy scan accepts, beside those the book has.
    pub samples: Vec<String>,
    /// The run configuration that serves the product.
    pub run: Option<String>,
}

/// Writes what every book has. One that is there keeps all it holds. Answers the paths that were written.
pub fn begin(root: &Path, start: &Beginning) -> IdeResult<Vec<String>> {
    let mut book = files::read(root)?.map(|read| read.book).unwrap_or_default();
    if start.built_by == DesignBuiltBy::Command {
        let capture = start.capture.as_deref().map(str::trim).filter(|c| !c.is_empty()).map(str::to_owned);
        book.capture = capture.or(book.capture);
        if book.capture.is_none() {
            return Err(IdeError::invalid("Say which command writes the built side of the design book"));
        }
    }
    (book.built_by, book.built_said) = (start.built_by, true);
    for sample in start.samples.iter().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if !book.samples.iter().any(|s| s.eq_ignore_ascii_case(sample)) {
            book.samples.push(sample.to_owned());
        }
    }
    let mut written = Written { root, paths: Vec::new() };
    written.book(&book)?;
    written.beside(&book, start.run.as_deref())?;
    if book.built_by == DesignBuiltBy::Browser && book.screens.is_empty() {
        let home = DesignScreen {
            id: HOME.into(),
            title: "Home".into(),
            page: "Home".into(),
            address: "/".into(),
            width: USUAL_WIDTH,
            states: vec![usual_state()],
            ..DesignScreen::default()
        };
        put(root, &home)?;
        written.paths.push(file_of(HOME));
    }
    Ok(written.paths)
}

/// The state of a screen that has no other.
pub fn usual_state() -> DesignScreenState {
    DesignScreenState { id: "usual".into(), title: "Usual".into(), ..DesignScreenState::default() }
}

/// Adds what a book of an earlier version lacks. A README somebody changed stays. Answers the paths that
/// were written; none for a project without a book.
pub fn ensure(root: &Path) -> IdeResult<Vec<String>> {
    let Some(files::Read { mut book, .. }) = files::read(root)? else { return Ok(Vec::new()) };
    let mut written = Written { root, paths: Vec::new() };
    if !book.built_said {
        book.built_said = true;
        written.book(&book)?;
    }
    written.beside(&book, None)?;
    Ok(written.paths)
}

struct Written<'a> {
    root: &'a Path,
    paths: Vec<String>,
}

impl Written<'_> {
    fn put(&mut self, path: &str, content: &[u8]) -> IdeResult<()> {
        files::put(self.root, path, content)?;
        self.paths.push(path.to_owned());
        Ok(())
    }

    fn book(&mut self, book: &DesignBook) -> IdeResult<()> {
        let content = files::book_files(book)?.0.remove(BOOK).unwrap_or_default();
        if files::content(self.root, BOOK)?.is_none_or(|there| there != content) {
            self.put(BOOK, &content)?;
        }
        Ok(())
    }

    /// The files beside `book.json` that say how the folder is to be used.
    fn beside(&mut self, book: &DesignBook, run: Option<&str>) -> IdeResult<()> {
        if files::content(self.root, files::ATTRIBUTES)?.is_none() {
            self.put(files::ATTRIBUTES, ATTRIBUTES.as_bytes())?;
        }
        let wanted = readme::text(book.built_by, book.capture.as_deref());
        let stale = match files::content(self.root, readme::FILE)? {
            None => true,
            Some(there) => there != wanted.as_bytes() && std::str::from_utf8(&there).is_ok_and(readme::is_ours),
        };
        if stale {
            self.put(readme::FILE, wanted.as_bytes())?;
        }
        if book.built_by == DesignBuiltBy::Browser && files::content(self.root, OPEN)?.is_none() {
            let run = run.map(str::trim).filter(|run| !run.is_empty()).map(str::to_owned);
            let opening = DesignOpening { run, ..DesignOpening::default() };
            self.put(OPEN, &saved::pretty(&SavedOpening::of(&opening))?)?;
        }
        Ok(())
    }
}
