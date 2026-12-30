//! Where every design of the book stands: one sheet, one path down. Worked out from the book alone, at 100 %.
//!
//! `src/features/factory/design/place.ts` has the same rule for the app, with the lookups the canvas needs;
//! `tests/place` holds the two together.

use crate::model::*;
use std::collections::{HashMap, HashSet};

/// Between the states of a frame, and between options.
pub const BETWEEN_STATES: f64 = 80.0;
/// Between pages, and between screens, beside each other.
pub const BETWEEN_PAGES: f64 = 160.0;
/// Between lines under each other, also those of one stack.
pub const BETWEEN_LINES: f64 = 160.0;
/// From the end of a band to the top of the next one.
pub const BETWEEN_BANDS: f64 = 400.0;
/// From a band's top to its first line, for the band's title.
pub const ABOVE_BAND: f64 = 240.0;
/// From a design's top to its first frame, for its name.
pub const ABOVE_PAGE: f64 = 150.0;
/// The sheet is two frames of the usual width beside each other, and within these.
pub const LEAST_SHEET: f64 = 1800.0;
pub const MOST_SHEET: f64 = 3000.0;
/// The least width and height of an entry's cell.
pub const LEAST_CELL: f64 = 200.0;
/// A page that can't be read, or has no frame yet, stands as one sheet of this size.
pub const BLANK: (f64, f64) = (1400.0, 828.0);

/// Between the rows of a page alone, and the room for a row's title.
const ALONE_BETWEEN: f64 = 200.0;
const ALONE_TITLE: f64 = 260.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    Built,
    Proposal,
    Option,
    AsBuilt,
    Entry,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlacedFrame {
    /// Unique: its spot, with more behind it when it is not the original.
    pub key: String,
    pub spot: String,
    pub role: Role,
    pub rect: Rect,
    /// `page/frame`.
    pub frame: Option<String>,
    pub state: Option<String>,
    pub option: Option<String>,
    /// Of an option once the choice is made: whether it is the one.
    pub chosen: Option<bool>,
    /// A built screen shown a second time, above its proposal: the original's key.
    pub again: Option<String>,
    /// Of an original on Built: the key of the first proposal for it.
    pub coming: Option<String>,
    pub design: String,
    /// Index in [`Placement::lines`].
    pub line: usize,
}

/// The states of one frame, or all options of a choice.
#[derive(Clone, Debug, PartialEq)]
pub struct Run {
    pub role: Role,
    pub rect: Rect,
    /// Keys, in order.
    pub frames: Vec<String>,
}

/// One screen: what is built, what it becomes, and what was built from that, from top to bottom.
#[derive(Clone, Debug, PartialEq)]
pub struct Stack {
    pub key: String,
    pub screen: String,
    pub rect: Rect,
    pub runs: Vec<Run>,
}

/// A page of either shelf, or an entry.
#[derive(Clone, Debug, PartialEq)]
pub struct PlacedDesign {
    pub key: String,
    pub rect: Rect,
    pub band: String,
    pub line: usize,
    pub stacks: Vec<Stack>,
}

/// Designs beside each other; their first frames are level.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub band: String,
    pub top: f64,
    pub bottom: f64,
    pub designs: Vec<String>,
}

