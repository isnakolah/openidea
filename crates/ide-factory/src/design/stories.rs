//! Approving: designs of Coming Next become user stories on the board, and a story is taken back.
//!
//! [`plan`] says which stories there will be, with a factory and without one. Without one the host keeps
//! them ([`KeptApproval`]) and has them made when the factory starts ([`make_kept`]).

use super::task::{self, Stop, card, own_task, wanted};
use super::{note, voice};
use crate::change::Change;
use crate::model::*;
use crate::state::{DesignStory, State, StoryPage, TaskRecord};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use ide_design::draw::one_line;
use serde::{Deserialize, Serialize};

/// A story of more designs than this has a sub-task for each part.
const BIG: usize = 12;
/// Designs of a big story that stand in no part.
const OTHER: &str = "Other";
/// Said of an acceptance line the comparison passed.
pub(crate) const MATCHES: &str = "Held beside its design. Nothing differs.";
/// Begins the approval of a task an earlier version made of a design.
const OF_TASK: &str = "task-";

/// One story as it will be made.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedStory {
    pub title: String,
    pub feature: Option<StoryFeature>,
    /// Named after its one design, and not after the feature.
    pub by_design: bool,
    pub pages: Vec<String>,
}

/// A story that was approved while there is no factory. The host keeps it with the project.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptApproval {
    pub id: String,
    pub by: String,
    pub at_ms: f64,
    pub story: PlannedStory,
    #[serde(default)]
    pub size: Option<TaskSize>,
    #[serde(default)]
    pub again: bool,
}

/// Where the designs are, and what is known of their approvals.
#[derive(Clone, Copy)]
pub enum Known<'a> {
    Factory(&'a State),
    Files(&'a DesignBook, &'a [KeptApproval]),
}

impl<'a> Known<'a> {
    fn book(self) -> &'a DesignBook {
        match self {
            Self::Factory(state) => &state.design,
            Self::Files(book, _) => book,
        }
    }

    fn stop(self, page: &DesignPage, again: bool) -> Option<Stop> {
        let (book, kept) = match self {
            Self::Factory(state) => return task::stop(state, page, again),
            Self::Files(book, kept) => (book, kept),
        };
        if let Some(stop) = task::not_ready(book, page) {
            return Some(stop);
        }
        if kept.iter().any(|k| k.story.pages.contains(&page.id)) {
            let says = IdeError::new(ErrorKind::AlreadyExists, "This design is approved already.");
            return Some(Stop { why: DesignLeftOutWhy::Approved, number: None, says });
        }
        (page.task.is_some() && !again).then(task::elsewhere)
    }
}

/// The story of an approval that makes several.
pub fn approval_id(id: &str, at: usize) -> String {
    if at == 0 { id.to_owned() } else { format!("{id}-{}", at + 1) }
}

/// The id whoever approves gave the approval.
pub fn checked_id(id: &str) -> IdeResult<&str> {
    let id = id.trim();
    if id.is_empty() || id.starts_with(OF_TASK) {
        return Err(IdeError::invalid("An approval needs an id of its own"));
    }
    Ok(id)
}

fn is_of(approval: &str, id: &str) -> bool {
    let rest = approval.strip_prefix(id);
    rest.is_some_and(|r| r.is_empty() || r.strip_prefix('-').is_some_and(|n| n.parse::<usize>().is_ok()))
}

/// The pages that were asked for, in list order, without those that were unticked.
fn asked<'a>(book: &'a DesignBook, asked: &DesignApprove) -> IdeResult<Vec<&'a DesignPage>> {
    for id in &asked.groups {
        super::known_group(book, Some(id.clone()))?;
    }
    for id in &asked.pages {
        super::page_at(book, id)?;
    }
    let named = |p: &DesignPage| asked.pages.contains(&p.id);
    let narrowed = |group: &String| book.pages.iter().any(|p| p.group.as_ref() == Some(group) && named(p));
    let whole = |p: &DesignPage| {
        let group = p.group.as_ref().filter(|g| p.shelf == DesignShelf::Next && asked.groups.contains(g));
        group.is_some_and(|g| !narrowed(g))
    };
    let all: Vec<&DesignPage> = book.pages.iter().filter(|p| named(p) || whole(p)).collect();
    if all.is_empty() && !asked.groups.is_empty() {
        return Err(IdeError::invalid("There are no designs in it yet."));
    }
    Ok(all.into_iter().filter(|p| !asked.leave_out.contains(&p.id)).collect())
}

