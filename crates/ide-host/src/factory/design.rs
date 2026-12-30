//! The design book of the project: everything under `.openidea/design/` of its main checkout.
//!
//! The files are the project's, and Git's. The factory's record has the same book, to be shown and changed at
//! once. [`sync`] keeps the two in line, [`merge`] says what happens where both changed. Who draws, in the
//! window or as an agent, goes through here: the drawing is planned from the files, asked of the record and
//! then written. [`drawings`] puts drawings together to be shown, and [`proof`] holds them beside what was built.

mod approvals;
mod bring;
mod capture;
mod drawings;
mod gather;
mod merge;
mod pictures;
mod proof;
mod sync;

pub use approvals::{approve, choose, set_story, take_back};
pub use capture::{
    CaptureAsk, DesignCaptureJob, DesignCaptureWanted, DesignCaptured, DesignFailed, DesignRawFile, DesignRefused,
    PictureAsk, accept, asked, capture, claimed, ended, sent, split, when_running,
};
pub use drawings::Source;
pub use gather::capture_command;
pub(crate) use merge::is_comment;
pub use sync::{filled, foundations, on_disk, put_back, start, sync, write_book};

use super::runner::Running;
use crate::ops::blocking;
use ide_agent::AgentTaskFactory;
use ide_core::{IdeError, IdeResult};
use ide_design::draw::{NewFrame, PageInput, ReadInput, arrange, brief_text, plan_text, read_text};
use ide_design::files::from_file;
use ide_design::{Change, CopyTo, MOST_DRAWING, Plan, Spot, digest, free, plan_change, plan_copy, written};
use ide_factory::design as engine;
use ide_factory::{
    Actor, DesignBook, DesignDifference, DesignFrame, DesignFrameChange, DesignFrameState, DesignPageChange,
    DesignShelf, DesignStateTitle, DesignVersion, Factory, FactoryAction, FactoryPaths, FactoryReceipt, FactoryRequest,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::Path;
use std::sync::Arc;
use sync::{Desk, Memory, desk};

pub const FOLDER: &str = ide_design::FOLDER;
const BOOK: &str = "book.json";

/// The book when it is another one than the window has.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignRead {
    /// Names what the book is now. Given back as `known`, the same book is not sent again.
    pub stamp: String,
    pub book: Option<DesignBook>,
}

/// Which drawing is wanted. A `spot` is `page/frame/state`; without the state it is the frame's first.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum DesignDrawingOf {
    State {
        spot: String,
    },
    /// An earlier drawing of a state.
    Version {
        spot: String,
        digest: String,
    },
    /// The built screen as it was when the state was copied from it.
    From {
        spot: String,
    },
    /// What a task built, as it was compared.
    Document {
        digest: String,
    },
    /// A version of an entry.
    Entry {
        digest: String,
    },
}

/// A whole still document, or why there is none.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignDrawing {
    pub document: Option<String>,
    pub problem: Option<String>,
}

/// What a state changes of the built screen it was copied from.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DesignDifferences {
    pub from: Option<String>,
    /// The built screen has changed since.
    pub moved_on: bool,
    pub differences: Vec<DesignDifference>,
    /// The page's own rules that it uses.
    pub css: String,
    pub tokens: Vec<String>,
    /// The source files of what changed.
    pub sources: Vec<String>,
}

/// What the page itself can draw: no markup passes through the window.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum DesignDrawRequest {
    /// Without a page it goes on a new one with this title. One state of a screen the page has already
    /// becomes a new state there.
    Copy { from: String, all_states: bool, page: Option<String>, title: Option<String> },
    /// A copy of a state as a new one.
    State { spot: String, title: String },
    /// An earlier drawing again.
    Restore { spot: String, digest: String },
}

/// What `design_compare` says. No `differences`: nobody said anything. An empty list: nothing else differs.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CompareAsk {
    pub page: String,
    pub picture: Option<String>,
    pub checked: Option<String>,
    pub differences: Option<Vec<String>>,
}