/// The title of a feature's part, or of a page's row.
#[derive(Clone, Debug, PartialEq)]
pub struct Title {
    pub key: String,
    pub text: String,
    pub rect: Rect,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Band {
    /// `coming:<group>`, `built:<group>`, `components`, `assets`; nothing after the colon for "Other".
    pub key: String,
    pub rect: Rect,
    pub count: usize,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Placement {
    pub width: f64,
    pub height: f64,
    pub bands: Vec<Band>,
    pub lines: Vec<Line>,
    pub titles: Vec<Title>,
    pub designs: Vec<PlacedDesign>,
    /// By `y`, then `x`.
    pub frames: Vec<PlacedFrame>,
}

struct Draft {
    key: String,
    screen: String,
    row: Option<String>,
    runs: Vec<(Role, Vec<PlacedFrame>)>,
}

struct Laid {
    design: PlacedDesign,
    frames: Vec<PlacedFrame>,
    titles: Vec<Title>,
    /// Its first frame has a row's title over it.
    headed: bool,
}

/// Places the whole book. The same book gives the same places.
pub fn place(book: &DesignBook) -> Placement {
    let sheet = sheet_of(book);
    let mut by_page: HashMap<&str, Vec<&DesignFrame>> = HashMap::new();
    for frame in &book.frames {
        by_page.entry(&frame.page).or_default().push(frame);
    }
    let frames_of = |page: &DesignPage| by_page.get(page.id.as_str()).map(Vec::as_slice).unwrap_or_default();
    let by_id: HashMap<&str, &DesignFrame> = book.frames.iter().map(|f| (f.id.as_str(), f)).collect();
    let built: HashMap<&str, &DesignFrame> = book
        .pages
        .iter()
        .filter(|p| p.shelf == DesignShelf::Built)
        .flat_map(|p| frames_of(p).iter().map(|f| (f.id.as_str(), *f)))
        .collect();

    let mut sheet = Sheet { placed: Placement { width: sheet, ..Placement::default() }, top: 0.0 };
    let groups: HashSet<&str> = book.groups.iter().map(|g| g.id.as_str()).collect();
    for (kind, shelf) in [("coming", DesignShelf::Next), ("built", DesignShelf::Built)] {
        let mut by_group: HashMap<Option<&str>, Vec<&DesignPage>> = HashMap::new();
        for page in book.pages.iter().filter(|p| p.shelf == shelf) {
            by_group.entry(page.group.as_deref().filter(|g| groups.contains(g))).or_default().push(page);
        }
        for group in book.groups.iter().map(Some).chain([None]) {
            let id = group.map(|g| g.id.as_str());
            let Some(pages) = by_group.get(&id) else { continue };
            let name = id.unwrap_or_default();
            let parts = group.map(|g| g.parts.as_slice()).unwrap_or_default();
            let known: HashSet<&str> = parts.iter().map(|p| p.id.as_str()).collect();
            let sections = parts.iter().map(Some).chain([None]).map(|part| {
                let own = pages
                    .iter()
                    .filter(|p| p.part.as_deref().filter(|id| known.contains(id)) == part.map(|p| p.id.as_str()));
                let laid = own
                    .map(|p| lay_out_page(p, stacks_of(p, frames_of(p), &built), sheet.placed.width))
                    .collect::<Vec<_>>();
                let title = part.filter(|p| !p.title.is_empty());
                (title.map(|p| (format!("part:{name}/{}", p.id), p.title.clone())), laid)
            });
            let sections = sections.collect();
            sheet.band(format!("{kind}:{name}"), sections);
        }
    }
    for (key, kind) in [("components", DesignKind::Component), ("assets", DesignKind::Asset)] {
        let entries = book.entries.iter().filter(|e| e.kind == kind && e.state != DesignState::Retired);
        let laid = entries.map(|e| lay_out_entry(e, &by_id)).collect();
        sheet.band(key.to_owned(), vec![(None, laid)]);
    }
    sheet.done()
}

fn sheet_of(book: &DesignBook) -> f64 {
    let mut counts: Vec<(f64, usize)> = Vec::new();
    for frame in &book.frames {
        for state in &frame.states {
            let (width, _) = size_of(frame, Some(state));
            match counts.iter_mut().find(|(w, _)| *w == width) {
                Some((_, count)) => *count += 1,
                None => counts.push((width, 1)),
            }
        }
    }
    // Of widths that are as common as each other the largest.
    let usual = counts.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(a.0.total_cmp(&b.0))).map_or(0.0, |(w, _)| w);
    (2.0 * usual + BETWEEN_PAGES).clamp(LEAST_SHEET, MOST_SHEET)
}

fn size_of(frame: &DesignFrame, state: Option<&DesignFrameState>) -> (f64, f64) {
    let own = |of: fn(&DesignFrameState) -> Option<f64>| state.and_then(of);
    (own(|s| s.width).unwrap_or(frame.width), own(|s| s.height).unwrap_or(frame.height))
}

/// Puts boxes beside each other, line by line, from `top` on; answers how wide they are and where they end.
fn flow<'a>(boxes: impl Iterator<Item = &'a mut Rect>, gap: f64, sheet: f64, top: f64) -> (f64, f64) {
    let (mut x, mut y, mut width, mut bottom) = (0.0, top, 0.0_f64, top);
    for rect in boxes {
        if x > 0.0 && x + rect.width > sheet {
            x = 0.0;
            y = bottom + BETWEEN_LINES;
        }
        (rect.x, rect.y) = (x, y);
        x += rect.width + gap;
        width = width.max(rect.x + rect.width);
        bottom = bottom.max(y + rect.height);
    }
    (width, bottom)
}

