//! The task that builds a page of Coming Next: whether there can be one, and what its card says.

use super::{next_page, no_drawing};
use crate::model::*;
use crate::state::State;
use ide_core::IdeError;
use ide_core::error::ErrorKind;

/// Up to this many frames are a task of medium size.
const MEDIUM: usize = 3;

/// The word this factory is known by in the design's files. It is made the first time it is needed.
pub fn word(state: &mut State) -> String {
    if state.design_local.word.is_empty() {
        state.design_local.word = word_from(uuid::Uuid::new_v4().as_bytes());
    }
    state.design_local.word.clone()
}

/// Eight letters out of some bytes nobody else has.
pub(crate) fn word_from(seed: &[u8]) -> String {
    let bytes = blake3::hash(seed);
    bytes.as_bytes()[..8].iter().map(|b| char::from(b'a' + b % 26)).collect()
}

/// The task of this factory that was made from the page, unless it was set aside: that one counts as if
/// it had not been made. One that waits since a start without tasks still builds it.
pub fn own_task(state: &State, page: &DesignPage) -> Option<u32> {
    let local = &state.design_local;
    let ours = page.task.as_ref().is_some_and(|t| !local.word.is_empty() && t.factory == local.word);
    let id = local.tasks.get(&page.id).filter(|_| ours)?;
    state.tasks.get(id).filter(|t| !t.is_aside() || crate::engine::is_left(state, t)).map(|t| t.card.id)
}

/// [`own_task`] while it is not done.
pub(super) fn open_task(state: &State, page: &DesignPage) -> Option<u32> {
    own_task(state, page).filter(|id| state.tasks[id].card.state != TaskState::Done)
}

/// Whether a factory somewhere else has a task for the page. What it is there can't be seen from here.
pub(super) fn is_elsewhere(state: &State, page: &DesignPage) -> bool {
    let local = &state.design_local;
    page.task.as_ref().is_some_and(|t| t.factory != local.word || !local.tasks.contains_key(&page.id))
}

pub(super) fn builds_it(task: u32) -> IdeError {
    IdeError::new(ErrorKind::AlreadyExists, format!("#{task} builds this design already."))
}

/// How the line about a design begins among what a task includes.
pub(super) fn mark(title: &str) -> String {
    format!("Design of {title}: ")
}

/// The frames that are built: those of the chosen option and those that belong to none.
pub(super) fn wanted<'a>(book: &'a DesignBook, page: &DesignPage) -> Vec<&'a DesignFrame> {
    let chosen = page.choice.as_ref().and_then(|c| c.chosen.as_deref());
    let counts =
        |f: &&DesignFrame| f.page == page.id && f.option.as_deref().is_none_or(|o| chosen.is_none_or(|c| c == o));
    book.frames.iter().filter(counts).collect()
}

/// Why a page can't be approved now.
pub(super) struct Stop {
    pub why: DesignLeftOutWhy,
    /// The task that builds it, or has built it.
    pub number: Option<u32>,
    pub says: IdeError,
}

impl Stop {
    fn new(why: DesignLeftOutWhy, says: IdeError) -> Self {
        Self { why, number: None, says }
    }
}

/// What the page itself still lacks, whoever may build it.
pub(super) fn not_ready(book: &DesignBook, page: &DesignPage) -> Option<Stop> {
    if let Err(says) = next_page(book, &page.id) {
        return Some(Stop::new(DesignLeftOutWhy::Unreadable, says));
    }
    if page.choice.as_ref().is_some_and(|c| c.state == ChoiceState::Open) {
        let says = IdeError::invalid("Choose an option first.");
        return Some(Stop::new(DesignLeftOutWhy::Choice, says));
    }
    let frames = wanted(book, page);
    let empty = frames.iter().find(|f| f.states.is_empty() || f.states.iter().any(|s| s.digest.is_none()));
    let missing = if frames.is_empty() { Some(&page.title) } else { empty.map(|f| &f.title) };
    missing.map(|title| Stop::new(DesignLeftOutWhy::NoDrawing, no_drawing(title)))
}

pub(super) fn elsewhere() -> Stop {
    let says = IdeError::new(ErrorKind::AlreadyExists, "Another copy of this project has a task for this design.");
    Stop::new(DesignLeftOutWhy::Elsewhere, says)
}

