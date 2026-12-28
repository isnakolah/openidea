//! Drawing on Coming Next without a screen passing through the one who draws: copies, changes by
//! piece, frames put together from parts of others.
//!
//! A plan says what a drawing would be and touches nothing. The command line writes it with [`apply`];
//! the factory asks its engine first and writes then. The answers of both are in [`text`].

mod arrange;
mod text;

pub use arrange::{
    Arranged, BecomesInput, CaptionInput, EntryInput, PageInput, RowInput, StateInput, arrange, one_line,
};
pub use text::{ReadInput, brief_text, list_text, page_text, plan_text, read_text};

use crate::compose::page_css;
use crate::css;
use crate::edit::{self, EditInput, Part};
use crate::files::{self, from_file, state_file};
use crate::markup;
use crate::model::*;
use crate::names::{Spot, free, is_id, slug};
use crate::{FOLDER, WHOLE_BOOK, digest};
use ide_core::{IdeError, IdeResult};
use serde::Deserialize;
use std::path::Path;

pub(crate) const ONLY_THE_CAPTURE: &str =
    "Only the capture changes what is built. Copy the frame to Coming Next and change it there.";
/// Between two frames of a row.
pub(crate) const BETWEEN: f64 = 80.0;
const MOST_STATES: usize = 24;

/// What a drawing would be.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    /// As it is, or a new one.
    pub page: DesignPage,
    /// The frames that are new or changed, each with all its states.
    pub frames: Vec<DesignFrame>,
    /// Path in the book and content of every file but `page.json`.
    pub put: Vec<(String, String)>,
}

/// Where a copy goes.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CopyTo {
    /// The id of a page of Coming Next, or the title of a new one.
    pub page: String,
    /// Else that of the frame it is copied from.
    pub title: Option<String>,
    pub option: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    Edit {
        spot: Spot,
        edits: Vec<EditInput>,
        /// Rules for the page's own styles.
        css: Option<String>,
        /// The title of a new state: that one plus the edits.
        as_state: Option<String>,
    },
    New(NewFrame),
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct NewFrame {
    pub page: String,
    pub title: String,
    pub width: f64,
    pub height: f64,
    pub parts: Vec<Part>,
    /// Classes of the element around the parts. Without it there is one part and it is the outer element.
    pub around: Option<String>,
    pub css: Option<String>,
    pub becomes: Option<String>,
    pub option: Option<String>,
    /// The title of its first state.
    pub state: Option<String>,
}

/// What `design_draw` and the command line take. One of `copy`, `at` and `new` says which it is.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DrawInput {
    pub copy: Option<String>,
    pub at: Option<String>,
    pub new: Option<String>,
    pub page: Option<String>,
    /// `all`
    pub states: Option<String>,
    pub title: Option<String>,
    pub option: Option<String>,
    pub edits: Vec<EditInput>,
    pub css: Option<String>,
    #[serde(rename = "as")]
    pub as_state: Option<String>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub html: Option<String>,
    pub parts: Vec<Part>,
    #[serde(rename = "box")]
    pub around: Option<String>,
    pub becomes: Option<String>,
    pub state: Option<String>,
}