impl Rect {
    fn sized((width, height): (f64, f64)) -> Self {
        Self { x: 0.0, y: 0.0, width, height }
    }

    fn shift(&mut self, x: f64, y: f64) {
        self.x += x;
        self.y += y;
    }
}

fn frame_with(spot: String, role: Role, size: (f64, f64)) -> PlacedFrame {
    PlacedFrame {
        key: spot.clone(),
        spot,
        role,
        rect: Rect::sized(size),
        frame: None,
        state: None,
        option: None,
        chosen: None,
        again: None,
        coming: None,
        design: String::new(),
        line: 0,
    }
}

fn spot_of(frame: &DesignFrame, state: Option<&DesignFrameState>) -> String {
    state.map_or_else(|| frame.id.clone(), |s| format!("{}/{}", frame.id, s.id))
}

fn states_of(frame: &DesignFrame, role: Role) -> Vec<PlacedFrame> {
    let one = |state: Option<&DesignFrameState>| PlacedFrame {
        frame: Some(frame.id.clone()),
        state: state.map(|s| s.id.clone()),
        ..frame_with(spot_of(frame, state), role, size_of(frame, state))
    };
    if frame.states.is_empty() { vec![one(None)] } else { frame.states.iter().map(|s| one(Some(s))).collect() }
}

/// The screens of a page, each with what is built, what it becomes, and what was built from that.
fn stacks_of(page: &DesignPage, frames: &[&DesignFrame], built: &HashMap<&str, &DesignFrame>) -> Vec<Draft> {
    let is_built = page.shelf == DesignShelf::Built;
    if frames.is_empty() {
        let role = if is_built { Role::Built } else { Role::Proposal };
        let runs = vec![(role, vec![frame_with(page.id.clone(), role, BLANK)])];
        return vec![Draft { key: page.id.clone(), screen: page.id.clone(), row: None, runs }];
    }
    let mut stacks: Vec<Draft> = Vec::new();
    let mut known: HashMap<String, usize> = HashMap::new();
    for frame in frames {
        if is_built {
            let runs = vec![(Role::Built, states_of(frame, Role::Built))];
            stacks.push(Draft { key: frame.id.clone(), screen: frame.id.clone(), row: frame.row.clone(), runs });
            continue;
        }
        let screen = frame.screen();
        let from = built.get(screen.as_str());
        // Options for a screen that is not there yet stand side by side all the same.
        let about = if frame.option.is_some() && from.is_none() {
            format!("option {}", frame.row.as_deref().unwrap_or_default())
        } else {
            screen.clone()
        };
        let at = *known.entry(about).or_insert_with(|| {
            let mut runs = Vec::new();
            if let Some(from) = from {
                let mut again = states_of(from, Role::Built);
                for f in &mut again {
                    f.again = Some(std::mem::replace(&mut f.key, format!("{}@{}", f.spot, page.id)));
                }
                runs.push((Role::Built, again));
            }
            stacks.push(Draft { key: frame.id.clone(), screen, row: frame.row.clone(), runs });
            stacks.len() - 1
        });
        let runs = &mut stacks[at].runs;
        if frame.option.is_none() {
            runs.push((Role::Proposal, states_of(frame, Role::Proposal)));
            continue;
        }
        let choice = page.choice.as_ref().filter(|c| c.state == ChoiceState::Chosen);
        let mut states = states_of(frame, Role::Option);
        for f in &mut states {
            f.option.clone_from(&frame.option);
            f.chosen = choice.map(|c| c.chosen == frame.option);
        }
        match runs.iter_mut().find(|(role, _)| *role == Role::Option) {
            Some((_, options)) => options.append(&mut states),
            None => runs.push((Role::Option, states)),
        }
    }
    if let Some(built) = &page.built {
        add_built(&mut stacks, built);
    }
    stacks
}

