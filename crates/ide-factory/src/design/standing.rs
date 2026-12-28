//! Where the pages of Coming Next stand, and when one of them leaves.

use super::task::{is_elsewhere, own_task, wanted};
use super::{day, note, stories, take_page};
use crate::change::Change;
use crate::model::*;
use crate::state::State;
use ide_design::Spot;
use std::collections::HashMap;

/// The book as it is shown: with the tasks, where each page stands and how what was built looks.
pub fn shown(state: &State) -> DesignBook {
    let mut book = state.design.clone();
    for page in book.pages.iter_mut().filter(|p| p.shelf == DesignShelf::Next) {
        let (stands, own, elsewhere) = (standing(state, page), own_task(state, page), is_elsewhere(state, page));
        page.standing = Some(stands);
        // Of a task that was set aside the page says nothing: it is as before it.
        page.task = page.task.take().filter(|_| own.is_some() || elsewhere).map(|t| DesignTask { number: own, ..t });
        page.built = state.design_local.built.get(&page.id).cloned();
        page.approval = stories::approval(state, page);
        page.differences = stories::differences(state, page);
    }
    book
}

/// How far a page of Coming Next is.
pub fn standing(state: &State, page: &DesignPage) -> DesignStanding {
    let task = own_task(state, page).map(|id| state.tasks[&id].card.state);
    match (task, page.choice.as_ref().map(|c| c.state)) {
        (Some(TaskState::Done), _) => DesignStanding::Built,
        (Some(TaskState::Building | TaskState::Testing | TaskState::Review | TaskState::NeedsYou), _) => {
            DesignStanding::Building
        }
        (Some(TaskState::Planned), _) => DesignStanding::Task,
        _ if is_elsewhere(state, page) => DesignStanding::Task,
        (None, Some(ChoiceState::Open)) => DesignStanding::Offered,
        (None, Some(ChoiceState::Chosen)) => DesignStanding::Chosen,
        (None, None) => DesignStanding::Drawn,
    }
}

/// A page that arrived, the task that built it, and each of its frames with the screen it is now.
type Arrival = (String, u32, Vec<(String, String)>);

/// Takes the pages off Coming Next whose task is done and whose frames are on the Built shelf, and answers
/// their ids. Call it when the files were read and after a landing. A page stays while one of its states
/// is not there, or is there as it was before, and while a difference is left open: the person looks at it.
pub fn arrived(change: &mut Change<'_>) -> Vec<String> {
    let state = &*change.state;
    let arrivals: Vec<Arrival> = {
        let book = &state.design;
        let built = Built::of(book);
        let next = book.pages.iter().filter(|p| p.shelf == DesignShelf::Next && p.problem.is_none());
        next.filter(|p| standing(state, p) == DesignStanding::Built && stories::differences(state, p) == 0)
            .filter_map(|p| Some((p.id.clone(), own_task(state, p)?, built.became(&wanted(book, p))?)))
            .collect()
    };
    let mut gone = Vec::with_capacity(arrivals.len());
    for (id, task, became) in arrivals {
        let title = change.state.design.pages.iter().find(|p| p.id == id).map(|p| p.title.clone()).unwrap_or_default();
        // An entry it drew is drawn by the product now.
        for e in &mut change.state.design.entries {
            if let Some((_, screen)) = became.iter().find(|(frame, _)| e.frame.as_ref() == Some(frame)) {
                e.frame = Some(screen.clone());
            }
        }
        take_page(change, &id);
        let mut screens: Vec<String> = Vec::new();
        for (_, screen) in became {
            if !screens.contains(&screen) {
                screens.push(screen);
            }
        }
        let left = DesignLeft {
            page: id.clone(),
            title: title.clone(),
            why: LeftWhy::Built,
            became: screens,
            task: change.state.tasks.get(&task).map(|t| t.card.title.clone()),
            on: day(change.now_ms),
        };
        change.state.design.left.insert(0, left);
        note(change, format!("“{title}” is on the Built shelf. #{task} built it."));
        change.touch(task);
        gone.push(id);
    }
    gone
}

/// The Built shelf, to look screens up in.
struct Built<'a> {
    frames: HashMap<&'a str, &'a DesignFrame>,
}

impl<'a> Built<'a> {
    fn of(book: &'a DesignBook) -> Self {
        let built = |f: &&DesignFrame| book.pages.iter().any(|p| p.id == f.page && p.shelf == DesignShelf::Built);
        Self { frames: book.frames.iter().filter(built).map(|f| (f.id.as_str(), f)).collect() }
    }

    fn drawing(&self, screen: &str, state: &str) -> Option<&str> {
        self.frames.get(screen)?.states.iter().find(|s| s.id == state)?.digest.as_deref()
    }

    /// Each frame with the screen it is now; `None` while one of them is not there.
    fn became(&self, frames: &[&DesignFrame]) -> Option<Vec<(String, String)>> {
        let there = |f: &DesignFrame| f.states.iter().all(|s| self.is_there(&f.screen(), s));
        let all = !frames.is_empty() && frames.iter().all(|f| there(f));
        all.then(|| frames.iter().map(|f| (f.id.clone(), f.screen())).collect())
    }

    /// Whether the state is built, and is another drawing than the one the proposal began with.
    fn is_there(&self, screen: &str, state: &DesignFrameState) -> bool {
        let Some(now) = self.drawing(screen, &state.id) else { return false };
        let Some(from) = state.from.as_ref().and_then(|f| f.parse::<Spot>().ok()) else { return true };
        // The drawing it began with has changed since. When it becomes another one than that, the two are
        // compared as long as the first one is still what it began with.
        let frame = from.frame_id();
        let first = || self.frames.get(frame.as_str()).and_then(|f| f.states.first()).map(|s| s.id.clone());
        let from = from.state.or_else(first).unwrap_or_default();
        let itself = frame == screen && from == state.id;
        state.moved_on || !itself && self.drawing(&frame, &from) != Some(now)
    }
}
