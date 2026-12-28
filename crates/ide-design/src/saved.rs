//! The JSON files of the book: their fields in the order they are written, and the one form they have.
//!
//! Fields this version does not know stay with the object they were on. In the book they are kept by
//! `path#place` ([`crate::DesignBook::unknown`]), so an older app does not drop what a newer one wrote.

use crate::WHOLE_BOOK;
use crate::model::*;
use ide_core::{IdeError, IdeResult};
use serde::de::{DeserializeOwned, Error as _};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use std::collections::BTreeMap;
use std::io::{self, Write};

pub type Rest = BTreeMap<String, Value>;
pub type Unknown = BTreeMap<String, Rest>;

pub const FORMAT: u32 = 2;

/// The entries' files and the kind each one holds.
pub const ENTRIES: [(&str, DesignKind); 6] = [
    ("colours", DesignKind::Colour),
    ("type", DesignKind::Type),
    ("spacing", DesignKind::Spacing),
    ("components", DesignKind::Component),
    ("screens", DesignKind::Screen),
    ("assets", DesignKind::Asset),
];

/// Takes the unknown fields of one file out of its objects and puts them back.
struct Place<'a> {
    path: &'a str,
}

impl Place<'_> {
    fn key(&self, place: &str) -> String {
        format!("{}#{place}", self.path)
    }
    fn keep(&self, unknown: &mut Unknown, place: &str, rest: Rest) {
        if !rest.is_empty() {
            unknown.insert(self.key(place), rest);
        }
    }
    fn kept(&self, unknown: &Unknown, place: &str) -> Rest {
        unknown.get(&self.key(place)).cloned().unwrap_or_default()
    }
}

// ---------------------------------------------------------------------------------------------
// Values

fn number<S: Serializer>(value: f64, to: S) -> Result<S::Ok, S::Error> {
    // Whole numbers have no ".0", and those above this one have no exact form anyway.
    if value.fract() == 0.0 && value.abs() < 9e15 { to.serialize_i64(value as i64) } else { to.serialize_f64(value) }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[serde(transparent)]
pub struct Number(pub f64);
impl Serialize for Number {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        number(self.0, to)
    }
}

/// A place or a size on the canvas: always whole.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Whole(pub f64);
impl Serialize for Whole {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        number(self.0.round(), to)
    }
}
impl<'de> Deserialize<'de> for Whole {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        f64::deserialize(from).map(|n| Self(n.round()))
    }
}

/// A moment, written in UTC to the second and held in milliseconds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Moment(pub f64);
impl Serialize for Moment {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        let second = (self.0 / 1000.0).floor() as i64;
        to.collect_str(&jiff::Timestamp::from_second(second).unwrap_or(jiff::Timestamp::UNIX_EPOCH))
    }
}
impl<'de> Deserialize<'de> for Moment {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        let text = String::deserialize(from)?;
        let at: jiff::Timestamp = text.parse().map_err(|_| D::Error::custom(format!("\"{text}\" is not a time")))?;
        Ok(Self(at.as_second() as f64 * 1000.0))
    }
}

fn unsaid(text: &Option<String>) -> bool {
    text.as_ref().is_none_or(String::is_empty)
}
fn said(text: Option<String>) -> Option<String> {
    text.filter(|t| !t.is_empty())
}
fn no(value: &bool) -> bool {
    !value
}

// ---------------------------------------------------------------------------------------------
// The files