impl DrawInput {
    pub fn plan(&self, root: &Path, book: &DesignBook) -> IdeResult<Plan> {
        match (&self.copy, &self.at, &self.new) {
            (Some(from), None, None) => {
                let all = match self.states.as_deref() {
                    None => false,
                    Some("all") => true,
                    Some(_) => return Err(IdeError::invalid("states is \"all\", or left out for one state")),
                };
                let to = CopyTo { page: self.page()?, title: self.title.clone(), option: self.option.clone() };
                plan_copy(root, book, &from.parse()?, all, &to)
            }
            (None, Some(at), None) => {
                let change = Change::Edit {
                    spot: at.parse()?,
                    edits: self.edits.clone(),
                    css: self.css.clone(),
                    as_state: self.as_state.clone(),
                };
                plan_change(root, book, &change)
            }
            (None, None, Some(title)) => {
                let (Some(width), Some(height)) = (self.width, self.height) else {
                    return Err(IdeError::invalid("A new frame needs width and height"));
                };
                let parts = match (&self.html, self.parts.is_empty()) {
                    (Some(html), true) => vec![Part::Html(html.clone())],
                    (None, false) => self.parts.clone(),
                    _ => return Err(IdeError::invalid("A new frame is made of html or of parts")),
                };
                let frame = NewFrame {
                    page: self.page()?,
                    title: title.clone(),
                    width,
                    height,
                    parts,
                    around: self.around.clone(),
                    css: self.css.clone(),
                    becomes: self.becomes.clone(),
                    option: self.option.clone(),
                    state: self.state.clone(),
                };
                plan_change(root, book, &Change::New(frame))
            }
            _ => Err(IdeError::invalid("Say one of copy, at or new")),
        }
    }

    fn page(&self) -> IdeResult<String> {
        self.page.clone().ok_or_else(|| IdeError::invalid("Say which page: its id, or the title of a new one"))
    }
}

// Finding

/// The page, frame and state a spot names.
pub(crate) fn state_at<'a>(
    book: &'a DesignBook,
    spot: &Spot,
) -> IdeResult<(&'a DesignPage, &'a DesignFrame, &'a DesignFrameState)> {
    let page = page_at(book, &spot.page)?;
    let frames = || book.frames.iter().filter(|f| f.page == page.id);
    let frame = frames().find(|f| f.name() == spot.frame).ok_or_else(|| {
        let there: Vec<&str> = frames().map(DesignFrame::name).take(12).collect();
        IdeError::not_found(format!("{} has no frame {}. It has: {}", page.id, spot.frame, there.join(", ")))
    })?;
    let state = match &spot.state {
        Some(id) => frame.states.iter().find(|s| s.id == *id),
        None => frame.states.first(),
    };
    let state = state.ok_or_else(|| {
        let there: Vec<&str> = frame.states.iter().map(|s| s.id.as_str()).collect();
        IdeError::not_found(format!("{} has no state of that name. It has: {}", frame.id, there.join(", ")))
    })?;
    Ok((page, frame, state))
}

pub(crate) fn page_at<'a>(book: &'a DesignBook, id: &str) -> IdeResult<&'a DesignPage> {
    let page = book.pages.iter().find(|p| p.id == id);
    let page = page.ok_or_else(|| IdeError::not_found(format!("The design book has no page {id}")))?;
    match &page.problem {
        Some(_) => Err(IdeError::invalid(format!(
            "This page can't be read. Fix {FOLDER}/{}/page.json first.",
            files::page_folder(page.shelf, &page.id)
        ))),
        None => Ok(page),
    }
}

/// A page that may be drawn on.
pub(crate) fn next_page<'a>(book: &'a DesignBook, id: &str) -> IdeResult<&'a DesignPage> {
    let page = page_at(book, id)?;
    if page.shelf == DesignShelf::Built { Err(IdeError::invalid(ONLY_THE_CAPTURE)) } else { Ok(page) }
}

/// The page `name` means: one of Coming Next by its id or title, else a new one of that title.
fn target(book: &DesignBook, name: &str, group: Option<String>, own_styles: bool) -> IdeResult<DesignPage> {
    let name = name.trim();
    if name.is_empty() {
        return Err(IdeError::invalid("The page needs a name"));
    }
    let same = |p: &&DesignPage| p.shelf == DesignShelf::Next && p.title.eq_ignore_ascii_case(name);
    let id = if book.pages.iter().any(|p| p.id == name) {
        Some(name)
    } else {
        book.pages.iter().find(same).map(|p| p.id.as_str())
    };
    if let Some(id) = id {
        let page = next_page(book, id)?;
        if page.own_styles != own_styles {
            return Err(IdeError::invalid(
                "One of the two pages brings its own look and the other uses the product's. Draw on a new page",
            ));
        }
        return Ok(page.clone());
    }
    if is_id(name) && name.contains('-') {
        // Written like an id, so an id was meant.
        return Err(IdeError::not_found(format!("The design book has no page {name}. A new one needs a title")));
    }
    new_page(book, name, group, own_styles)
}