fn feature(book: &DesignBook, page: &DesignPage) -> Option<StoryFeature> {
    let group = book.groups.iter().find(|g| Some(&g.id) == page.group.as_ref())?;
    Some(StoryFeature { id: group.id.clone(), title: group.title.clone() })
}

/// The stories `what` makes, in list order. Refused when nothing can be approved, with the first reason.
pub fn plan(known: Known<'_>, what: &DesignApprove) -> IdeResult<Vec<PlannedStory>> {
    let book = known.book();
    let single = what.groups.is_empty() && what.pages.len() == 1;
    let mut stories: Vec<PlannedStory> = Vec::new();
    let mut first: Option<IdeError> = None;
    for page in asked(book, what)? {
        if let Some(stop) = known.stop(page, what.again) {
            first.get_or_insert(stop.says);
            continue;
        }
        let feature = feature(book, page);
        let by_design = what.each || single || feature.is_none();
        if !by_design && let Some(same) = stories.iter_mut().find(|s| !s.by_design && s.feature == feature) {
            same.pages.push(page.id.clone());
            continue;
        }
        let title = feature.as_ref().filter(|_| !by_design).map_or_else(|| page.title.clone(), |f| f.title.clone());
        stories.push(PlannedStory { title, feature, by_design, pages: vec![page.id.clone()] });
    }
    if stories.is_empty() {
        return Err(first.unwrap_or_else(|| IdeError::invalid("Tick at least one design.")));
    }
    Ok(stories)
}

/// What was asked for and could not be approved. `made`: the pages that were.
pub fn left_out(known: Known<'_>, what: &DesignApprove, made: &[String]) -> IdeResult<Vec<DesignLeftOut>> {
    let all = asked(known.book(), what)?;
    let left = all.into_iter().filter(|p| !made.contains(&p.id)).filter_map(|p| {
        let stop = known.stop(p, what.again)?;
        Some(DesignLeftOut { page: p.id.clone(), title: p.title.clone(), why: stop.why, number: stop.number })
    });
    Ok(left.collect())
}

/// The answer to an approval that was carried out by the factory.
pub fn approved(state: &State, id: &str, what: &DesignApprove) -> IdeResult<DesignApproved> {
    let made = state.design_local.stories.iter().filter(|s| is_of(&s.approval, id));
    let stories: Vec<DesignApprovedStory> = made
        .map(|s| DesignApprovedStory {
            approval: s.approval.clone(),
            title: state.tasks.get(&s.task).map(|t| t.card.title.clone()).unwrap_or_default(),
            number: Some(s.task),
            designs: s.designs.iter().map(|d| d.page.clone()).collect(),
        })
        .collect();
    let covered: Vec<String> = stories.iter().flat_map(|s| s.designs.clone()).collect();
    Ok(DesignApproved { left_out: left_out(Known::Factory(state), what, &covered)?, stories, kept: false })
}

// ---------------------------------------------------------------------------------------------
// Making the stories

/// Who approved, and when.
struct Approved {
    id: String,
    by: String,
    at_ms: f64,
    size: Option<TaskSize>,
}

pub(super) fn approve(change: &mut Change<'_>, id: &str, what: &DesignApprove) -> IdeResult<()> {
    let id = checked_id(id)?;
    let stories = plan(Known::Factory(change.state), what)?;
    if change.state.design_local.stories.iter().any(|s| is_of(&s.approval, id)) {
        return Err(IdeError::new(ErrorKind::AlreadyExists, "This was approved already."));
    }
    let mut first = None;
    for (at, story) in stories.iter().enumerate() {
        let approved = Approved { id: approval_id(id, at), by: change.author(), at_ms: change.now_ms, size: what.size };
        let task = make(change, story, approved)?;
        first.get_or_insert(task);
    }
    change.task = first;
    change.made = first.map(|id| id.to_string());
    Ok(())
}