fn request(action: FactoryAction) -> FactoryRequest {
    FactoryRequest { id: uuid::Uuid::new_v4().simple().to_string(), action }
}

// ---------------------------------------------------------------------------------------------
// Showing

/// The project has no book. A stamp that names none tells it from a book that is still the same.
pub fn no_book() -> DesignRead {
    DesignRead { stamp: String::new(), book: None }
}

pub async fn read(source: impl Into<Source>, paths: &FactoryPaths, known: Option<&str>) -> IdeResult<DesignRead> {
    drawings::read(&source.into(), paths, known).await
}

pub async fn drawing(source: impl Into<Source>, paths: &FactoryPaths, of: DesignDrawingOf) -> IdeResult<DesignDrawing> {
    drawings::drawing(&source.into(), paths, of).await
}

pub async fn versions(source: impl Into<Source>, spot: &str) -> IdeResult<Vec<DesignVersion>> {
    drawings::versions(&source.into(), spot).await
}

pub async fn difference(source: impl Into<Source>, paths: &FactoryPaths, spot: &str) -> IdeResult<DesignDifferences> {
    drawings::difference(&source.into(), paths, spot).await
}

// ---------------------------------------------------------------------------------------------
// Drawing

struct Drawn {
    said: String,
    receipt: FactoryReceipt,
}

/// What has to be kept before a plan is carried out.
struct Prepared {
    plan: Plan,
    said: String,
    /// Styles and first drawings, which the record does not have.
    beside: Vec<(String, String)>,
    /// What stood in a file that no digest names: too large, or no drawing at all.
    unnamed: Vec<(String, String)>,
}

fn prepare(
    root: &Path,
    book: &DesignBook,
    desk: &Desk,
    drawings: &ide_factory::Drawings,
    plan: impl FnOnce(&Path, &DesignBook) -> IdeResult<Plan>,
) -> IdeResult<Prepared> {
    let plan = plan(root, book)?;
    let said = plan_text(root, book, &drawings::shared(desk, root)?.1, &plan)?;
    let mut beside = Vec::new();
    for (path, content) in &plan.put {
        let is_first = path.contains("/from/");
        if path.ends_with(".html") && content.len() > MOST_DRAWING {
            return Err(IdeError::invalid(format!(
                "The drawing would be {} KB. At most {} KB fit. Cut it, or put a large picture in smaller.",
                content.len().div_ceil(1024),
                MOST_DRAWING >> 10
            )));
        }
        drawings.put(content)?;
        if is_first || path.ends_with(".css") {
            beside.push((path.clone(), content.clone()));
        }
    }
    let mut unnamed = Vec::new();
    for frame in &plan.frames {
        let Some(there) = book.frames.iter().find(|f| f.id == frame.id) else { continue };
        for state in &there.states {
            let path = merge::drawing_of(&frame.page, frame.name(), &state.id);
            if !plan.put.iter().any(|(put, _)| *put == path) {
                continue;
            }
            if let Ok(text) = std::fs::read_to_string(root.join(FOLDER).join(&path)) {
                let is = drawings.put(&text)?;
                if state.digest.is_none() {
                    unnamed.push((format!("{}/{}", frame.id, state.id), is));
                }
            }
        }
    }
    Ok(Prepared { plan, said, beside, unnamed })
}