pub(crate) fn new_page(
    book: &DesignBook,
    title: &str,
    group: Option<String>,
    own_styles: bool,
) -> IdeResult<DesignPage> {
    let wanted = slug(title, "page");
    if wanted == WHOLE_BOOK {
        return Err(IdeError::invalid(format!(
            "A page can't be called \"{title}\": that name is kept for comments on the whole design book. Give it another title"
        )));
    }
    let last = book.pages.iter().filter(|p| p.shelf == DesignShelf::Next && p.group == group).map(|p| p.place);
    let place = last.fold(0.0, f64::max) + 10.0;
    // The name of a page that left stays its own, or its line in the history would be written over.
    let taken = |id: &str| book.pages.iter().any(|p| p.id == id) || book.left.iter().any(|l| l.page == id);
    let id = free(&wanted, taken);
    Ok(DesignPage { id, title: title.to_owned(), group, place, own_styles, ..DesignPage::default() })
}

/// Right of what is there.
fn beside(book: &DesignBook, page: &str) -> (f64, f64) {
    let frames = || book.frames.iter().filter(|f| f.page == page);
    let right = frames().map(|f| f.x + f.width + BETWEEN).fold(0.0, f64::max);
    (right, frames().next_back().map_or(0.0, |f| f.y))
}

fn free_frame(book: &DesignBook, page: &str, title: &str) -> String {
    free(&slug(title, "frame"), |id| book.frames.iter().any(|f| f.page == page && f.name() == id))
}

fn letter(option: Option<&str>) -> IdeResult<Option<String>> {
    match option.map(str::trim).filter(|o| !o.is_empty()) {
        None => Ok(None),
        Some(option) if matches!(option, "A" | "B" | "C" | "D") => Ok(Some(option.to_owned())),
        Some(_) => Err(IdeError::invalid("An option is a letter, A to D")),
    }
}

/// The state with this drawing.
fn drawn(state: DesignFrameState, html: &str) -> DesignFrameState {
    DesignFrameState {
        digest: Some(digest(html)),
        bytes: u32::try_from(html.len()).unwrap_or(u32::MAX),
        problem: None,
        ..state
    }
}

/// The drawing of a state; one that is missing is said by its name.
fn html_of(root: &Path, page: &DesignPage, frame: &DesignFrame, state: &DesignFrameState) -> IdeResult<String> {
    let path = state_file(page.shelf, &page.id, frame.name(), &state.id);
    let html = files::drawing_file(root, &path)?;
    html.ok_or_else(|| IdeError::not_found(format!("{}, state {}, has no drawing yet", frame.id, state.title)))
}

// Planning