#[derive(Serialize, Deserialize)]
pub struct SavedBook {
    pub format: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    groups: Vec<SavedGroup>,
    /// Without it: a command when there is a `capture`, else pictures.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    built: Option<DesignBuiltBy>,
    #[serde(default, skip_serializing_if = "unsaid")]
    capture: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    samples: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    foundations: Option<Foundations>,
    #[serde(default, rename = "foundationsLeft", skip_serializing_if = "Vec::is_empty")]
    foundations_left: Vec<DesignFoundationsLeft>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Foundations {
    /// The colours, type and spacing of the project were read into the entries.
    Read,
}

/// `screens/<page>/<frame>.json`.
#[derive(Serialize, Deserialize)]
pub struct SavedScreen {
    title: String,
    page: String,
    #[serde(default, skip_serializing_if = "unsaid")]
    group: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    row: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    caption: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    place: Option<Number>,
    address: String,
    width: Whole,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    height: Option<Whole>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    part: Option<SavedPart>,
    states: Vec<SavedScreenState>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedPart {
    role: String,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    nth: Option<u32>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedScreenState {
    id: String,
    title: String,
    #[serde(default, skip_serializing_if = "unsaid")]
    address: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    width: Option<Whole>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    height: Option<Whole>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    steps: Vec<SavedStep>,
    #[serde(flatten)]
    rest: Rest,
}

/// Every step's fields together, so that one that lacks its own is told by name.
#[derive(Serialize, Deserialize)]
struct SavedStep {
    #[serde(rename = "do")]
    does: Does,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    nth: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Does {
    Click,
    Fill,
    Press,
    Wait,
}

/// The moment every page believes it is, unless `screens/open.json` says another.
pub const CLOCK: &str = "2026-01-15T10:00:00Z";

fn usual_clock(clock: &Option<String>) -> bool {
    clock.as_deref().is_none_or(|c| c.is_empty() || c == CLOCK)
}

/// `screens/open.json`.
#[derive(Serialize, Deserialize)]
pub struct SavedOpening {
    #[serde(default, skip_serializing_if = "unsaid")]
    run: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    scheme: Option<DesignScheme>,
    #[serde(default, skip_serializing_if = "usual_clock")]
    clock: Option<String>,
    #[serde(default, skip_serializing_if = "no")]
    fresh: bool,
    #[serde(flatten)]
    rest: Rest,
}

/// A group or a row.
#[derive(Serialize, Deserialize)]
struct SavedGroup {
    id: String,
    title: String,
    #[serde(default, skip_serializing_if = "unsaid")]
    story: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    parts: Vec<SavedTitle>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedTitle {
    id: String,
    title: String,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedPage {
    title: String,
    #[serde(default, skip_serializing_if = "unsaid")]
    group: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    part: Option<String>,
    #[serde(default)]
    place: Number,
    #[serde(default, skip_serializing_if = "no")]
    own_styles: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    rows: Vec<SavedTitle>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    frames: Vec<SavedFrame>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    choice: Option<SavedChoice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    task: Option<SavedTask>,
    #[serde(default, skip_serializing_if = "unsaid")]
    copy_of: Option<String>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedFrame {
    id: String,
    title: String,
    #[serde(default, skip_serializing_if = "unsaid")]
    caption: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    row: Option<String>,
    x: Whole,
    y: Whole,
    width: Whole,
    height: Whole,
    #[serde(default, skip_serializing_if = "unsaid")]
    option: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    entry: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    becomes: Option<String>,
    states: Vec<SavedState>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedState {
    id: String,
    title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    width: Option<Whole>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    height: Option<Whole>,
    #[serde(default, skip_serializing_if = "unsaid")]
    from: Option<String>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedChoice {
    question: String,
    options: Vec<SavedOption>,
    #[serde(default, skip_serializing_if = "unsaid")]
    chosen: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    by: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    note: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    mix: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    at: Option<Moment>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedOption {
    letter: String,
    title: String,
    #[serde(default)]
    tradeoff: String,
    #[serde(default, skip_serializing_if = "no")]
    pick: bool,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedTask {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    factory: String,
    title: String,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
pub struct SavedComment {
    #[serde(default, skip_serializing_if = "unsaid")]
    frame: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    state: Option<String>,
    x: Number,
    y: Number,
    #[serde(default)]
    about: CommentState,
    messages: Vec<SavedNote>,
    #[serde(flatten)]
    rest: Rest,
}

/// A comment on the book itself: about an entry, and without a place.
#[derive(Serialize, Deserialize)]
pub struct SavedBookComment {
    #[serde(default, skip_serializing_if = "unsaid")]
    entry: Option<String>,
    #[serde(default)]
    about: CommentState,
    messages: Vec<SavedNote>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedNote {
    by: String,
    at: Moment,
    text: String,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
pub struct SavedEntry {
    id: String,
    name: String,
    state: DesignState,
    #[serde(default, skip_serializing_if = "unsaid")]
    value: Option<String>,
    #[serde(default, skip_serializing_if = "unsaid")]
    frame: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    uses: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    width: Option<u32>,
    #[serde(default, skip_serializing_if = "unsaid")]
    path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    made: Option<Made>,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Made {
    Capture,
}

#[derive(Serialize, Deserialize)]
pub struct SavedLeft {
    title: String,
    why: LeftWhy,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    became: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    task: Option<SavedLeftTask>,
    on: String,
    #[serde(flatten)]
    rest: Rest,
}

#[derive(Serialize, Deserialize)]
struct SavedLeftTask {
    title: String,
    #[serde(flatten)]
    rest: Rest,
}

// ---------------------------------------------------------------------------------------------
// Between the files and the book

impl SavedBook {
    pub fn of(book: &DesignBook, path: &str) -> Self {
        let at = Place { path };
        let part = |g: &DesignGroup, p: &DesignRow| SavedTitle {
            rest: at.kept(&book.unknown, &format!("groups/{}/parts/{}", g.id, p.id)),
            id: p.id.clone(),
            title: p.title.clone(),
        };
        let groups = book.groups.iter().map(|g| SavedGroup {
            rest: at.kept(&book.unknown, &format!("groups/{}", g.id)),
            id: g.id.clone(),
            title: g.title.clone(),
            story: said(g.story.clone()),
            parts: g.parts.iter().map(|p| part(g, p)).collect(),
        });
        Self {
            format: FORMAT,
            groups: groups.collect(),
            built: (book.built_said || book.built_by != DesignBuiltBy::usual(book.capture.as_deref()))
                .then_some(book.built_by),
            capture: said(book.capture.clone()),
            samples: book.samples.clone(),
            foundations: book.foundations_read.then_some(Foundations::Read),
            foundations_left: book.foundations_left.clone(),
            rest: at.kept(&book.unknown, ""),
        }
    }

    pub fn put_into(self, book: &mut DesignBook, path: &str) {
        let at = Place { path };
        for g in self.groups {
            at.keep(&mut book.unknown, &format!("groups/{}", g.id), g.rest);
            let mut parts = Vec::with_capacity(g.parts.len());
            for p in g.parts {
                at.keep(&mut book.unknown, &format!("groups/{}/parts/{}", g.id, p.id), p.rest);
                parts.push(DesignRow { id: p.id, title: p.title });
            }
            book.groups.push(DesignGroup { id: g.id, title: g.title, story: said(g.story), parts });
        }
        at.keep(&mut book.unknown, "", self.rest);
        book.capture = said(self.capture);
        book.built_said = self.built.is_some();
        book.built_by = self.built.unwrap_or_else(|| DesignBuiltBy::usual(book.capture.as_deref()));
        book.samples = self.samples;
        book.foundations_read = self.foundations.is_some();
        book.foundations_left = self.foundations_left;
    }
}

impl SavedScreen {
    /// `there`: the file it takes the place of, whose unknown fields it keeps.
    pub fn of(screen: &DesignScreen, there: Option<Self>) -> Self {
        let (mut rest, mut part_rest, mut states) = (Rest::new(), Rest::new(), Vec::new());
        if let Some(there) = there {
            rest = there.rest;
            part_rest = there.part.map(|p| p.rest).unwrap_or_default();
            states = there.states;
        }
        let state = |s: &DesignScreenState| {
            let there = states.iter().position(|t| t.id == s.id).map(|at| states.swap_remove(at));
            let (rest, steps) = there.map(|t| (t.rest, t.steps)).unwrap_or_default();
            SavedScreenState {
                id: s.id.clone(),
                title: s.title.clone(),
                address: said(s.address.clone()),
                width: s.width.map(Whole),
                height: s.height.map(Whole),
                steps: SavedStep::all_of(&s.steps, steps),
                rest,
            }
        };
        Self {
            states: screen.states.iter().map(state).collect(),
            title: screen.title.clone(),
            page: screen.page.clone(),
            group: said(screen.group.clone()),
            row: said(screen.row.clone()),
            caption: said(screen.caption.clone()),
            place: screen.place.map(Number),
            address: screen.address.clone(),
            width: Whole(screen.width),
            height: screen.height.map(Whole),
            part: screen.part.as_ref().map(|p| SavedPart {
                role: p.role.clone(),
                name: p.name.clone(),
                nth: p.nth,
                rest: part_rest,
            }),
            rest,
        }
    }

    pub fn read(self, id: &str) -> Result<DesignScreen, String> {
        let states = self.states.into_iter().map(SavedScreenState::read).collect::<Result<_, _>>()?;
        Ok(DesignScreen {
            id: id.to_owned(),
            title: self.title,
            page: self.page,
            group: said(self.group),
            row: said(self.row),
            caption: said(self.caption),
            place: self.place.map(|p| p.0),
            address: self.address,
            width: self.width.0,
            height: self.height.map(|h| h.0),
            part: self.part.map(|p| DesignTarget { role: p.role, name: p.name, nth: p.nth }),
            states,
            problem: None,
        })
    }

    /// Where the file has fields this version does not know, and their names.
    pub fn unknown(&self) -> Vec<(String, Vec<String>)> {
        let mut all = vec![(String::new(), &self.rest)];
        all.extend(self.part.iter().map(|p| ("part".to_owned(), &p.rest)));
        for s in &self.states {
            all.push((format!("states/{}", s.id), &s.rest));
            let steps = s.steps.iter().enumerate();
            all.extend(steps.map(|(i, step)| (format!("states/{}/steps/{}", s.id, i + 1), &step.rest)));
        }
        let some = all.into_iter().filter(|(_, rest)| !rest.is_empty());
        some.map(|(place, rest)| (place, rest.keys().cloned().collect())).collect()
    }
}

impl SavedScreenState {
    fn read(self) -> Result<DesignScreenState, String> {
        let steps = self.steps.into_iter().enumerate().map(|(i, step)| {
            step.read().map_err(|what| format!("states, {}: step {} needs a \"{what}\".", self.id, i + 1))
        });
        Ok(DesignScreenState {
            steps: steps.collect::<Result<_, _>>()?,
            id: self.id,
            title: self.title,
            address: said(self.address),
            width: self.width.map(|w| w.0),
            height: self.height.map(|h| h.0),
        })
    }
}

impl SavedStep {
    fn all_of(steps: &[DesignStep], there: Vec<Self>) -> Vec<Self> {
        let mut there = there.into_iter();
        let step = |step: &DesignStep| {
            let mut saved = Self {
                does: Does::Click,
                role: None,
                name: None,
                nth: None,
                key: None,
                text: None,
                rest: there.next().map(|t| t.rest).unwrap_or_default(),
            };
            let target = match step {
                DesignStep::Click(target) => Some(target),
                DesignStep::Wait(target) => {
                    saved.does = Does::Wait;
                    Some(target)
                }
                DesignStep::Fill { target, text } => {
                    (saved.does, saved.text) = (Does::Fill, Some(text.clone()));
                    Some(target)
                }
                DesignStep::Press { key } => {
                    (saved.does, saved.key) = (Does::Press, Some(key.clone()));
                    None
                }
            };
            if let Some(target) = target {
                (saved.role, saved.name) = (Some(target.role.clone()), Some(target.name.clone()));
                saved.nth = target.nth;
            }
            saved
        };
        steps.iter().map(step).collect()
    }

    /// Else the name of the field it lacks.
    fn read(self) -> Result<DesignStep, &'static str> {
        if self.does == Does::Press {
            return Ok(DesignStep::Press { key: self.key.ok_or("key")? });
        }
        let target = DesignTarget { role: self.role.ok_or("role")?, name: self.name.ok_or("name")?, nth: self.nth };
        Ok(match self.does {
            Does::Fill => DesignStep::Fill { target, text: self.text.ok_or("text")? },
            Does::Wait => DesignStep::Wait(target),
            _ => DesignStep::Click(target),
        })
    }
}

impl SavedOpening {
    pub fn of(opening: &DesignOpening) -> Self {
        Self {
            run: said(opening.run.clone()),
            scheme: opening.scheme,
            clock: said(opening.clock.clone()),
            fresh: opening.fresh,
            rest: Rest::new(),
        }
    }

    pub fn read(self) -> DesignOpening {
        // The usual one has one way to be said.
        let clock = if usual_clock(&self.clock) { None } else { self.clock };
        DesignOpening { run: said(self.run), scheme: self.scheme, clock, fresh: self.fresh }
    }

    pub fn unknown(&self) -> Vec<String> {
        self.rest.keys().cloned().collect()
    }
}

impl SavedPage {
    pub fn of<'a>(
        page: &DesignPage,
        frames: impl Iterator<Item = &'a DesignFrame>,
        unknown: &Unknown,
        path: &str,
    ) -> Self {
        let at = Place { path };
        let rows = page.rows.iter().map(|r| SavedTitle {
            rest: at.kept(unknown, &format!("rows/{}", r.id)),
            id: r.id.clone(),
            title: r.title.clone(),
        });
        let choice = page.choice.as_ref().map(|c| SavedChoice {
            question: c.question.clone(),
            options: c.options.iter().map(|o| SavedOption::of(o, unknown, &at)).collect(),
            chosen: said(c.chosen.clone()),
            by: said(c.by.clone()),
            note: said(c.note.clone()),
            mix: said(c.mix.clone()),
            at: c.at_ms.map(Moment),
            rest: at.kept(unknown, "choice"),
        });
        let task = page.task.as_ref().map(|t| SavedTask {
            factory: t.factory.clone(),
            title: t.title.clone(),
            rest: at.kept(unknown, "task"),
        });
        Self {
            title: page.title.clone(),
            group: said(page.group.clone()),
            part: said(page.part.clone()),
            place: Number(page.place),
            own_styles: page.own_styles,
            rows: rows.collect(),
            frames: frames.map(|f| SavedFrame::of(f, unknown, &at)).collect(),
            choice,
            task,
            copy_of: said(page.copy_of.clone()),
            rest: at.kept(unknown, ""),
        }
    }

    /// The page `id` of `shelf` with its frames, their drawings still to be looked at.
    pub fn read(
        self,
        id: &str,
        shelf: DesignShelf,
        unknown: &mut Unknown,
        path: &str,
    ) -> (DesignPage, Vec<DesignFrame>) {
        let at = Place { path };
        let mut rows = Vec::new();
        for r in self.rows {
            at.keep(unknown, &format!("rows/{}", r.id), r.rest);
            rows.push(DesignRow { id: r.id, title: r.title });
        }
        let frames = self.frames.into_iter().map(|f| f.read(id, unknown, &at)).collect();
        let choice = self.choice.map(|c| {
            at.keep(unknown, "choice", c.rest);
            let chosen = said(c.chosen);
            DesignChoice {
                question: c.question,
                options: c.options.into_iter().map(|o| o.read(unknown, &at)).collect(),
                state: if chosen.is_some() { ChoiceState::Chosen } else { ChoiceState::Open },
                chosen,
                by: said(c.by),
                note: said(c.note),
                mix: said(c.mix),
                at_ms: c.at.map(|at| at.0),
            }
        });
        let task = self.task.map(|t| {
            at.keep(unknown, "task", t.rest);
            DesignTask { number: None, title: t.title, factory: t.factory }
        });
        at.keep(unknown, "", self.rest);
        let page = DesignPage {
            id: id.to_owned(),
            shelf,
            title: self.title,
            group: said(self.group),
            place: self.place.0,
            own_styles: self.own_styles,
            rows,
            choice,
            task,
            built: None,
            standing: None,
            copy_of: said(self.copy_of),
            problem: None,
            part: said(self.part),
            approval: None,
            differences: 0,
        };
        (page, frames)
    }
}

impl SavedOption {
    fn of(option: &ChoiceOption, unknown: &Unknown, at: &Place<'_>) -> Self {
        Self {
            letter: option.letter.clone(),
            title: option.title.clone(),
            tradeoff: option.tradeoff.clone(),
            pick: option.pick,
            rest: at.kept(unknown, &format!("choice/options/{}", option.letter)),
        }
    }
    fn read(self, unknown: &mut Unknown, at: &Place<'_>) -> ChoiceOption {
        at.keep(unknown, &format!("choice/options/{}", self.letter), self.rest);
        ChoiceOption { letter: self.letter, title: self.title, tradeoff: self.tradeoff, pick: self.pick }
    }
}

impl SavedFrame {
    fn of(frame: &DesignFrame, unknown: &Unknown, at: &Place<'_>) -> Self {
        let id = frame.name();
        let states = frame.states.iter().map(|s| SavedState {
            id: s.id.clone(),
            title: s.title.clone(),
            width: s.width.map(Whole),
            height: s.height.map(Whole),
            from: said(s.from.clone()),
            rest: at.kept(unknown, &format!("frames/{id}/states/{}", s.id)),
        });
        Self {
            id: id.to_owned(),
            title: frame.title.clone(),
            caption: said(frame.caption.clone()),
            row: said(frame.row.clone()),
            x: Whole(frame.x),
            y: Whole(frame.y),
            width: Whole(frame.width),
            height: Whole(frame.height),
            option: said(frame.option.clone()),
            entry: said(frame.entry.clone()),
            becomes: said(frame.becomes.clone()),
            states: states.collect(),
            rest: at.kept(unknown, &format!("frames/{id}")),
        }
    }

    fn read(self, page: &str, unknown: &mut Unknown, at: &Place<'_>) -> DesignFrame {
        let mut states = Vec::new();
        for s in self.states {
            at.keep(unknown, &format!("frames/{}/states/{}", self.id, s.id), s.rest);
            states.push(DesignFrameState {
                id: s.id,
                title: s.title,
                width: s.width.map(|w| w.0),
                height: s.height.map(|h| h.0),
                from: said(s.from),
                ..DesignFrameState::default()
            });
        }
        at.keep(unknown, &format!("frames/{}", self.id), self.rest);
        DesignFrame {
            id: format!("{page}/{}", self.id),
            page: page.to_owned(),
            title: self.title,
            caption: said(self.caption),
            row: said(self.row),
            x: self.x.0,
            y: self.y.0,
            width: self.width.0,
            height: self.height.0,
            option: said(self.option),
            entry: said(self.entry),
            becomes: said(self.becomes),
            states,
            holder: None,
        }
    }
}

impl SavedComment {
    pub fn of(comment: &DesignComment, unknown: &Unknown, path: &str) -> Self {
        let at = Place { path };
        Self {
            // On its page a frame has a short name.
            frame: comment.frame.as_ref().map(|f| f.rsplit('/').next().unwrap_or(f).to_owned()),
            state: said(comment.frame_state.clone()),
            x: Number(comment.x),
            y: Number(comment.y),
            about: comment.state,
            messages: SavedNote::all_of(comment, unknown, &at),
            rest: at.kept(unknown, ""),
        }
    }

    pub fn read(self, id: &str, page: &str, unknown: &mut Unknown, path: &str) -> DesignComment {
        let at = Place { path };
        let messages = SavedNote::read(self.messages, unknown, &at);
        at.keep(unknown, "", self.rest);
        DesignComment {
            id: id.to_owned(),
            page: page.to_owned(),
            frame: said(self.frame).map(|f| format!("{page}/{f}")),
            frame_state: said(self.state),
            number: 0,
            x: self.x.0,
            y: self.y.0,
            state: self.about,
            messages,
        }
    }
}

impl SavedBookComment {
    pub fn of(comment: &DesignComment, unknown: &Unknown, path: &str) -> Self {
        let at = Place { path };
        Self {
            entry: said(comment.frame.clone()),
            about: comment.state,
            messages: SavedNote::all_of(comment, unknown, &at),
            rest: at.kept(unknown, ""),
        }
    }

    pub fn read(self, id: &str, unknown: &mut Unknown, path: &str) -> DesignComment {
        let at = Place { path };
        let messages = SavedNote::read(self.messages, unknown, &at);
        at.keep(unknown, "", self.rest);
        DesignComment {
            id: id.to_owned(),
            page: WHOLE_BOOK.to_owned(),
            frame: said(self.entry),
            frame_state: None,
            number: 0,
            x: 0.5,
            y: 0.5,
            state: self.about,
            messages,
        }
    }
}

impl SavedNote {
    fn all_of(comment: &DesignComment, unknown: &Unknown, at: &Place<'_>) -> Vec<Self> {
        let notes = comment.messages.iter().enumerate().map(|(i, m)| Self {
            by: m.by.clone(),
            at: Moment(m.at_ms),
            text: m.text.clone(),
            rest: at.kept(unknown, &format!("messages/{i}")),
        });
        notes.collect()
    }

    fn read(saved: Vec<Self>, unknown: &mut Unknown, at: &Place<'_>) -> Vec<DesignNote> {
        let mut notes = Vec::new();
        for (i, m) in saved.into_iter().enumerate() {
            at.keep(unknown, &format!("messages/{i}"), m.rest);
            notes.push(DesignNote { by: m.by, at_ms: m.at.0, text: m.text });
        }
        notes
    }
}

impl SavedEntry {
    pub fn of(entry: &DesignEntry, unknown: &Unknown, path: &str) -> Self {
        Self {
            id: entry.id.clone(),
            name: entry.name.clone(),
            state: entry.state,
            value: said(entry.value.clone()),
            frame: said(entry.frame.clone()),
            uses: entry.uses.clone(),
            width: entry.width,
            path: said(entry.path.clone()),
            made: entry.captured.then_some(Made::Capture),
            rest: Place { path }.kept(unknown, &entry.id),
        }
    }

    pub fn read(self, kind: DesignKind, unknown: &mut Unknown, path: &str) -> DesignEntry {
        Place { path }.keep(unknown, &self.id, self.rest);
        DesignEntry {
            id: self.id,
            kind,
            name: self.name,
            state: self.state,
            value: said(self.value),
            frame: said(self.frame),
            uses: self.uses,
            width: self.width,
            path: said(self.path),
            captured: self.made.is_some(),
            versions: Vec::new(),
        }
    }
}

impl SavedLeft {
    pub fn of(left: &DesignLeft, unknown: &Unknown, path: &str) -> Self {
        let at = Place { path };
        let task = |title: &String| SavedLeftTask { title: title.clone(), rest: at.kept(unknown, "task") };
        Self {
            title: left.title.clone(),
            why: left.why,
            became: left.became.clone(),
            task: left.task.as_ref().map(task),
            on: left.on.clone(),
            rest: at.kept(unknown, ""),
        }
    }

    pub fn read(self, page: &str, unknown: &mut Unknown, path: &str) -> DesignLeft {
        let at = Place { path };
        at.keep(unknown, "", self.rest);
        let task = self.task.map(|t| {
            at.keep(unknown, "task", t.rest);
            t.title
        });
        DesignLeft { page: page.to_owned(), title: self.title, why: self.why, became: self.became, task, on: self.on }
    }
}

// ---------------------------------------------------------------------------------------------
// The one form

pub const CONFLICT: &str = "Git left a conflict in this file.";

pub fn has_conflict(text: &str) -> bool {
    text.lines().any(|l| l.starts_with("<<<<<<< ")) && text.lines().any(|l| l.starts_with(">>>>>>> "))
}

/// Reads a JSON file of the book, or says why it can't be read.
pub fn parse<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, String> {
    serde_json::from_slice(bytes).map_err(|e| {
        if has_conflict(&String::from_utf8_lossy(bytes)) {
            CONFLICT.to_owned()
        } else {
            format!("It can't be read: {e}")
        }
    })
}

fn internal(e: impl std::fmt::Display) -> IdeError {
    IdeError::internal(e.to_string())
}

/// Two spaces per level, and what holds only plain values on one line.
pub fn pretty(value: &impl Serialize) -> IdeResult<Vec<u8>> {
    let text = serde_json::to_string_pretty(value).map_err(internal)?;
    let lines: Vec<&str> = text.lines().collect();
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    while at < lines.len() {
        let line = lines[at];
        out.push_str(line);
        let plain = if at > 0 && opens(line) {
            let end = at + 1 + lines[at + 1..].iter().take_while(|l| !opens(l) && !closes(l)).count();
            lines.get(end).filter(|l| closes(l)).map(|_| end)
        } else {
            None
        };
        if let Some(end) = plain {
            let gap = if line.ends_with('{') { " " } else { "" };
            let values: Vec<&str> = lines[at + 1..end].iter().map(|l| l.trim_start()).collect();
            out.push_str(gap);
            out.push_str(&values.join(" "));
            out.push_str(gap);
            out.push_str(lines[end].trim_start());
            at = end;
        }
        out.push('\n');
        at += 1;
    }
    Ok(out.into_bytes())
}

/// A text ends in a quote, so only a list or an object that begins on this line ends like this.
fn opens(line: &str) -> bool {
    line.ends_with(['{', '['])
}

fn closes(line: &str) -> bool {
    line.trim_start().starts_with(['}', ']'])
}

/// A list with one item per line.
pub fn line_by_line(items: &[impl Serialize]) -> IdeResult<Vec<u8>> {
    let mut out = b"[".to_vec();
    for (i, item) in items.iter().enumerate() {
        out.extend_from_slice(if i == 0 { b"\n  " } else { b",\n  " });
        item.serialize(&mut serde_json::Serializer::with_formatter(&mut out, OneLine)).map_err(internal)?;
    }
    out.extend_from_slice(if items.is_empty() { b"]\n" } else { b"\n]\n" });
    Ok(out)
}

/// One line with the spaces a person would write.
struct OneLine;

impl serde_json::ser::Formatter for OneLine {
    fn begin_array_value<W: ?Sized + Write>(&mut self, out: &mut W, first: bool) -> io::Result<()> {
        if first { Ok(()) } else { out.write_all(b", ") }
    }
    fn begin_object_key<W: ?Sized + Write>(&mut self, out: &mut W, first: bool) -> io::Result<()> {
        out.write_all(if first { b" " } else { b", " })
    }
    fn begin_object_value<W: ?Sized + Write>(&mut self, out: &mut W) -> io::Result<()> {
        out.write_all(b": ")
    }
    fn end_object<W: ?Sized + Write>(&mut self, out: &mut W) -> io::Result<()> {
        out.write_all(b" }")
    }
}

/// A JSON file of the book in its written form. `None` when `path` names none of the book's.
pub fn json(path: &str, bytes: &[u8]) -> Option<Result<Vec<u8>, String>> {
    fn again<T: DeserializeOwned + Serialize>(bytes: &[u8]) -> Result<Vec<u8>, String> {
        pretty(&parse::<T>(bytes)?).map_err(|e| e.message)
    }
    let parts: Vec<&str> = path.split('/').collect();
    Some(match parts[..] {
        ["book.json"] => again::<SavedBook>(bytes),
        ["built" | "next", _, "page.json"] => again::<SavedPage>(bytes),
        ["built" | "next", _, "comments", name] if name.ends_with(".json") => again::<SavedComment>(bytes),
        ["comments", name] if name.ends_with(".json") => again::<SavedBookComment>(bytes),
        ["screens", "open.json"] => again::<SavedOpening>(bytes),
        ["screens", _, name] if name.ends_with(".json") => again::<SavedScreen>(bytes),
        ["left", name] if name.ends_with(".json") => again::<SavedLeft>(bytes),
        ["entries", name] if ENTRIES.iter().any(|(stem, _)| name.strip_suffix(".json") == Some(*stem)) => {
            parse::<Vec<SavedEntry>>(bytes).and_then(|mut entries| {
                entries.sort_by(|a, b| a.id.cmp(&b.id));
                line_by_line(&entries).map_err(|e| e.message)
            })
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn text(bytes: Vec<u8>) -> String {
        String::from_utf8(bytes).unwrap()
    }

    #[test]
    fn plain_values_share_a_line() {
        let value = json!({"a": [{"b": 1, "c": "ends in {"}, {"b": []}], "d": ["x", "y ["], "e": {"f": {"g": 1}}});
        let want = "{\n  \"a\": [\n    { \"b\": 1, \"c\": \"ends in {\" },\n    { \"b\": [] }\n  ],\n  \"d\": [\"x\", \"y [\"],\n  \"e\": {\n    \"f\": { \"g\": 1 }\n  }\n}\n";
        assert_eq!(text(pretty(&value).unwrap()), want);
        assert_eq!(text(pretty(&json!({"a": 1})).unwrap()), "{\n  \"a\": 1\n}\n");
    }

    #[test]
    fn an_entry_has_one_line() {
        let bytes = br##"[{"id":"b","name":"B","state":"inUse","uses":["a","c"],"later":{"x":1}},{"id":"a","name":"A","state":"proposed","value":"#345"}]"##;
        let want = "[\n  { \"id\": \"a\", \"name\": \"A\", \"state\": \"proposed\", \"value\": \"#345\" },\n  { \"id\": \"b\", \"name\": \"B\", \"state\": \"inUse\", \"uses\": [\"a\", \"c\"], \"later\": { \"x\": 1 } }\n]\n";
        let once = json("entries/colours.json", bytes).unwrap().unwrap();
        assert_eq!(text(once.clone()), want);
        assert_eq!(json("entries/colours.json", &once).unwrap().unwrap(), once);
        assert!(json("entries/other.json", bytes).is_none());
    }

    #[test]
    fn values_have_one_form() {
        let page = br#"{"title":"T","place":1.0,"rows":[],"ownStyles":false,"frames":[{"id":"a","title":"A","caption":"","x":1.4,"y":-0.4,"width":10,"height":20.0,"states":[{"id":"usual","title":"Usual"}]}]}"#;
        let page = text(json("next/p/page.json", page).unwrap().unwrap());
        assert!(
            page.contains("\"place\": 1,\n") && page.contains("\"x\": 1,\n") && page.contains("\"y\": 0,\n"),
            "{page}"
        );
        assert!(!page.contains("rows") && !page.contains("ownStyles") && !page.contains("caption"), "{page}");
        let comment = br#"{"x":0.25,"y":1,"messages":[{"by":"You","at":"2026-01-15T11:00:00.7+01:00","text":"Hi"}]}"#;
        let comment = text(json("next/p/comments/c-0a1b2c3d.json", comment).unwrap().unwrap());
        assert!(comment.contains("\"x\": 0.25,") && comment.contains("\"about\": \"open\""), "{comment}");
        assert!(comment.contains("\"at\": \"2026-01-15T10:00:00Z\""), "{comment}");
    }

    #[test]
    fn a_screen_has_one_form() {
        let loose = br#"{"states":[{"title":"Usual","id":"usual","steps":[{"text":"","name":"Find","role":"textbox","do":"fill","later":1}]}],"width":1280.0,"address":"/orders","group":"","page":"Orders","title":"Orders","mood":"calm"}"#;
        let want = "{\n  \"title\": \"Orders\",\n  \"page\": \"Orders\",\n  \"address\": \"/orders\",\n  \"width\": 1280,\n  \"states\": [\n    {\n      \"id\": \"usual\",\n      \"title\": \"Usual\",\n      \"steps\": [\n        { \"do\": \"fill\", \"role\": \"textbox\", \"name\": \"Find\", \"text\": \"\", \"later\": 1 }\n      ]\n    }\n  ],\n  \"mood\": \"calm\"\n}\n";
        let once = json("screens/orders/list.json", loose).unwrap().unwrap();
        assert_eq!(text(once.clone()), want);
        assert_eq!(json("screens/orders/list.json", &once).unwrap().unwrap(), once);
    }

    #[test]
    fn what_is_usual_is_not_written() {
        let said = |bytes: &[u8]| text(json("screens/open.json", bytes).unwrap().unwrap());
        assert_eq!(said(br#"{"fresh":false,"scheme":null,"clock":"2026-01-15T10:00:00Z"}"#), "{}\n");
        // Either one was settled, so both are said.
        assert_eq!(said(br#"{"scheme":"light"}"#), "{\n  \"scheme\": \"light\"\n}\n");
        assert_eq!(said(br#"{"clock":"real","run":"web"}"#), "{\n  \"run\": \"web\",\n  \"clock\": \"real\"\n}\n");
    }

    #[test]
    fn a_settled_scheme_is_written_again() {
        for scheme in ["light", "dark"] {
            let file = format!("{{\n  \"run\": \"web\",\n  \"scheme\": \"{scheme}\"\n}}\n");
            assert_eq!(text(json("screens/open.json", file.as_bytes()).unwrap().unwrap()), file);
            // Also by way of what the app holds.
            let opening = parse::<SavedOpening>(file.as_bytes()).unwrap().read();
            assert_eq!(text(pretty(&SavedOpening::of(&opening)).unwrap()), file);
        }
    }

    #[test]
    fn who_draws_built_is_said_as_it_was() {
        let book = |text: &str| {
            let mut book = DesignBook::default();
            parse::<SavedBook>(text.as_bytes()).unwrap().put_into(&mut book, "book.json");
            book
        };
        let again = |b: &DesignBook| text(pretty(&SavedBook::of(b, "book.json")).unwrap());
        let silent = book(r#"{ "format": 2, "capture": "pnpm shots" }"#);
        assert_eq!(silent.built_by, DesignBuiltBy::Command);
        assert!(!again(&silent).contains("built"));
        assert_eq!(book(r#"{ "format": 2 }"#).built_by, DesignBuiltBy::Pictures);
        let said = book(r#"{ "format": 2, "built": "command", "capture": "pnpm shots" }"#);
        assert!(again(&said).contains("\"built\": \"command\",\n  \"capture\""), "{}", again(&said));
        let changed = DesignBook { built_by: DesignBuiltBy::Browser, ..silent };
        assert!(again(&changed).contains("\"built\": \"browser\""));
    }

    #[test]
    fn a_conflict_is_called_one() {
        let bytes = b"{\n<<<<<<< HEAD\n  \"title\": \"A\"\n=======\n  \"title\": \"B\"\n>>>>>>> other\n}";
        assert_eq!(parse::<SavedPage>(bytes).err().unwrap(), CONFLICT);
        assert!(parse::<SavedPage>(b"{").err().unwrap().starts_with("It can't be read"));
    }
}