/// The key of what a picture was built from that says nothing of what is on it: the chosen option, else the last
/// design. A sketch beside options is not what they are chosen from.
fn built_from(stacks: &[Draft]) -> Option<String> {
    let runs = stacks.iter().flat_map(|s| &s.runs).filter(|(role, _)| *role != Role::Built);
    let drawn: Vec<&PlacedFrame> = runs.flat_map(|(_, frames)| frames).collect();
    if let Some(chosen) = drawn.iter().find(|f| f.chosen == Some(true)) {
        return Some(chosen.key.clone());
    }
    let open: Vec<&PlacedFrame> = drawn.into_iter().filter(|f| f.chosen != Some(false)).collect();
    let last = open.iter().rfind(|f| f.option.is_some()).or(open.last())?;
    open.iter().find(|f| f.frame == last.frame).map(|f| f.key.clone())
}

/// Under each design what a task built from it: the captured document, else the Tester's picture. The files of
/// the book do not say it, so only a book the factory has completed has any.
fn add_built(stacks: &mut [Draft], built: &DesignBuilt) {
    let from = if built.frames.is_empty() { built_from(stacks) } else { None };
    for stack in stacks {
        let mut runs: Vec<(Role, Vec<PlacedFrame>)> = Vec::new();
        for f in stack.runs.iter().filter(|(role, _)| *role != Role::Built).flat_map(|(_, frames)| frames) {
            if f.chosen == Some(false) {
                continue;
            }
            let found =
                built.frames.iter().find(|b| Some(&b.frame) == f.frame.as_ref() && Some(&b.state) == f.state.as_ref());
            let has_document = found.is_some_and(|b| b.document.is_some());
            let has_picture = (found.is_some() || from.as_ref() == Some(&f.key)) && built.picture.is_some();
            if !has_document && !has_picture {
                continue;
            }
            let as_built = PlacedFrame {
                key: format!("{}#built", f.key),
                role: Role::AsBuilt,
                option: None,
                chosen: None,
                ..f.clone()
            };
            match runs.iter_mut().find(|(_, frames)| frames[0].frame == f.frame) {
                Some((_, frames)) => frames.push(as_built),
                None => runs.push((Role::AsBuilt, vec![as_built])),
            }
        }
        stack.runs.append(&mut runs);
    }
}

/// The stack from its own corner, and its frames.
fn lay_out_stack(draft: Draft, design: &str, sheet: f64) -> (Stack, Vec<PlacedFrame>) {
    let (mut top, mut width, mut height) = (0.0, 0.0_f64, 0.0);
    let (mut runs, mut all) = (Vec::new(), Vec::new());
    for (role, mut frames) in draft.runs {
        let (wide, bottom) = flow(frames.iter_mut().map(|f| &mut f.rect), BETWEEN_STATES, sheet, top);
        for f in &mut frames {
            design.clone_into(&mut f.design);
        }
        let rect = Rect { x: 0.0, y: top, width: wide, height: bottom - top };
        runs.push(Run { role, rect, frames: frames.iter().map(|f| f.key.clone()).collect() });
        width = width.max(wide);
        height = bottom;
        top = bottom + BETWEEN_LINES;
        all.append(&mut frames);
    }
    (Stack { key: draft.key, screen: draft.screen, rect: Rect::sized((width, height)), runs }, all)
}