/// Draws: the files are read, the plan is made from them, the record is asked, and then it is written.
async fn draw(
    factory: &Factory,
    paths: &FactoryPaths,
    actor: Actor,
    plan: impl FnOnce(&Path, &DesignBook) -> IdeResult<Plan> + Send + 'static,
) -> IdeResult<Drawn> {
    let desk = desk(paths);
    let mut memory = desk.work.lock().await;
    sync::look_now(factory, paths, &mut memory).await?;
    let book = factory.read(|s| s.design.clone()).await?;
    let (root, at, drawings) = (paths.root.clone(), desk.clone(), factory.drawings().clone());
    let Prepared { plan, said, beside, unnamed } =
        blocking(move || prepare(&root, &book, &at, &drawings, plan)).await?;
    let before = sync::wait(factory, paths, beside).await?;
    // A state without a drawing goes along: the record keeps it and says why it is empty.
    let action = FactoryAction::DesignDraw { page: Box::new(plan.page), frames: plan.frames };
    let receipt = match factory.draw(actor, request(action)).await {
        Ok(receipt) => receipt,
        Err(e) => {
            let data = paths.data.clone();
            blocking(move || sync::save(&data, &before)).await?;
            return Err(e);
        }
    };
    if !unnamed.is_empty() {
        factory
            .record(|c| {
                unnamed.iter().for_each(|(spot, is)| engine::drew(c, spot, Some(is)));
                Ok(())
            })
            .await?;
    }
    write(factory, paths, &mut memory).await;
    Ok(Drawn { said, receipt })
}

/// The change is on record already, so a failure is only told and written with the next look.
async fn write(factory: &Factory, paths: &FactoryPaths, memory: &mut Memory) {
    if let Err(e) = sync::look(factory, paths, memory, None).await {
        tracing::warn!("factory: writing the design book: {}", e.message);
    }
}

pub async fn copy(running: &Arc<Running>, actor: Actor, from: Spot, all_states: bool, to: CopyTo) -> IdeResult<String> {
    let plan = move |root: &Path, book: &DesignBook| plan_copy(root, book, &from, all_states, &to);
    draw(&running.factory, &running.paths(), actor, plan).await.map(|drawn| drawn.said)
}

pub async fn change(running: &Arc<Running>, actor: Actor, change: Change) -> IdeResult<String> {
    let plan = move |root: &Path, book: &DesignBook| plan_change(root, book, &change);
    draw(&running.factory, &running.paths(), actor, plan).await.map(|drawn| drawn.said)
}

pub async fn new_frame(running: &Arc<Running>, actor: Actor, frame: NewFrame) -> IdeResult<String> {
    change(running, actor, Change::New(frame)).await
}

/// What the person draws from the window.
pub async fn drawn(factory: &Factory, paths: &FactoryPaths, asked: DesignDrawRequest) -> IdeResult<FactoryReceipt> {
    let done = match asked {
        DesignDrawRequest::Copy { from, all_states, page, title } => {
            let from: Spot = from.parse()?;
            let plan = move |root: &Path, book: &DesignBook| match page {
                Some(page) => match beside(book, &from, &page).filter(|_| !all_states) {
                    Some(frame) => plan_again(root, book, &from, frame, title.as_deref()),
                    None => plan_copy(root, book, &from, all_states, &CopyTo { page, title, option: None }),
                },
                None => {
                    let named = || book.frames.iter().find(|f| f.id == from.frame_id()).map(|f| f.title.clone());
                    let page = title.or_else(named).unwrap_or_default();
                    plan_copy(root, book, &from, all_states, &CopyTo { page, title: None, option: None })
                }
            };
            draw(factory, paths, Actor::Person, plan).await?
        }
        DesignDrawRequest::State { spot, title } => {
            let change = Change::Edit { spot: spot.parse()?, edits: Vec::new(), css: None, as_state: Some(title) };
            let plan = move |root: &Path, book: &DesignBook| plan_change(root, book, &change);
            draw(factory, paths, Actor::Person, plan).await?
        }
        DesignDrawRequest::Restore { spot, digest } => {
            let spot: Spot = spot.parse()?;
            let named = |s: &ide_factory::State| {
                let (frame, state) = state_in(&s.design, &spot)?;
                Ok::<_, IdeError>(format!("{}/{}", frame.id, state.id))
            };
            let earlier = factory.read(named).await??;
            let known = factory.read(|s| engine::versions(s, &earlier).iter().any(|v| v.digest == digest)).await?;
            let text = factory.drawings().get(&digest).filter(|_| known);
            let text = text.ok_or_else(|| IdeError::not_found("This drawing is not kept on this computer."))?;
            let plan = move |_: &Path, book: &DesignBook| plan_restored(book, &spot, &text);
            draw(factory, paths, Actor::Person, plan).await?
        }
    };
    Ok(done.receipt)
}