/// A copy of a frame, or of one of its states, on a page of Coming Next.
pub fn plan_copy(root: &Path, book: &DesignBook, from: &Spot, all_states: bool, to: &CopyTo) -> IdeResult<Plan> {
    let (source, frame, state) = state_at(book, from)?;
    let page = target(book, &to.page, source.group.clone(), source.own_styles)?;
    let title = to.title.as_deref().map(str::trim).filter(|t| !t.is_empty());
    let name = free_frame(book, &page.id, title.unwrap_or(frame.name()));
    let built = source.shelf == DesignShelf::Built;

    let mut put = Vec::new();
    let mut states = Vec::new();
    for s in frame.states.iter().filter(|s| all_states || s.id == state.id) {
        let html = markup::tidy(&html_of(root, source, frame, s)?)?;
        // What a proposal was copied from goes along with it.
        let (from, first) = if built {
            (Some(format!("{}/{}", frame.id, s.id)), Some(html.clone()))
        } else {
            let first = files::drawing_file(root, &from_file(&source.id, frame.name(), &s.id))?;
            (s.from.clone().filter(|_| first.is_some()), first)
        };
        if let Some(first) = first.filter(|_| from.is_some()) {
            put.push((from_file(&page.id, &name, &s.id), first));
        }
        let copy = DesignFrameState {
            id: s.id.clone(),
            title: s.title.clone(),
            width: s.width,
            height: s.height,
            from,
            moved_on: !built && s.moved_on,
            ..DesignFrameState::default()
        };
        states.push(drawn(copy, &html));
        put.push((state_file(DesignShelf::Next, &page.id, &name, &s.id), html));
    }
    if !built && source.id != page.id {
        let theirs = page_css(root, source)?;
        if !theirs.trim().is_empty() {
            put.push((css_path(&page.id), edit::css_edit(&page_css(root, &page)?, &theirs)?));
        }
    }
    let (x, y) = beside(book, &page.id);
    let copy = DesignFrame {
        id: format!("{}/{name}", page.id),
        page: page.id.clone(),
        title: title.unwrap_or(&frame.title).to_owned(),
        x,
        y,
        width: frame.width,
        height: frame.height,
        option: letter(to.option.as_deref())?,
        becomes: if built { None } else { frame.becomes.clone() },
        states,
        ..DesignFrame::default()
    };
    Ok(Plan { page, frames: vec![copy], put })
}

fn css_path(page: &str) -> String {
    format!("{}/page.css", files::page_folder(DesignShelf::Next, page))
}

/// A changed drawing, a new state or a new frame.
pub fn plan_change(root: &Path, book: &DesignBook, change: &Change) -> IdeResult<Plan> {
    let part = |part: &Part| match part {
        Part::Html(html) => Ok(html.clone()),
        Part::Of { spot, at } => {
            let (page, frame, state) = state_at(book, &spot.parse()?)?;
            markup::piece(&html_of(root, page, frame, state)?, at)
        }
    };
    match change {
        Change::Edit { spot, edits, css, as_state } => {
            next_page(book, &spot.page)?;
            let (page, frame, state) = state_at(book, spot)?;
            let before = html_of(root, page, frame, state)?;
            let html = edit::edit_asked(&before, edits, &part)?;
            let mut put = Vec::new();
            if let Some(changed) = with_css(root, page, css.as_deref())? {
                put.push((css_path(&page.id), changed));
            }
            let mut frame = frame.clone();
            let id = match as_state.as_deref().map(str::trim) {
                Some("") => return Err(IdeError::invalid("The new state needs a title")),
                Some(title) => {
                    if frame.states.len() >= MOST_STATES {
                        return Err(IdeError::invalid(format!("A frame has at most {MOST_STATES} states")));
                    }
                    let id = free(&slug(title, "state"), |id| frame.states.iter().any(|s| s.id == id));
                    let first = files::drawing_file(root, &from_file(&page.id, frame.name(), &state.id))?;
                    if let Some(first) = &first {
                        put.push((from_file(&page.id, frame.name(), &id), first.clone()));
                    }
                    let new = DesignFrameState {
                        id: id.clone(),
                        title: title.to_owned(),
                        from: state.from.clone().filter(|_| first.is_some()),
                        ..state.clone()
                    };
                    let after = frame.states.iter().position(|s| s.id == state.id).map_or(0, |at| at + 1);
                    frame.states.insert(after, new);
                    id
                }
                None if html == before && put.is_empty() => {
                    return Err(IdeError::invalid("Nothing would change"));
                }
                None => state.id.clone(),
            };
            for s in frame.states.iter_mut().filter(|s| s.id == id) {
                *s = drawn(s.clone(), &html);
            }
            put.push((state_file(DesignShelf::Next, &page.id, frame.name(), &id), html));
            Ok(Plan { page: page.clone(), frames: vec![frame], put })
        }
        Change::New(new) => {
            let page = target(book, &new.page, None, page_look(book, &new.page))?;
            let title = new.title.trim();
            if title.is_empty() {
                return Err(IdeError::invalid("The frame needs a title"));
            }
            let sized = |side: f64| side.is_finite() && (1.0..=20_000.0).contains(&side);
            if !(sized(new.width) && sized(new.height)) {
                return Err(IdeError::invalid("A frame is between 1 and 20,000 pixels wide and high"));
            }
            let parts = new.parts.iter().map(part).collect::<IdeResult<Vec<_>>>()?;
            let html = match &new.around {
                None if parts.len() == 1 => parts.concat(),
                around => {
                    let class = around.as_deref().unwrap_or_default().replace('&', "&amp;").replace('"', "&quot;");
                    format!("<div class=\"{class}\">{}</div>", parts.concat())
                }
            };
            let html = markup::tidy(&html)?;
            let becomes = match new.becomes.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
                Some(screen) => Some(screen_name(screen)?),
                None => None,
            };
            let name = free_frame(book, &page.id, title);
            let state = new.state.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("Usual");
            let state = DesignFrameState { id: slug(state, "state"), title: state.into(), ..Default::default() };
            let mut put = Vec::new();
            if let Some(changed) = with_css(root, &page, new.css.as_deref())? {
                put.push((css_path(&page.id), changed));
            }
            put.push((state_file(DesignShelf::Next, &page.id, &name, &state.id), html.clone()));
            let (x, y) = beside(book, &page.id);
            let frame = DesignFrame {
                id: format!("{}/{name}", page.id),
                page: page.id.clone(),
                title: title.to_owned(),
                x,
                y,
                width: new.width.round(),
                height: new.height.round(),
                option: letter(new.option.as_deref())?,
                becomes,
                states: vec![drawn(state, &html)],
                ..DesignFrame::default()
            };
            Ok(Plan { page, frames: vec![frame], put })
        }
    }
}