fn lay_out_page(page: &DesignPage, drafts: Vec<Draft>, sheet: f64) -> Laid {
    let known: HashSet<&str> = page.rows.iter().map(|r| r.id.as_str()).collect();
    let mut by_row: HashMap<Option<String>, Vec<Draft>> = HashMap::new();
    for draft in drafts {
        by_row.entry(draft.row.clone().filter(|r| known.contains(r.as_str()))).or_default().push(draft);
    }
    let (mut stacks, mut frames, mut titles) = (Vec::new(), Vec::new(), Vec::new());
    let (mut top, mut width, mut height, mut headed) = (0.0, 0.0_f64, 0.0, false);
    for row in [None].into_iter().chain(page.rows.iter().map(Some)) {
        let Some(here) = by_row.remove(&row.map(|r| r.id.clone())) else { continue };
        if let Some(row) = row.filter(|r| !r.title.is_empty()) {
            if stacks.is_empty() {
                headed = true;
            } else {
                top += ABOVE_PAGE;
            }
            let rect = Rect { x: 0.0, y: top - ABOVE_PAGE, width: 0.0, height: ABOVE_PAGE };
            titles.push(Title { key: format!("row:{}/{}", page.id, row.id), text: row.title.clone(), rect });
        }
        let mut laid: Vec<_> = here.into_iter().map(|d| lay_out_stack(d, &page.id, sheet)).collect();
        let (wide, bottom) = flow(laid.iter_mut().map(|(stack, _)| &mut stack.rect), BETWEEN_PAGES, sheet, top);
        for (mut stack, mut own) in laid {
            let (x, y) = (stack.rect.x, stack.rect.y);
            stack.runs.iter_mut().for_each(|run| run.rect.shift(x, y));
            own.iter_mut().for_each(|f| f.rect.shift(x, y));
            stacks.push(stack);
            frames.append(&mut own);
        }
        width = width.max(wide);
        height = bottom;
        top = bottom + BETWEEN_LINES;
    }
    titles.iter_mut().for_each(|t| t.rect.width = width);
    let rect = Rect::sized((width, height));
    Laid {
        design: PlacedDesign { key: page.id.clone(), rect, band: String::new(), line: 0, stacks },
        frames,
        titles,
        headed,
    }
}

fn lay_out_entry(entry: &DesignEntry, frames: &HashMap<&str, &DesignFrame>) -> Laid {
    let key = format!("entry:{}", entry.id);
    let drawn = entry.frame.as_deref().and_then(|id| frames.get(id));
    let state = drawn.and_then(|f| f.states.first());
    let size = drawn.map_or((entry.width.map_or(LEAST_CELL, f64::from), LEAST_CELL), |f| size_of(f, state));
    let frame = PlacedFrame {
        key: key.clone(),
        frame: drawn.map(|f| f.id.clone()),
        state: state.map(|s| s.id.clone()),
        design: key.clone(),
        ..frame_with(drawn.map_or_else(|| entry.id.clone(), |f| spot_of(f, state)), Role::Entry, size)
    };
    let rect = Rect::sized((size.0.max(LEAST_CELL), size.1.max(LEAST_CELL)));
    Laid {
        design: PlacedDesign { key, rect, band: String::new(), line: 0, stacks: Vec::new() },
        frames: vec![frame],
        titles: Vec::new(),
        headed: false,
    }
}

type Section = (Option<(String, String)>, Vec<Laid>);

struct Sheet {
    placed: Placement,
    /// Where the next band begins.
    top: f64,
}