fn state_in<'a>(book: &'a DesignBook, spot: &Spot) -> IdeResult<(&'a DesignFrame, &'a DesignFrameState)> {
    let nothing = || IdeError::not_found(format!("The design book has no drawing {spot}"));
    let id = spot.frame_id();
    let frame = book.frames.iter().find(|f| f.id == id).ok_or_else(nothing)?;
    let state = match &spot.state {
        Some(state) => frame.states.iter().find(|s| s.id == *state),
        None => frame.states.first(),
    };
    Ok((frame, state.ok_or_else(nothing)?))
}

/// The frame of `page` that draws the built screen of `from`.
fn beside<'a>(book: &'a DesignBook, from: &Spot, page: &str) -> Option<&'a DesignFrame> {
    let is_built = book.pages.iter().any(|p| p.id == from.page && p.shelf == DesignShelf::Built);
    let screen = from.frame_id();
    book.frames.iter().find(|f| is_built && f.page == page && f.screen() == screen)
}

/// A built state again, beside what was made of it.
fn plan_again(
    root: &Path,
    book: &DesignBook,
    from: &Spot,
    frame: &DesignFrame,
    title: Option<&str>,
) -> IdeResult<Plan> {
    let (source, state) = state_in(book, from)?;
    let page = book.pages.iter().find(|p| p.id == frame.page).cloned();
    let page = page.ok_or_else(|| IdeError::not_found("That page is gone"))?;
    let spot = Spot { state: Some(state.id.clone()), ..from.clone() };
    let html = ide_design::tidy(&ide_design::drawing(root, &spot)?)?;
    let mut frame = frame.clone();
    let id = free(&state.id, |id| frame.states.iter().any(|s| s.id == id));
    let wanted = title.map(str::trim).filter(|t| !t.is_empty()).unwrap_or(&state.title);
    let is_taken = frame.states.iter().any(|s| s.title == wanted);
    let new = DesignFrameState {
        id: id.clone(),
        title: if is_taken { format!("{wanted} (as built now)") } else { wanted.to_owned() },
        width: state.width.or(Some(source.width).filter(|w| *w != frame.width)),
        height: state.height.or(Some(source.height).filter(|h| *h != frame.height)),
        from: Some(spot.to_string()),
        digest: Some(digest(&html)),
        bytes: u32::try_from(html.len()).unwrap_or(u32::MAX),
        ..DesignFrameState::default()
    };
    let after = frame.states.iter().position(|s| s.id == state.id).map_or(frame.states.len(), |at| at + 1);
    frame.states.insert(after, new);
    let put = vec![
        (from_file(&page.id, frame.name(), &id), html.clone()),
        (merge::drawing_of(&page.id, frame.name(), &id), html),
    ];
    Ok(Plan { page, frames: vec![frame], put })
}

fn plan_restored(book: &DesignBook, spot: &Spot, text: &str) -> IdeResult<Plan> {
    let (frame, state) = state_in(book, spot)?;
    let page = book.pages.iter().find(|p| p.id == frame.page).cloned();
    let page = page.ok_or_else(|| IdeError::not_found("That page is gone"))?;
    let path = merge::drawing_of(&page.id, frame.name(), &state.id);
    // Before the book had files of its own, whole documents were kept.
    let is_whole = text.trim_start().get(..9).is_some_and(|start| start.eq_ignore_ascii_case("<!doctype"));
    let html = if is_whole { gather::fragment(text)? } else { text.to_owned() };
    let html = String::from_utf8(written(&path, html.as_bytes())?).map_err(|e| IdeError::internal(e.to_string()))?;
    let mut frame = frame.clone();
    for s in frame.states.iter_mut().filter(|s| s.id == state.id) {
        (s.digest, s.problem) = (Some(digest(&html)), None);
        s.bytes = u32::try_from(html.len()).unwrap_or(u32::MAX);
    }
    Ok(Plan { page, frames: vec![frame], put: vec![(path, html)] })
}