/// Makes the story of an approval that was kept, once: a second time it changes nothing. `None` when there
/// is nothing to make. What changed meanwhile is built as it is now; a design that can't be built any more
/// is left out, and the history says so.
pub fn make_kept(change: &mut Change<'_>, kept: &KeptApproval) -> IdeResult<Option<u32>> {
    if change.state.design_local.stories.iter().any(|s| s.approval == kept.id) {
        return Ok(None);
    }
    let mut story = PlannedStory { pages: Vec::new(), ..kept.story.clone() };
    let mut left = Vec::new();
    for id in &kept.story.pages {
        let Some(page) = change.state.design.pages.iter().find(|p| p.id == *id) else { continue };
        match task::stop(change.state, page, kept.again) {
            None => {
                story.pages.push(id.clone());
                if story.by_design {
                    story.title.clone_from(&page.title);
                }
            }
            Some(stop) => {
                left.push(format!("{} was approved and is not on the board: {}", page.title, stop.says.message))
            }
        }
    }
    for line in left {
        note(change, line);
    }
    if story.pages.is_empty() {
        return Ok(None);
    }
    if let Some(feature) = &mut story.feature
        && let Some(group) = change.state.design.groups.iter().find(|g| g.id == feature.id)
    {
        feature.title.clone_from(&group.title);
        if !story.by_design {
            story.title.clone_from(&group.title);
        }
    }
    let approved = Approved { id: kept.id.clone(), by: kept.by.clone(), at_ms: kept.at_ms, size: kept.size };
    let id = make(change, &story, approved)?;
    crate::engine::leave(change, id)?;
    Ok(Some(id))
}

/// The pages of a big story by the parts of its group, in the order of the rows. Empty when it has no
/// sub-tasks.
fn in_parts<'a>(group: Option<&DesignGroup>, pages: &[&'a DesignPage]) -> Vec<(String, Vec<&'a DesignPage>)> {
    let Some(group) = group.filter(|_| pages.len() > BIG) else { return Vec::new() };
    let of = |part: &str| pages.iter().filter(|p| p.part.as_deref() == Some(part)).copied().collect::<Vec<_>>();
    let mut out: Vec<(String, Vec<&DesignPage>)> =
        group.parts.iter().map(|p| (p.title.clone(), of(&p.id))).filter(|(_, pages)| !pages.is_empty()).collect();
    if out.len() < 2 {
        return Vec::new();
    }
    let known = |p: &DesignPage| p.part.as_ref().is_some_and(|id| group.parts.iter().any(|part| part.id == *id));
    let rest: Vec<&DesignPage> = pages.iter().filter(|p| !known(p)).copied().collect();
    if !rest.is_empty() {
        out.push((OTHER.to_owned(), rest));
    }
    out
}

fn designs(n: usize) -> String {
    if n == 1 { "1 design".to_owned() } else { format!("{n} designs") }
}

