//! A page of Coming Next becomes a task: who builds it, and what its card says.

use super::{next_page, no_drawing, note, voice};
use crate::change::Change;
use crate::model::*;
use crate::state::State;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};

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
/// it had not been made.
pub fn own_task(state: &State, page: &DesignPage) -> Option<u32> {
    let local = &state.design_local;
    let ours = page.task.as_ref().is_some_and(|t| !local.word.is_empty() && t.factory == local.word);
    let id = local.tasks.get(&page.id).filter(|_| ours)?;
    state.tasks.get(id).filter(|t| !t.is_aside()).map(|t| t.card.id)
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

pub(super) fn make(change: &mut Change<'_>, page: &str, size: Option<TaskSize>, again: bool) -> IdeResult<()> {
    let at = next_page(&change.state.design, page)?;
    let book = &change.state.design;
    let design = &book.pages[at];
    if design.choice.as_ref().is_some_and(|c| c.state == ChoiceState::Open) {
        return Err(IdeError::invalid("Choose an option first. A design with an open choice can't be built."));
    }
    let frames = wanted(book, design);
    if frames.is_empty() {
        return Err(no_drawing(&design.title));
    }
    if let Some(f) = frames.iter().find(|f| f.states.is_empty() || f.states.iter().any(|s| s.digest.is_none())) {
        return Err(no_drawing(&f.title));
    }
    if let Some(task) = open_task(change.state, design) {
        return Err(builds_it(task));
    }
    if is_elsewhere(change.state, design) && !again {
        return Err(IdeError::new(
            ErrorKind::AlreadyExists,
            "Another copy of this project has a task for this design.",
        ));
    }
    let card = card(book, design, &frames, size);
    let title = design.title.clone();
    let id = crate::engine::add_from_design(change, card)?;
    let factory = word(change.state);
    // The number stays here: in the files it would say nothing on another computer.
    change.state.design.pages[at].task = Some(DesignTask { number: None, title: title.clone(), factory });
    change.state.design_local.tasks.insert(page.into(), id);
    change.state.design_local.built.remove(page);
    note(change, format!("{} approved {title}: #{id}", voice(&change.author())));
    Ok(())
}

fn titles(frame: &DesignFrame) -> String {
    frame.states.iter().map(|s| s.title.as_str()).collect::<Vec<_>>().join(", ")
}

fn card(book: &DesignBook, page: &DesignPage, frames: &[&DesignFrame], size: Option<TaskSize>) -> NewTask {
    let mut goal = format!("Build the design “{}”.", page.title);
    for caption in frames.iter().filter_map(|f| f.caption.as_ref()) {
        goal.push('\n');
        goal.push_str(caption);
    }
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
    for f in frames {
        let screen = f.screen();
        let new = if on_built(&screen) { "" } else { ", a new screen" };
        includes.push(format!("{}: {}. It is {screen}{new}", f.title, titles(f)));
    }
    // What was asked about an option nobody builds has no part in it, and the note is there already.
    let asked = book.comments.iter().filter(|c| {
        c.page == page.id
            && matches!(c.state, CommentState::Open | CommentState::Drawing)
            && c.frame.as_ref().is_none_or(|id| frames.iter().any(|f| f.id == *id))
    });
    for text in asked.filter_map(|c| c.messages.first()).map(|m| &m.text).filter(|t| note.as_ref() != Some(*t)) {
        includes.push(format!("Asked on the design: {text}"));
    }
    let mut checks: Vec<String> =
        frames.iter().map(|f| format!("“{}” looks like its design in each state: {}", f.title, titles(f))).collect();
    // Pictures are looked at by a person, and wait until it has landed.
    if matches!(book.built_by, DesignBuiltBy::Browser | DesignBuiltBy::Command) {
        let mut screens: Vec<String> = Vec::new();
        for screen in frames.iter().map(|f| f.screen()) {
            if !screens.contains(&screen) {
                screens.push(screen);
            }
        }
        checks.push(format!("The capture shows {} as built", screens.join(", ")));
    }
    NewTask {
        title: page.title.clone(),
        goal,
        size: size.unwrap_or(if frames.len() <= MEDIUM { TaskSize::Medium } else { TaskSize::Large }),
        priority: TaskPriority::Normal,
        checks,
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
    }
}