// ---------------------------------------------------------------------------------------------
// Arranging and reading, for agents

/// Names, groups, rows, captions, what a frame becomes, entries, and what goes.
pub async fn page(running: &Arc<Running>, actor: Actor, asked: PageInput) -> IdeResult<String> {
    let (factory, paths) = (&running.factory, running.paths());
    let desk = desk(&paths);
    let mut memory = desk.work.lock().await;
    sync::look_now(factory, &paths, &mut memory).await?;
    let before = factory.read(|s| s.design.clone()).await?;
    let (root, book) = (paths.root.clone(), before.clone());
    let arranged = blocking(move || arrange(&root, &book, &asked)).await?;
    let mut said = arranged.said;
    let mut done = Ok(());
    for action in arranging(&before, &arranged.book) {
        let new = matches!(action, FactoryAction::DesignPageAdd { .. }).then(|| arranged.page.clone()).flatten();
        match factory.act(actor.clone(), request(action)).await {
            Ok(receipt) => {
                if let (Some(planned), Some(made)) = (new, receipt.made) {
                    said = said.replace(&planned, &made);
                }
            }
            Err(e) => {
                done = Err(e);
                break;
            }
        }
    }
    write(factory, &paths, &mut memory).await;
    done.map(|()| said)
}

/// The changes that make `after` of `before`, in an order each of them is allowed in.
fn arranging(before: &DesignBook, after: &DesignBook) -> Vec<FactoryAction> {
    let mut out = Vec::new();
    if before.groups != after.groups {
        out.push(FactoryAction::DesignGroups { groups: after.groups.clone() });
    }
    // A list of groups takes no story away.
    let had = |id: &str| before.groups.iter().any(|old| old.id == id && old.story.is_some());
    for g in after.groups.iter().filter(|g| g.story.is_none() && had(&g.id)) {
        out.push(FactoryAction::DesignStory { group: g.id.clone(), story: String::new() });
    }
    for p in &after.pages {
        let Some(old) = before.pages.iter().find(|old| old.id == p.id) else {
            out.push(FactoryAction::DesignPageAdd { title: p.title.clone(), group: p.group.clone() });
            let change = DesignPageChange {
                rows: Some(p.rows.clone()).filter(|rows| !rows.is_empty()),
                part: p.part.clone(),
                ..DesignPageChange::default()
            };
            if change != DesignPageChange::default() {
                out.push(FactoryAction::DesignPageChange { page: p.id.clone(), change });
            }
            continue;
        };
        let change = DesignPageChange {
            title: (p.title != old.title).then(|| p.title.clone()),
            group: (p.group != old.group).then(|| p.group.clone().unwrap_or_default()),
            rows: (p.rows != old.rows).then(|| p.rows.clone()),
            copy_settled: None,
            // Another group takes it out of its part, so it is said again.
            part: (p.part != old.part || p.group != old.group && p.part.is_some())
                .then(|| p.part.clone().unwrap_or_default()),
        };
        if change != DesignPageChange::default() {
            out.push(FactoryAction::DesignPageChange { page: p.id.clone(), change });
        }
    }
    for f in &after.frames {
        let Some(old) = before.frames.iter().find(|old| old.id == f.id) else { continue };
        let titles = |f: &DesignFrame| {
            let states = f.states.iter().map(|s| DesignStateTitle { id: s.id.clone(), title: s.title.clone() });
            states.collect::<Vec<_>>()
        };
        let is_renamed = f.states.len() == old.states.len() && titles(f) != titles(old);
        let text = |new: &Option<String>, old: &Option<String>| (new != old).then(|| new.clone().unwrap_or_default());
        let change = DesignFrameChange {
            caption: text(&f.caption, &old.caption),
            row: text(&f.row, &old.row),
            becomes: text(&f.becomes, &old.becomes),
            states: is_renamed.then(|| titles(f)),
            ..DesignFrameChange::default()
        };
        if change != DesignFrameChange::default() {
            out.push(FactoryAction::DesignFrameChange { frame: f.id.clone(), change });
        }
    }
    for e in after.entries.iter().filter(|e| before.entries.iter().all(|old| old.id != e.id)) {
        if let Some(frame) = &e.frame {
            let (frame, name, kind) = (frame.clone(), e.name.clone(), e.kind);
            out.push(FactoryAction::DesignEntryFrom { frame, name, kind });
        }
    }
    for p in before.pages.iter().filter(|p| after.pages.iter().all(|new| new.id != p.id)) {
        out.push(FactoryAction::DesignPageRemove { page: p.id.clone() });
    }
    for f in before.frames.iter().filter(|f| after.pages.iter().any(|p| p.id == f.page)) {
        let gone = |state| FactoryAction::DesignFrameRemove { frame: f.id.clone(), state };
        match after.frames.iter().find(|new| new.id == f.id) {
            None => out.push(gone(None)),
            Some(new) => {
                let states = f.states.iter().filter(|s| new.states.iter().all(|n| n.id != s.id));
                out.extend(states.map(|s| gone(Some(s.id.clone()))));
            }
        }
    }
    out
}