fn make(change: &mut Change<'_>, story: &PlannedStory, approved: Approved) -> IdeResult<u32> {
    let factory = task::word(change.state);
    let book = &change.state.design;
    let group = story.feature.as_ref().and_then(|f| book.groups.iter().find(|g| g.id == f.id));
    let sentence = group.and_then(|g| g.story.as_deref());
    let pages: Vec<&DesignPage> = story.pages.iter().filter_map(|id| book.pages.iter().find(|p| p.id == *id)).collect();
    let parts = if story.by_design { Vec::new() } else { in_parts(group, &pages) };

    let mut whole = card(book, &story.title, sentence, &pages, approved.size);
    let goal = whole.goal.clone();
    let sub_tasks: Vec<NewTask> =
        parts.iter().map(|(title, pages)| card(book, title, Some(&goal), pages, None)).collect();
    if !parts.is_empty() {
        whole.checks.clear();
        whole.includes = parts.iter().map(|(title, pages)| format!("{title}: {}", designs(pages.len()))).collect();
    }
    // Page, title, screens and acceptance line, by the task that builds them.
    let lines = |pages: &[&DesignPage]| -> Vec<(String, String, u32, String)> {
        let checks = task::acceptance(pages);
        let screens = |p: &DesignPage| wanted(book, p).len() as u32;
        pages.iter().zip(checks).map(|(p, check)| (p.id.clone(), p.title.clone(), screens(p), check)).collect()
    };
    let built: Vec<Vec<(String, String, u32, String)>> =
        if parts.is_empty() { vec![lines(&pages)] } else { parts.iter().map(|(_, pages)| lines(pages)).collect() };

    let (id, made) = crate::engine::add_story(change, whole, sub_tasks)?;
    let tasks = if made.is_empty() { vec![id] } else { made };
    let mut all = Vec::with_capacity(story.pages.len());
    for (task, lines) in tasks.into_iter().zip(built) {
        let Some(record) = change.state.tasks.get_mut(&task) else { continue };
        // What the person approved is not changed by the team, also when the factory makes it later.
        record.checks_locked |= approved.by == "You";
        for (page, title, screens, text) in lines {
            let check = record.checks.iter().find(|k| k.text == text).map(|k| k.id.clone()).unwrap_or_default();
            all.push(StoryPage { page, title, screens, task, check });
        }
    }
    for design in &all {
        // The number stays here: in the files it would say nothing on another computer.
        let to = DesignTask { number: None, title: design.title.clone(), factory: factory.clone() };
        if let Some(page) = change.state.design.pages.iter_mut().find(|p| p.id == design.page) {
            page.task = Some(to);
        }
        change.state.design_local.tasks.insert(design.page.clone(), design.task);
        change.state.design_local.built.remove(&design.page);
    }
    note(change, format!("{} approved {}: #{id}", voice(&approved.by), story.title));
    change.state.design_local.stories.push(DesignStory {
        approval: approved.id,
        task: id,
        feature: story.feature.clone(),
        by_design: story.by_design,
        by: approved.by,
        at_ms: approved.at_ms,
        size: approved.size,
        designs: all,
    });
    Ok(id)
}

// ---------------------------------------------------------------------------------------------
// Taking back

/// The story an approval made.
fn story_of(state: &State, approval: &str) -> IdeResult<u32> {
    let made = state.design_local.stories.iter().rev().find(|s| s.approval == approval).map(|s| s.task);
    let of_task = || {
        let id = approval.strip_prefix(OF_TASK)?.parse::<u32>().ok()?;
        state.design_local.tasks.values().any(|t| *t == id).then_some(id)
    };
    let id = made.or_else(of_task).filter(|id| state.tasks.contains_key(id));
    id.ok_or_else(|| IdeError::not_found("This approval is not known any more."))
}

/// Whether an approval has its story, also when that was taken back.
pub fn knows(state: &State, approval: &str) -> bool {
    story_of(state, approval).is_ok()
}

/// Whether a Builder has picked it up, or one of its sub-tasks.
fn has_begun(state: &State, id: u32) -> bool {
    let begun = |t: &TaskRecord| t.card.state != TaskState::Planned || t.started_ms.is_some() || t.lease.is_some();
    let Some(story) = state.tasks.get(&id) else { return false };
    begun(story) || story.parts.iter().filter_map(|p| state.tasks.get(p)).any(begun)
}

pub(super) fn take_back(change: &mut Change<'_>, approval: &str) -> IdeResult<()> {
    let id = story_of(change.state, approval)?;
    change.task = Some(id);
    let task = &change.state.tasks[&id];
    if task.is_aside() && !crate::engine::is_left(change.state, task) {
        return Ok(());
    }
    if has_begun(change.state, id) {
        return Err(IdeError::invalid(format!("Work has begun on #{id}.")));
    }
    let title = task.card.title.clone();
    // Kept off the board rather than erased. A task that is set aside builds no design.
    crate::engine::take_story_back(change, id)?;
    note(change, format!("{} took back the approval of {title}: #{id}", voice(&change.author())));
    Ok(())
}