/// Whether the page that is meant brings its own look. A new one does not.
fn page_look(book: &DesignBook, name: &str) -> bool {
    let name = name.trim();
    let meant = |p: &&DesignPage| p.id == name || p.title.eq_ignore_ascii_case(name);
    book.pages.iter().filter(|p| p.shelf == DesignShelf::Next).find(meant).is_some_and(|p| p.own_styles)
}

/// `page/frame`, as `becomes` is written.
pub(crate) fn screen_name(name: &str) -> IdeResult<String> {
    let spot: Spot = name.parse()?;
    if spot.state.is_some() {
        return Err(IdeError::invalid("A screen is named page/frame, without a state"));
    }
    Ok(spot.frame_id())
}

/// The page's styles with these rules in them; `None` when that changes nothing.
fn with_css(root: &Path, page: &DesignPage, rules: Option<&str>) -> IdeResult<Option<String>> {
    let Some(rules) = rules.filter(|rules| !rules.trim().is_empty()) else { return Ok(None) };
    let before = page_css(root, page)?;
    let after = edit::css_edit(&before, rules)?;
    Ok((after != css::tidy(&before)?).then_some(after))
}

/// The book as it is once the plan is written.
pub fn planned(book: &DesignBook, plan: &Plan) -> DesignBook {
    let mut book = book.clone();
    if !book.pages.iter().any(|p| p.id == plan.page.id) {
        book.pages.push(plan.page.clone());
    }
    for frame in &plan.frames {
        match book.frames.iter_mut().find(|f| f.id == frame.id) {
            Some(there) => there.clone_from(frame),
            None => book.frames.push(frame.clone()),
        }
    }
    book
}

/// Writes a plan to the files of the project's book.
pub fn apply(root: &Path, book: &DesignBook, plan: &Plan) -> IdeResult<()> {
    for (path, content) in &plan.put {
        files::put(root, path, content.as_bytes())?;
    }
    // Last, so that no page names a drawing that is not there.
    write_small(root, &files::page_files(&planned(book, plan), &plan.page.id)?)
}

/// Writes the files that are not as they should be.
pub(crate) fn write_small(root: &Path, files: &files::Files) -> IdeResult<()> {
    for (path, bytes) in &files.0 {
        files::put(root, path, bytes)?;
    }
    Ok(())
}