/// What an agent reads of the book: a part of it, or with `brief` what it builds.
pub async fn text(running: &Arc<Running>, seat: &AgentTaskFactory, asked: ReadInput) -> IdeResult<String> {
    let (factory, paths) = (&running.factory, running.paths());
    let desk = desk(&paths);
    {
        // While Git is busy it reads what is there.
        let mut memory = desk.work.lock().await;
        write(factory, &paths, &mut memory).await;
    }
    let book = factory.read(engine::shown).await?;
    // Of several designs it reads one at a time.
    if let Some(task) = asked.task.or(seat.task).filter(|_| asked.brief && asked.at.is_none())
        && let Some(told) = factory.read(move |s| engine::told(s, task)).await?
    {
        return Ok(told);
    }
    let brief = match (asked.brief, &asked.at, asked.task) {
        (false, ..) => None,
        (true, Some(at), _) => Some(at.clone()),
        (true, None, task) => {
            let task = task.or(seat.task);
            let task = task.ok_or_else(|| IdeError::invalid("Say which page, with `at` or `task`"))?;
            let own = |s: &ide_factory::State| {
                let page = s.design.pages.iter().find(|p| engine::own_task(s, p) == Some(task));
                page.map(|p| p.id.clone())
            };
            let nothing = || IdeError::not_found(format!("#{task} was not made from a design."));
            Some(factory.read(own).await?.ok_or_else(nothing)?)
        }
    };
    // A class of the sheets is read at no place.
    let place = brief.clone().or_else(|| asked.at.clone().filter(|_| asked.styles.is_none()));
    let told = blocking(move || {
        let shared = drawings::shared(&desk, &paths.root)?.1;
        match brief {
            Some(page) => brief_text(&paths.root, &book, &shared, &page),
            None => read_text(&paths.root, &book, &shared, &asked),
        }
    })
    .await?;
    if let Some(place) = place {
        let here = factory.record(|c| {
            engine::reads(c, &seat.member, &place);
            Ok(())
        });
        // It has what it asked for, whether that is shown or not.
        if let Err(e) = here.await {
            tracing::debug!("factory: where {} reads: {}", seat.member, e.message);
        }
    }
    Ok(told)
}

/// Holds what was built beside its design, and answers what differs.
pub async fn compare(
    running: &Arc<Running>,
    actor: Actor,
    seat: &AgentTaskFactory,
    ask: CompareAsk,
) -> IdeResult<String> {
    proof::compare(running, actor, seat, ask).await
}

#[cfg(test)]
mod tests;