/// What approves the designs of `approval` once more, with the same choices.
pub fn again(state: &State, approval: &str) -> IdeResult<DesignApprove> {
    let id = story_of(state, approval)?;
    let story = state.design_local.stories.iter().rev().find(|s| s.task == id);
    let Some(story) = story else {
        let pages = state.design_local.tasks.iter().filter(|(_, t)| **t == id).map(|(p, _)| p.clone()).collect();
        return Ok(DesignApprove { pages, ..DesignApprove::default() });
    };
    let pages = story.designs.iter().map(|d| d.page.clone()).collect();
    let planned =
        PlannedStory { title: String::new(), feature: story.feature.clone(), by_design: story.by_design, pages };
    Ok(planned.again(&state.design, story.size, false))
}

impl PlannedStory {
    fn again(&self, book: &DesignBook, size: Option<TaskSize>, again: bool) -> DesignApprove {
        let there = |id: &&String| book.pages.iter().any(|p| p.id == **id && p.shelf == DesignShelf::Next);
        let feature = self.feature.as_ref().filter(|f| !self.by_design && book.groups.iter().any(|g| g.id == f.id));
        DesignApprove {
            groups: feature.map(|f| f.id.clone()).into_iter().collect(),
            pages: self.pages.iter().filter(there).cloned().collect(),
            size,
            again,
            ..DesignApprove::default()
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Without a factory

impl KeptApproval {
    /// What approves the same once more.
    pub fn again(&self, book: &DesignBook) -> DesignApprove {
        self.story.again(book, self.size, self.again)
    }
}

/// The book of a project without a factory as it is shown: with what was approved.
pub fn shown_kept(book: &mut DesignBook, kept: &[KeptApproval]) {
    for page in book.pages.iter_mut().filter(|p| p.shelf == DesignShelf::Next) {
        let Some(k) = kept.iter().find(|k| k.story.pages.contains(&page.id)) else { continue };
        page.standing = Some(DesignStanding::Task);
        page.task = None;
        page.approval = Some(DesignApproval {
            id: k.id.clone(),
            story: None,
            kept: true,
            by: Some(k.by.clone()),
            at_ms: Some(k.at_ms),
            picked_up: None,
            can_take_back: true,
        });
    }
}

/// Sets who wants a group's designs and why; an empty text takes it away. Whether it is another one now.
pub fn keep_story(book: &mut DesignBook, group: &str, text: &str) -> IdeResult<bool> {
    let there = book.groups.iter_mut().find(|g| g.id == group);
    let there = there.ok_or_else(|| IdeError::not_found(format!("There is no group {group}")))?;
    let story = one_line(text);
    let changed = there.story != story;
    there.story = story;
    Ok(changed)
}

// ---------------------------------------------------------------------------------------------
// What the page, the card and the task show

/// What is left open of the last comparison. Nothing once the person said it looks right.
fn open(built: &DesignBuilt) -> u32 {
    if built.accepted {
        return 0;
    }
    (built.differences.len() + built.frames.iter().map(|f| f.differences.len()).sum::<usize>()) as u32
}

/// What the comparison of a page left open, when it was about what `task` has built now.
fn compared(state: &State, page: &str, task: u32) -> Option<u32> {
    let now = state.tasks.get(&task)?.card.candidate.as_ref()?;
    state.design_local.built.get(page).filter(|b| b.candidate == *now).map(open)
}

pub(super) fn differences(state: &State, page: &DesignPage) -> u32 {
    own_task(state, page).and_then(|task| compared(state, &page.id, task)).unwrap_or(0)
}

/// Who took the task on, and when.
fn picked_up(state: &State, task: u32) -> Option<DesignPickedUp> {
    let task = state.tasks.get(&task)?;
    let builds = |name: &&str| state.member(name).is_none_or(|m| m.role != Role::Tester);
    let by = task.holder().filter(builds).or_else(|| task.candidate().map(|k| k.by.as_str()));
    let by = by.or_else(|| task.card.people.first().map(String::as_str))?;
    Some(DesignPickedUp { by: by.to_owned(), at_ms: task.started_ms? })
}

/// The approval that has a page built.
pub(super) fn approval(state: &State, page: &DesignPage) -> Option<DesignApproval> {
    let task = own_task(state, page)?;
    let has = |s: &&DesignStory| s.designs.iter().any(|d| d.page == page.id && d.task == task);
    let story = state.design_local.stories.iter().rev().find(has);
    let id = story.map_or(task, |s| s.task);
    Some(DesignApproval {
        id: story.map_or_else(|| format!("{OF_TASK}{task}"), |s| s.approval.clone()),
        story: Some(id),
        kept: false,
        by: story.map(|s| s.by.clone()),
        at_ms: story.map(|s| s.at_ms),
        picked_up: picked_up(state, task),
        can_take_back: !has_begun(state, id),
    })
}

/// Whether the task is a story, or a sub-task of one.
pub(crate) fn builds(state: &State, task: u32) -> bool {
    story_with(state, task).is_some()
}

fn story_with(state: &State, task: u32) -> Option<&DesignStory> {
    state.design_local.stories.iter().rev().find(|s| s.task == task || s.designs.iter().any(|d| d.task == task))
}

/// The designs `task` builds, itself or in its sub-tasks.
fn designs_of(story: &DesignStory, task: u32) -> impl Iterator<Item = &StoryPage> {
    story.designs.iter().filter(move |d| story.task == task || d.task == task)
}

/// Whether the task builds other designs than `page` too.
pub(super) fn has_others(state: &State, task: u32, page: &str) -> bool {
    story_with(state, task).is_some_and(|s| s.designs.iter().any(|d| d.page != page))
}

/// Where the acceptance line of a design stands.
fn line_state(state: &State, design: &StoryPage) -> CheckState {
    let Some(task) = state.tasks.get(&design.task) else { return CheckState::NotRun };
    let check = task.checks.iter().find(|k| k.id == design.check).map_or(CheckState::NotRun, |k| k.state);
    let is_done = task.card.state == TaskState::Done;
    match compared(state, &design.page, design.task) {
        Some(0) if is_done || check != CheckState::Failed => CheckState::Passed,
        Some(open) if open > 0 => CheckState::Failed,
        // Done on the person's word: nothing proves it, and nothing is left to do.
        _ if is_done && check != CheckState::Failed => CheckState::Passed,
        _ => check,
    }
}

/// The acceptance line `check` of a task: `None` when it is about no design on Coming Next, `Some(None)`
/// while what is built now was not compared, else what is left open.
pub(crate) fn line(state: &State, task: u32, check: &str) -> Option<Option<u32>> {
    let story = story_with(state, task)?;
    let design = story.designs.iter().find(|d| d.task == task && d.check == check)?;
    state.design.pages.iter().find(|p| p.id == design.page && p.shelf == DesignShelf::Next)?;
    Some(compared(state, &design.page, task))
}

/// Brings the acceptance line of a page in line with its comparison, while its task is tested.
pub(super) fn settle_line(change: &mut Change<'_>, page: &str, task: u32) {
    let Some(open) = compared(change.state, page, task) else { return };
    let line = story_with(change.state, task).and_then(|s| s.designs.iter().find(|d| d.task == task && d.page == page));
    let Some(check) = line.map(|d| d.check.clone()) else { return };
    let (by, now) = (change.author(), change.now_ms);
    let Some(record) = change.state.tasks.get_mut(&task) else { return };
    if !matches!(record.card.state, TaskState::Testing | TaskState::NeedsYou) {
        return;
    }
    let candidate = record.card.candidate.clone();
    let Some(check) = record.checks.iter_mut().find(|k| k.id == check) else { return };
    check.state = if open == 0 { CheckState::Passed } else { CheckState::Failed };
    check.note = match open {
        0 => Some(MATCHES.into()),
        1 => Some("One thing differs from the design.".into()),
        n => Some(format!("{n} things differ from the design.")),
    };
    (check.expected, check.cause) = (None, None);
    check.candidate = candidate;
    (check.by, check.at_ms) = (Some(by), Some(now));
}

/// A story of designs, or a tracker's ticket that calls itself one.
pub(crate) fn kind(state: &State, task: &TaskRecord) -> Option<TaskKind> {
    let is_story = |kind: &String| kind.split_whitespace().last().is_some_and(|w| w.eq_ignore_ascii_case("story"));
    let mirror = task.card.mirror.as_ref().and_then(|m| m.issue_type.as_ref());
    let tracked = mirror.or_else(|| task.ticket.as_ref().and_then(|t| t.kind.as_ref())).is_some_and(is_story);
    let approved = state.design_local.stories.iter().any(|s| s.task == task.card.id);
    (tracked || approved).then_some(TaskKind::Story)
}

/// How far the designs of a card are.
pub(crate) fn on_card(state: &State, task: u32) -> Option<CardDesigns> {
    let story = story_with(state, task)?;
    let is_built = |d: &&StoryPage| line_state(state, d) == CheckState::Passed;
    let at_work = |d: &&StoryPage| {
        let at = state.tasks.get(&d.task).map(|t| t.card.state);
        matches!(at, Some(TaskState::Building | TaskState::Testing | TaskState::Review | TaskState::NeedsYou))
    };
    Some(CardDesigns {
        built: designs_of(story, task).filter(is_built).count() as u32,
        total: designs_of(story, task).count() as u32,
        now: designs_of(story, task).filter(at_work).find(|d| !is_built(d)).map(|d| d.title.clone()),
    })
}

/// What an agent reads of a task that builds several designs: each is read by itself.
pub fn told(state: &State, task: u32) -> Option<String> {
    let shown = of_task(state, task).filter(|s| s.designs.len() > 1)?;
    let mut out = format!(
        "#{task} builds {}. design_read each one with brief and `at`, one after the other:\n",
        designs(shown.designs.len())
    );
    for d in &shown.designs {
        let stands = match (d.state, d.differences) {
            _ if d.picture.is_none() => ", not on Coming Next any more",
            (CheckState::Passed, _) => ", looks as drawn",
            (_, 1..) => ", differs from its design",
            _ => "",
        };
        out.push_str(&format!("- {}: {}{stands}\n", d.page, d.title));
    }
    Some(out)
}

/// What a task shows of the designs it builds.
pub(crate) fn of_task(state: &State, task: u32) -> Option<TaskStory> {
    let story = story_with(state, task)?;
    let book = &state.design;
    let picture = |d: &StoryPage| {
        let page = book.pages.iter().find(|p| p.id == d.page && p.shelf == DesignShelf::Next)?;
        let drawn =
            |f: &DesignFrame| f.states.iter().find(|s| s.digest.is_some()).map(|s| format!("{}/{}", f.id, s.id));
        wanted(book, page).into_iter().find_map(drawn)
    };
    let has = |d: &StoryPage| {
        let checks = state.tasks.get(&d.task).map(|t| &t.checks);
        checks.is_some_and(|all| all.iter().any(|k| k.id == d.check))
    };
    let designs = designs_of(story, task).map(|d| StoryDesign {
        page: d.page.clone(),
        title: d.title.clone(),
        screens: d.screens,
        task: d.task,
        check: has(d).then(|| d.check.clone()),
        state: line_state(state, d),
        picture: picture(d),
        differences: compared(state, &d.page, d.task).unwrap_or(0),
    });
    Some(TaskStory {
        feature: story.feature.clone(),
        approved_by: story.by.clone(),
        approved_at_ms: story.at_ms,
        designs: designs.collect(),
    })
}