impl Sheet {
    fn band(&mut self, key: String, sections: Vec<Section>) {
        let sheet = self.placed.width;
        let (mut y, mut first, mut bottom, mut count) = (self.top + ABOVE_BAND, None, 0.0, 0);
        for (mut title, mut laid) in sections {
            flow(laid.iter_mut().map(|l| &mut l.design.rect), BETWEEN_PAGES, sheet, 0.0);
            let mut rest = laid.into_iter().peekable();
            while let Some(one) = rest.next() {
                let level = one.design.rect.y;
                let mut line = vec![one];
                while let Some(next) = rest.next_if(|l| l.design.rect.y == level) {
                    line.push(next);
                }
                let start = y;
                if let Some((key, text)) = title.take() {
                    let rect = Rect { x: 0.0, y, width: sheet, height: ABOVE_PAGE };
                    self.placed.titles.push(Title { key, text, rect });
                    y += ABOVE_PAGE;
                }
                y += if line.iter().any(|l| l.headed) { 2.0 * ABOVE_PAGE } else { ABOVE_PAGE };
                first.get_or_insert(y);
                bottom = line.iter().map(|l| y + l.design.rect.height).fold(y, f64::max);
                count += line.len();
                let designs = line.iter().map(|l| l.design.key.clone()).collect();
                for laid in line {
                    self.put(laid, y, &key);
                }
                self.placed.lines.push(Line { band: key.clone(), top: start, bottom, designs });
                y = bottom + BETWEEN_LINES;
            }
        }
        let Some(first) = first else { return };
        let rect = Rect { x: 0.0, y: first, width: sheet, height: bottom - first };
        self.placed.bands.push(Band { key, rect, count });
        self.top = bottom + BETWEEN_BANDS;
    }

    fn put(&mut self, laid: Laid, y: f64, band: &str) {
        let Laid { mut design, mut frames, mut titles, .. } = laid;
        let (x, line) = (design.rect.x, self.placed.lines.len());
        design.rect.y = y;
        band.clone_into(&mut design.band);
        design.line = line;
        for stack in &mut design.stacks {
            stack.rect.shift(x, y);
            stack.runs.iter_mut().for_each(|run| run.rect.shift(x, y));
        }
        for f in &mut frames {
            f.rect.shift(x, y);
            f.line = line;
        }
        titles.iter_mut().for_each(|t| t.rect.shift(x, y));
        self.placed.designs.push(design);
        self.placed.frames.append(&mut frames);
        self.placed.titles.append(&mut titles);
    }

    fn done(mut self) -> Placement {
        let placed = &mut self.placed;
        let left: HashSet<&str> =
            placed.frames.iter().filter(|f| f.chosen == Some(false)).map(|f| f.key.as_str()).collect();
        let mut coming: HashMap<String, String> = HashMap::new();
        for stack in placed.designs.iter().flat_map(|d| &d.stacks) {
            let [built, next, ..] = stack.runs.as_slice() else { continue };
            if built.role != Role::Built || coming.contains_key(&stack.screen) {
                continue;
            }
            if let Some(key) = next.frames.iter().find(|key| !left.contains(key.as_str())) {
                coming.insert(stack.screen.clone(), key.clone());
            }
        }
        for f in placed.frames.iter_mut().filter(|f| f.role == Role::Built && f.again.is_none()) {
            f.coming = f.frame.as_ref().and_then(|id| coming.get(id)).cloned();
        }
        placed.frames.sort_by(|a, b| a.rect.y.total_cmp(&b.rect.y).then(a.rect.x.total_cmp(&b.rect.x)));
        placed.height = placed.lines.last().map_or(0.0, |l| l.bottom);
        self.placed
    }
}

/// A row of a page that is placed alone.
#[derive(Clone, Debug, PartialEq)]
pub struct AloneRow {
    pub y: f64,
    pub title_y: f64,
    /// Up to where the next drawing would begin.
    pub width: f64,
    /// Where each drawing begins.
    pub xs: Vec<f64>,
}

/// A page alone, for an export: each row is one line, however long, and nothing else is on the sheet. `rows` are
/// the sizes of the drawings.
pub fn alone(rows: &[Vec<(f64, f64)>]) -> Vec<AloneRow> {
    let mut y = 0.0;
    let place = |sizes: &Vec<(f64, f64)>| {
        let mut row = AloneRow { y, title_y: y - ALONE_TITLE, width: 0.0, xs: Vec::new() };
        for (width, _) in sizes {
            row.xs.push(row.width);
            row.width += width + BETWEEN_STATES;
        }
        y += sizes.iter().map(|size| size.1).fold(0.0, f64::max) + ALONE_BETWEEN + ALONE_TITLE;
        row
    };
    rows.iter().map(place).collect()
}