/// The page in a project with a factory.
pub(super) fn stop(state: &State, page: &DesignPage, again: bool) -> Option<Stop> {
    if let Some(stop) = not_ready(&state.design, page) {
        return Some(stop);
    }
    if let Some(task) = own_task(state, page) {
        let is_built = state.tasks[&task].card.state == TaskState::Done;
        let (why, says) = if is_built {
            let says = format!("#{task} has built this design already.");
            (DesignLeftOutWhy::Built, IdeError::new(ErrorKind::AlreadyExists, says))
        } else {
            (DesignLeftOutWhy::Approved, builds_it(task))
        };
        return Some(Stop { why, number: Some(task), says });
    }
    (is_elsewhere(state, page) && !again).then(elsewhere)
}

fn titles(frame: &DesignFrame) -> String {
    frame.states.iter().map(|s| s.title.as_str()).collect::<Vec<_>>().join(", ")
}

/// The acceptance line of each page. No two are alike: a line is found by its text.
pub(super) fn acceptance(pages: &[&DesignPage]) -> Vec<String> {
    let alike = |page: &DesignPage| pages.iter().filter(|p| p.title == page.title).count() > 1;
    let name = |p: &DesignPage| if alike(p) { format!("{} ({})", p.title, p.id) } else { p.title.clone() };
    pages.iter().map(|p| format!("“{}” looks as drawn", name(p))).collect()
}

/// What a task says that builds `pages`.
pub(super) fn card(
    book: &DesignBook,
    title: &str,
    sentence: Option<&str>,
    pages: &[&DesignPage],
    size: Option<TaskSize>,
) -> NewTask {
    let includes = pages.iter().flat_map(|page| of_page(book, page, pages.len() > 1)).collect();
    let frames: usize = pages.iter().map(|p| wanted(book, p).len()).sum();
    NewTask {
        title: title.to_owned(),
        goal: sentence.map_or_else(|| format!("Build “{title}” as drawn."), str::to_owned),
        size: size.unwrap_or(if frames <= MEDIUM { TaskSize::Medium } else { TaskSize::Large }),
        priority: TaskPriority::Normal,
        checks: acceptance(pages),
        includes,
        excludes: Vec::new(),
        may_touch: Vec::new(),
        after: Vec::new(),
        parent: None,
        from_message: None,
        findings: false,
        person_judges: vec!["That it looks as designed".into()],
        fixes: Vec::new(),
        repository: None,
        way: None,
    }
}

/// What a task includes for one page. `among`: it builds others too.
fn of_page(book: &DesignBook, page: &DesignPage, among: bool) -> Vec<String> {
    let choice = page.choice.as_ref();
    let chosen = choice.and_then(|c| c.options.iter().find(|o| Some(&o.letter) == c.chosen.as_ref()));
    let mut includes = vec![match chosen {
        Some(o) => format!("{}{}, {}", mark(&page.title), o.letter, o.title),
        None => format!("Design of {}", page.title),
    }];
    let note = choice.and_then(|c| c.note.clone());
    includes.extend(note.clone());
    let is_built = |f: &DesignFrame| book.pages.iter().any(|p| p.id == f.page && p.shelf == DesignShelf::Built);
    let on_built = |screen: &str| book.frames.iter().any(|f| f.id == screen && is_built(f));
    let frames = wanted(book, page);
    for f in &frames {
        let screen = f.screen();
        let new = if on_built(&screen) { "" } else { ", a new screen" };
        includes.push(format!("{}: {}. It is {screen}{new}", f.title, titles(f)));
        includes.extend(f.caption.clone());
    }
    // What was asked about an option nobody builds has no part in it, and the note is there already.
    let asked = book.comments.iter().filter(|c| {
        c.page == page.id
            && matches!(c.state, CommentState::Open | CommentState::Drawing)
            && c.frame.as_ref().is_none_or(|id| frames.iter().any(|f| f.id == *id))
    });
    let on = if among { page.title.as_str() } else { "the design" };
    for text in asked.filter_map(|c| c.messages.first()).map(|m| &m.text).filter(|t| note.as_ref() != Some(*t)) {
        includes.push(format!("Asked on {on}: {text}"));
    }
    includes
}
