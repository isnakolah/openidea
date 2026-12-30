//! The design book, its canvas, comments and choices.
//!
//! The book's files lead: [`take_files`] brings the record in line with them, and the host writes what
//! changes here. The record holds no drawing. A state names the digest of its own, and the host has
//! stored a drawing before a change names it ([`FactoryAction::DesignDraw`]).
//!
//! Only the capture changes the Built shelf. On Coming Next there is one hand per frame: whoever draws
//! it holds it, everyone else comments. What a drawing takes the place of stays among the earlier ones.

mod filling;
mod removed;
mod standing;
mod stories;
mod taken;
mod task;

use crate::change::Change;
use crate::model::*;
use crate::state::{Actor, State, TurnDesign};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use ide_design::draw::one_line;
use ide_design::names::comment_id;
use ide_design::{FOLDER, Spot, free, is_id, slug};
use std::collections::{BTreeSet, HashMap};

pub use filling::{
    accept_samples, awaited, checked_way, fill_with, forget_pictures, keep_picture, settled_pictures, way,
};
pub use ide_design::{MOST_DRAWING, WHOLE_BOOK, digest};
pub use removed::{note_firsts, removed, without_firsts};
pub use standing::{arrived, shown, standing};
pub use stories::{
    KeptApproval, Known, PlannedStory, again, approval_id, approved, checked_id, keep_story, knows, left_out,
    make_kept, plan, shown_kept, told,
};
pub(crate) use stories::{MATCHES, builds, kind, line, of_task, on_card};
pub(crate) use taken::AS_IT_WAS;
pub use taken::{
    FIRST_PAGE, Gathered, GatheredDrawing, GatheredEntry, Redrawn, join_files, kind_of, name_of, not_read, take_files,
    take_in, unread,
};
pub(crate) use task::word_from;
pub use task::{own_task, word};

/// Said of every change of the Built shelf.
pub const ONLY_THE_CAPTURE: &str =
    "Only the capture changes what is built. Copy the frame to Coming Next and change it there.";
const MOST_HISTORY: usize = 500;
/// Earlier drawings that are kept of one state, and versions of one entry.
const MOST_VERSIONS: usize = 30;
/// The check of the files refuses more.
const MOST_STATES: usize = 24;
/// Between two pages of a group, so that one can be put between them by hand.
const STEP: f64 = 10.0;
/// Where a note given with a choice sits on the chosen frame.
const NOTE_AT: (f64, f64) = (0.92, 0.08);
/// Where a member is in a frame it reads or draws as a whole.
const MIDDLE: (f64, f64) = (0.5, 0.5);

/// Applies the actions of this module; the engine has already checked who asks.
pub fn apply(change: &mut Change<'_>, action: FactoryAction) -> IdeResult<()> {
    match action {
        FactoryAction::DesignPageAdd { title, group } => add_page(change, &title, group)?,
        FactoryAction::DesignPageChange { page, change: to } => change_page(change, &page, to)?,
        FactoryAction::DesignPageRemove { page } => remove_page(change, &page)?,
        FactoryAction::DesignPagesOrder { pages, group } => order_pages(change, &pages, group)?,
        FactoryAction::DesignGroups { groups } => set_groups(change, groups)?,
        FactoryAction::DesignFramesMove { moves } => move_frames(change, &moves)?,
        FactoryAction::DesignFrameChange { frame, change: to } => change_frame(change, &frame, to)?,
        FactoryAction::DesignFrameRemove { frame, state } => remove_frame(change, &frame, state.as_deref())?,
        FactoryAction::DesignPutBack { page, frame } => removed::put_back(change, &page, &frame)?,
        FactoryAction::DesignDraw { page, frames } => draw(change, *page, frames)?,
        FactoryAction::DesignMakeTask { page, size, again } => {
            let asked = DesignApprove { pages: vec![page], size, again, ..DesignApprove::default() };
            stories::approve(change, &uuid::Uuid::new_v4().to_string(), &asked)?;
        }
        FactoryAction::DesignStory { group, story } => set_story(change, &group, &story)?,
        FactoryAction::DesignApprove { id, approve } => stories::approve(change, &id, &approve)?,
        FactoryAction::DesignTakeBack { approval } => stories::take_back(change, &approval)?,
        FactoryAction::DesignHold { frame, hold } => hold_frame(change, &frame, hold)?,
        FactoryAction::DesignComment { page, frame, frame_state, x, y, text } => {
            let id = comment(change, &page, frame, frame_state, (x, y), &text)?;
            change.made = Some(id);
        }
        FactoryAction::DesignReply { comment, text } => reply(change, &comment, &text)?,
        FactoryAction::DesignResolve { comment } => resolve(change, &comment)?,
        FactoryAction::DesignOffer { page, question, options } => offer(change, &page, &question, options)?,
        FactoryAction::DesignChoose { page, option, note } => choose(change, &page, &option, note.as_deref())?,
        FactoryAction::DesignMix { page, text } => mix(change, &page, &text)?,
        FactoryAction::DesignCompare { page, picture, checked, differences, frames } => {
            // Only the host says what it compared.
            let frames = if change.drawn { frames } else { Vec::new() };
            compare(change, &page, picture, checked, differences, frames)?;
        }
        FactoryAction::DesignAccept { page, candidate } => accept(change, &page, candidate)?,
        FactoryAction::DesignBuiltBySet { by, capture } => filling::set_built_by(change, by, capture)?,
        // The host looks the value up and calls [`accept_samples`]; nothing else knows it.
        FactoryAction::DesignSampleAdd { .. } => {
            return Err(IdeError::invalid("What was left out there is not known any more. Capture again first."));
        }
        FactoryAction::DesignEntrySave { entry, note } => save_entry(change, entry, &note)?,
        FactoryAction::DesignEntryFrom { frame, name, kind } => entry_from(change, &frame, &name, kind)?,
        FactoryAction::DesignAdd { paths } => taken::add(change, paths)?,
        _ => return Err(IdeError::internal("not a design action")),
    }
    arrange(&mut change.state.design);
    Ok(())
}

fn named(text: &str, what: &str) -> IdeResult<String> {
    let text = text.trim();
    if text.is_empty() { Err(IdeError::invalid(format!("The {what} needs a name"))) } else { Ok(text.to_owned()) }
}

fn said(text: &str) -> IdeResult<String> {
    let text = text.trim();
    if text.is_empty() { Err(IdeError::invalid("The comment is empty")) } else { Ok(text.to_owned()) }
}

fn denied(message: impl Into<String>) -> IdeError {
    IdeError::new(ErrorKind::PermissionDenied, message)
}

/// `None` for an empty text.
fn filled(text: &str) -> Option<String> {
    Some(text.trim().to_owned()).filter(|t| !t.is_empty())
}

/// A time as the files have it, to the second. A finer one would differ from its own file.
pub(crate) fn second(ms: f64) -> f64 {
    (ms / 1000.0).floor() * 1000.0
}

fn page_at(book: &DesignBook, id: &str) -> IdeResult<usize> {
    book.pages.iter().position(|p| p.id == id).ok_or_else(|| IdeError::not_found(format!("There is no page {id}")))
}

fn frame_at(book: &DesignBook, id: &str) -> IdeResult<usize> {
    book.frames.iter().position(|f| f.id == id).ok_or_else(|| IdeError::not_found(format!("There is no frame {id}")))
}

/// The page, when its file can be read. Nothing is written over one that can't.
fn readable_page(book: &DesignBook, id: &str) -> IdeResult<usize> {
    let at = page_at(book, id)?;
    let page = &book.pages[at];
    if page.problem.is_none() {
        return Ok(at);
    }
    let shelf = if page.shelf == DesignShelf::Built { "built" } else { "next" };
    let file = format!("{FOLDER}/{shelf}/{id}/page.json");
    let of_page = |t: &&DesignTrouble| t.page.as_deref() == Some(id);
    let own = book.trouble.iter().filter(of_page).find(|t| t.path == file);
    let path = own.or_else(|| book.trouble.iter().find(of_page)).map_or(file.as_str(), |t| &t.path);
    Err(IdeError::invalid(format!("This page can't be read. Fix {path} first.")))
}

/// The page, when it may be drawn on.
fn next_page(book: &DesignBook, id: &str) -> IdeResult<usize> {
    let at = readable_page(book, id)?;
    if book.pages[at].shelf == DesignShelf::Built { Err(denied(ONLY_THE_CAPTURE)) } else { Ok(at) }
}

/// Adds a line to the book's history, the newest last. Only this computer has it.
pub fn note(change: &mut Change<'_>, text: impl Into<String>) {
    let at_ms = change.now_ms;
    let history = &mut change.state.design.history;
    history.push(DesignLine { at_ms, text: text.into() });
    history.drain(..history.len().saturating_sub(MOST_HISTORY));
}

/// Notes that the drawing `before` of `spot` (`page/frame/state`) was replaced. The host has put its
/// content in [`crate::Factory::drawings`]. Without one there was nothing to keep.
pub fn drew(change: &mut Change<'_>, spot: &str, before: Option<&str>) {
    let Some(before) = before else { return };
    let line = DesignVersion { digest: before.into(), at_ms: change.now_ms, by: change.author(), note: String::new() };
    let all = change.state.design_local.versions.entry(spot.into()).or_default();
    if all.last().is_none_or(|v| v.digest != before) {
        all.push(line);
        all.drain(..all.len().saturating_sub(MOST_VERSIONS));
    }
}

/// Earlier drawings of `page/frame/state`, the newest first.
pub fn versions(state: &State, spot: &str) -> Vec<DesignVersion> {
    state.design_local.versions.get(spot).into_iter().flatten().rev().cloned().collect()
}

/// Every digest the record names: drawings the factory still needs.
pub fn kept(state: &State) -> BTreeSet<String> {
    let (book, local) = (&state.design, &state.design_local);
    let now = book.frames.iter().flat_map(|f| &f.states).filter_map(|s| s.digest.as_ref());
    let entries = book.entries.iter().flat_map(|e| &e.versions);
    let earlier = local.versions.values().flatten().chain(entries).map(|v| &v.digest);
    let built = local.built.values().flat_map(|b| &b.frames).filter_map(|f| f.document.as_ref());
    now.chain(earlier).chain(built).chain(removed::kept(local)).cloned().collect()
}

/// Puts pages in the order they are shown in, by group, place and title, and frames in that of their pages.
fn arrange(book: &mut DesignBook) {
    let groups: HashMap<&str, usize> = book.groups.iter().enumerate().map(|(i, g)| (g.id.as_str(), i)).collect();
    // Without a group a page stands under "Other", the last one.
    let group = |p: &DesignPage| p.group.as_deref().and_then(|g| groups.get(g)).copied().unwrap_or(usize::MAX);
    book.pages.sort_by(|a, b| {
        let places = || a.place.total_cmp(&b.place);
        group(a).cmp(&group(b)).then_with(places).then_with(|| a.title.cmp(&b.title)).then_with(|| a.id.cmp(&b.id))
    });
    let pages: HashMap<&str, usize> = book.pages.iter().enumerate().map(|(i, p)| (p.id.as_str(), i)).collect();
    book.frames.sort_by_key(|f| pages.get(f.page.as_str()).copied().unwrap_or(usize::MAX));
}

/// Shows where a member is on the canvas. The person's own window needs no mark.
fn present(
    change: &mut Change<'_>,
    doing: DesignDoing,
    page: &str,
    frame: Option<&str>,
    state: Option<&str>,
    (x, y): (f64, f64),
) {
    let Actor::Member { name, .. } = change.actor else { return };
    let (frame, state) = (frame.map(Into::into), state.map(Into::into));
    is_at(change.state, DesignPresence { member: name.clone(), page: page.into(), frame, state, doing, x, y });
}

/// A member is at one place. It keeps its turn in the list, so the same place again changes nothing.
fn is_at(state: &mut State, here: DesignPresence) {
    let all = &mut state.design.present;
    match all.iter_mut().find(|p| p.member == here.member) {
        Some(there) => *there = here,
        None => all.push(here),
    }
}

/// `member` has read `place`: `page`, `page/frame` or `page/frame/state`. It only shows where it is: it
/// holds nothing, and its turn is not about it. A place that is gone since is not shown.
pub fn reads(change: &mut Change<'_>, member: &str, place: &str) {
    if change.state.member(member).is_none_or(|m| matches!(m.state, MemberState::Gone)) {
        return;
    }
    let book = &change.state.design;
    let place = place.trim();
    let (page, frame, state) = match place.parse::<Spot>() {
        Ok(spot) => (spot.page.clone(), Some(spot.frame_id()), spot.state),
        Err(_) => (place.to_owned(), None, None),
    };
    if !book.pages.iter().any(|p| p.id == page) {
        return;
    }
    if let Some(id) = &frame {
        let Some(f) = book.frames.iter().find(|f| f.id == *id) else { return };
        if state.as_ref().is_some_and(|id| f.states.iter().all(|s| s.id != *id)) {
            return;
        }
    }
    let (x, y) = if frame.is_some() { MIDDLE } else { (0.0, 0.0) };
    let doing = DesignDoing::Reads;
    is_at(change.state, DesignPresence { member: member.into(), page, frame, state, doing, x, y });
}

/// Notes the design a member's turn is about; the last one counts. The person's own doing is no turn.
fn turn_is_about(change: &mut Change<'_>, frame: &str, state: Option<&str>) {
    let Actor::Member { name, .. } = change.actor else { return };
    let book = &change.state.design;
    let Some(f) = book.frames.iter().find(|f| f.id == frame) else { return };
    let Some(state) = state.or_else(|| f.states.first().map(|s| s.id.as_str())) else { return };
    let Some(page) = book.pages.iter().find(|p| p.id == f.page) else { return };
    let design = MessageDesign { spot: format!("{frame}/{state}"), shelf: page.shelf };
    let from_ms = change.state.turn_designs.get(name).map_or(change.now_ms, |t| t.from_ms);
    change.state.turn_designs.insert(name.clone(), TurnDesign { design, from_ms });
}

/// The turn of `member` that began at `began_ms` has ended: the last message it wrote itself in it keeps
/// the design the turn was about. Without one nothing keeps it. The member is nowhere on the canvas now.
pub fn turn_over(change: &mut Change<'_>, member: &str, began_ms: f64) {
    change.state.design.present.retain(|p| p.member != member);
    let Some(TurnDesign { design, from_ms }) = change.state.turn_designs.remove(member) else { return };
    // It may have taken it away again.
    let mut frames = change.state.design.frames.iter();
    if !frames.any(|f| f.states.iter().any(|s| format!("{}/{}", f.id, s.id) == design.spot)) {
        return;
    }
    // An answered question in the middle of a turn looks like a new beginning.
    let from = began_ms.min(from_ms);
    let Some(id) = change.state.book.wrote.get(member).cloned() else { return };
    if let Some(m) = change.state.message_mut(&id).filter(|m| m.at_ms >= from) {
        m.design = Some(design);
        change.tasks.extend(m.task);
    }
}

/// Takes a member off the canvas and lets go of its frames: its session ended.
pub fn leave(state: &mut State, member: &str) {
    state.design.present.retain(|p| p.member != member);
    for f in state.design.frames.iter_mut().filter(|f| f.holder.as_deref() == Some(member)) {
        f.holder = None;
    }
}

/// Whose doing it was, as the person hears it.
fn voice(name: &str) -> &'static str {
    match name {
        "You" => "You",
        "Lead" => "The Lead",
        _ => "The team",
    }
}

/// Whoever builds the page hears what changed in it, once somebody builds it.
fn tell_builder(change: &mut Change<'_>, page: &str, text: &str) {
    let Some(page) = change.state.design.pages.iter().find(|p| p.id == page) else { return };
    let Some(id) = task::open_task(change.state, page) else { return };
    if change.state.tasks[&id].card.state != TaskState::Planned {
        crate::engine::tell_builder(change, id, text);
    }
}

// ---------------------------------------------------------------------------------------------
// Pages and groups

fn known_group(book: &DesignBook, group: Option<String>) -> IdeResult<Option<String>> {
    let Some(group) = group.as_deref().and_then(filled) else { return Ok(None) };
    if book.groups.iter().any(|g| g.id == group) {
        Ok(Some(group))
    } else {
        Err(IdeError::not_found(format!("There is no group {group}")))
    }
}

/// An id no page has or had: what is written about one that left must not be written over.
fn free_page(book: &DesignBook, wanted: &str) -> String {
    free(wanted, |id| {
        id == WHOLE_BOOK || book.pages.iter().any(|p| p.id == id) || book.left.iter().any(|l| l.page == id)
    })
}

/// After the last page of the group.
fn last_place(book: &DesignBook, group: Option<&str>) -> f64 {
    let there = book.pages.iter().filter(|p| p.shelf == DesignShelf::Next && p.group.as_deref() == group);
    there.map(|p| p.place).fold(0.0, f64::max) + STEP
}

fn add_page(change: &mut Change<'_>, title: &str, group: Option<String>) -> IdeResult<()> {
    let title = named(title, "page")?;
    let book = &change.state.design;
    let group = known_group(book, group)?;
    let page = DesignPage {
        id: free_page(book, &slug(&title, "page")),
        place: last_place(book, group.as_deref()),
        title,
        group,
        ..DesignPage::default()
    };
    change.made = Some(page.id.clone());
    note(change, format!("{} started the page {}", voice(&change.author()), page.title));
    change.state.design.pages.push(page);
    Ok(())
}

fn change_page(change: &mut Change<'_>, id: &str, to: DesignPageChange) -> IdeResult<()> {
    let at = next_page(&change.state.design, id)?;
    let before = change.state.design.pages[at].clone();
    let mut page = before.clone();
    if let Some(title) = to.title {
        page.title = named(&title, "page")?;
    }
    if let Some(group) = to.group {
        page.group = known_group(&change.state.design, Some(group))?;
        if page.group != before.group {
            page.place = last_place(&change.state.design, page.group.as_deref());
            page.part = None;
        }
    }
    if let Some(part) = to.part {
        let part = filled(&part);
        let group = change.state.design.groups.iter().find(|g| Some(&g.id) == page.group.as_ref());
        let known = |id: &String| group.is_some_and(|g| g.parts.iter().any(|p| p.id == *id));
        if let Some(part) = part.as_ref().filter(|id| !known(id)) {
            return Err(IdeError::not_found(format!("There is no part {part} in the group of {}", page.title)));
        }
        page.part = part;
    }
    if let Some(rows) = to.rows {
        page.rows = with_ids(rows, "row", |r| (&mut r.id, &mut r.title))?;
    }
    if to.copy_settled == Some(true) {
        page.copy_of = None;
    }
    let rows: BTreeSet<&String> = page.rows.iter().map(|r| &r.id).collect();
    for f in change.state.design.frames.iter_mut().filter(|f| f.page == id) {
        f.row = f.row.take().filter(|r| rows.contains(r));
    }
    if page.title != before.title {
        note(change, format!("{} renamed {} to {}", voice(&change.author()), before.title, page.title));
    }
    change.state.design.pages[at] = page;
    change.made = Some(id.to_owned());
    Ok(())
}

/// The list with a name for each and an id for the new ones.
fn with_ids<T>(mut list: Vec<T>, what: &str, of: impl Fn(&mut T) -> (&mut String, &mut String)) -> IdeResult<Vec<T>> {
    let mut taken = BTreeSet::new();
    for item in &mut list {
        let (id, title) = of(item);
        *title = named(title, what)?;
        if !id.is_empty() && (!is_id(id) || !taken.insert(id.clone())) {
            return Err(IdeError::invalid(format!("\"{id}\" can't be the id of another {what}")));
        }
    }
    for item in &mut list {
        let (id, title) = of(item);
        if id.is_empty() {
            *id = free(&slug(title, what), |id| taken.contains(id));
            taken.insert(id.clone());
        }
    }
    Ok(list)
}

fn set_groups(change: &mut Change<'_>, groups: Vec<DesignGroup>) -> IdeResult<()> {
    let mut groups = with_ids(groups, "group", |g| (&mut g.id, &mut g.title))?;
    let book = &mut change.state.design;
    for g in &mut groups {
        let parts = std::mem::take(&mut g.parts);
        g.parts = with_ids(parts, "part", |p| (&mut p.id, &mut p.title))?;
        g.story = g.story.as_deref().and_then(one_line);
        if let Some(there) = book.groups.iter().find(|there| there.id == g.id) {
            g.story = g.story.take().or_else(|| there.story.clone());
            if g.parts.is_empty() {
                g.parts.clone_from(&there.parts);
            }
        }
    }
    let full = book.groups.iter().filter(|g| !groups.iter().any(|now| now.id == g.id));
    for gone in full {
        if book.pages.iter().any(|p| p.group.as_ref() == Some(&gone.id)) {
            return Err(IdeError::invalid(format!(
                "{} still has pages. Move them to another group first.",
                gone.title
            )));
        }
    }
    for page in book.pages.iter_mut().filter(|p| p.part.is_some()) {
        let group = groups.iter().find(|g| Some(&g.id) == page.group.as_ref());
        page.part = page.part.take().filter(|part| group.is_some_and(|g| g.parts.iter().any(|p| p.id == *part)));
    }
    book.groups = groups;
    Ok(())
}

fn set_story(change: &mut Change<'_>, group: &str, text: &str) -> IdeResult<()> {
    let book = &mut change.state.design;
    if keep_story(book, group, text)? {
        let title = book.groups.iter().find(|g| g.id == group).map(|g| g.title.clone()).unwrap_or_default();
        note(change, format!("{} changed the story of {title}", voice(&change.author())));
    }
    change.made = Some(group.to_owned());
    Ok(())
}

fn order_pages(change: &mut Change<'_>, pages: &[String], group: Option<String>) -> IdeResult<()> {
    let book = &mut change.state.design;
    let group = known_group(book, group)?;
    let mut order = Vec::with_capacity(pages.len());
    for id in pages {
        let at = next_page(book, id)?;
        if order.contains(&at) {
            return Err(IdeError::invalid(format!("{} is named twice", book.pages[at].title)));
        }
        order.push(at);
    }
    // The pages are in the order they are shown in, so the others keep theirs.
    let others = (0..book.pages.len()).filter(|at| {
        let p = &book.pages[*at];
        p.shelf == DesignShelf::Next && p.problem.is_none() && p.group == group && !order.contains(at)
    });
    let others: Vec<usize> = others.collect();
    for (i, at) in order.into_iter().chain(others).enumerate() {
        let page = &mut book.pages[at];
        if page.group != group {
            page.part = None;
        }
        page.group.clone_from(&group);
        page.place = (i + 1) as f64 * STEP;
    }
    Ok(())
}

fn remove_page(change: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let at = next_page(&change.state.design, id)?;
    let page = change.state.design.pages[at].clone();
    // A story of several designs goes on without it.
    let holds = |task: &u32| {
        !stories::has_others(change.state, *task, id)
            && !crate::engine::is_left(change.state, &change.state.tasks[task])
    };
    let open = task::open_task(change.state, &page).filter(holds);
    if let Some(task) = open {
        return Err(IdeError::invalid(format!("Set #{task} aside first.")));
    }
    let frames: Vec<String> =
        change.state.design.frames.iter().filter(|f| f.page == id).map(|f| f.id.clone()).collect();
    for frame in &frames {
        free_frame(change, frame)?;
        not_in_use(&change.state.design, frame)?;
    }
    // Half of a conflict is no design that was given up: the other half has it.
    let half = page.copy_of.is_some() || change.state.design.pages.iter().any(|p| p.copy_of.as_deref() == Some(id));
    take_page(change, id);
    if !half {
        let left = DesignLeft {
            page: id.into(),
            title: page.title.clone(),
            why: LeftWhy::Dropped,
            became: Vec::new(),
            task: None,
            on: day(change.now_ms),
        };
        change.state.design.left.insert(0, left);
    }
    note(change, format!("{} removed the page {}", voice(&change.author()), page.title));
    Ok(())
}

/// The day of a time, in UTC so that every computer writes the same.
fn day(ms: f64) -> String {
    let at = jiff::Timestamp::from_millisecond(ms as i64).unwrap_or(jiff::Timestamp::UNIX_EPOCH);
    at.to_zoned(jiff::tz::TimeZone::UTC).date().to_string()
}

/// Takes a page off the book with all that is on it. Its last drawings stay among the earlier ones.
fn take_page(change: &mut Change<'_>, id: &str) {
    let frames: Vec<DesignFrame> = change.state.design.frames.iter().filter(|f| f.page == id).cloned().collect();
    for f in &frames {
        for s in &f.states {
            drew(change, &format!("{}/{}", f.id, s.id), s.digest.as_deref());
        }
    }
    let book = &mut change.state.design;
    book.frames.retain(|f| f.page != id);
    book.pages.retain(|p| p.id != id);
    book.comments.retain(|c| c.page != id);
    book.present.retain(|p| p.page != id);
    for e in &mut book.entries {
        e.frame = e.frame.take().filter(|f| !frames.iter().any(|gone| gone.id == *f));
    }
    // The other half of a conflict is a page of its own now.
    for p in book.pages.iter_mut().filter(|p| p.copy_of.as_deref() == Some(id)) {
        p.copy_of = None;
    }
    change.state.design_local.tasks.remove(id);
    change.state.design_local.built.remove(id);
    change.state.design_local.removed.retain(|r| r.frame.page != id);
}

// ---------------------------------------------------------------------------------------------
// Frames

/// Whoever holds a frame now; a member that left holds nothing.
fn holder<'a>(state: &'a State, frame: &'a DesignFrame) -> Option<&'a str> {
    frame
        .holder
        .as_deref()
        .filter(|h| *h == "You" || state.member(h).is_some_and(|m| !matches!(m.state, MemberState::Gone)))
}

fn held(state: &State, by: &str, title: &str) -> IdeError {
    let who = if by == "You" { "The person".to_owned() } else { state.label(by) };
    denied(format!("{who} is drawing {title}. Leave a comment on it instead."))
}

/// The frame, when it may be drawn and nobody else is drawing it.
fn free_frame(change: &Change<'_>, id: &str) -> IdeResult<usize> {
    let at = frame_at(&change.state.design, id)?;
    let frame = &change.state.design.frames[at];
    next_page(&change.state.design, &frame.page)?;
    match holder(change.state, frame) {
        Some(by) if by != change.author() => Err(held(change.state, by, &frame.title)),
        _ => Ok(at),
    }
}

fn hold_frame(change: &mut Change<'_>, id: &str, hold: bool) -> IdeResult<()> {
    let author = change.author();
    let at = frame_at(&change.state.design, id)?;
    let frame = &change.state.design.frames[at];
    next_page(&change.state.design, &frame.page)?;
    let by = holder(change.state, frame).map(str::to_owned);
    // The person can always take the pencil or put it down for someone.
    if by.as_deref().is_some_and(|b| b != author) && !change.is_person() {
        return Err(held(change.state, by.as_deref().unwrap_or_default(), &frame.title));
    }
    let page = frame.page.clone();
    change.state.design.frames[at].holder = hold.then_some(author);
    if hold {
        present(change, DesignDoing::Draws, &page, Some(id), None, MIDDLE);
    } else if let Some(by) = by {
        change.state.design.present.retain(|p| p.member != by || p.frame.as_deref() != Some(id));
    }
    change.made = Some(id.to_owned());
    Ok(())
}

fn move_frames(change: &mut Change<'_>, moves: &[DesignMove]) -> IdeResult<()> {
    let mut to = Vec::with_capacity(moves.len());
    for m in moves {
        if !(m.x.is_finite() && m.y.is_finite()) {
            return Err(IdeError::invalid("A frame needs a place"));
        }
        to.push((free_frame(change, &m.frame)?, m.x.round(), m.y.round()));
    }
    for (at, x, y) in to {
        let f = &mut change.state.design.frames[at];
        (f.x, f.y) = (x, y);
    }
    Ok(())
}

fn sized(width: f64, height: f64) -> bool {
    [width, height].iter().all(|n| n.is_finite() && *n >= 1.0)
}

fn is_letter(option: &str) -> bool {
    matches!(option, "A" | "B" | "C" | "D")
}

fn letter(option: &str) -> IdeResult<Option<String>> {
    match filled(option) {
        Some(o) if !is_letter(&o) => Err(IdeError::invalid("Options are called A, B, C or D")),
        option => Ok(option),
    }
}

/// The text of `becomes` when it names a screen, whether Built has it yet or not.
fn screen(book: &DesignBook, frame: &DesignFrame, becomes: &str) -> IdeResult<Option<String>> {
    let Some(becomes) = filled(becomes) else { return Ok(None) };
    if becomes.parse::<Spot>()?.state.is_some() {
        return Err(IdeError::invalid("A frame becomes a whole screen. Write page/frame, without a state."));
    }
    // The two halves of a conflict become the same one until it is settled.
    let next = |id: &str| book.pages.iter().any(|p| p.id == id && p.shelf == DesignShelf::Next && p.copy_of.is_none());
    let same = |f: &&DesignFrame| {
        f.id != frame.id && f.option == frame.option && f.screen() == becomes && next(&f.page) && next(&frame.page)
    };
    match book.frames.iter().find(same) {
        Some(other) => Err(IdeError::invalid(format!("{} becomes {becomes} already", other.title))),
        None => Ok(Some(becomes)),
    }
}

fn change_frame(change: &mut Change<'_>, id: &str, to: DesignFrameChange) -> IdeResult<()> {
    let at = free_frame(change, id)?;
    let book = &change.state.design;
    let mut frame = book.frames[at].clone();
    if let Some(title) = to.title {
        frame.title = named(&title, "frame")?;
    }
    if let Some(caption) = to.caption {
        frame.caption = filled(&caption);
    }
    if let Some(row) = to.row {
        frame.row = filled(&row);
        let page = &book.pages[page_at(book, &frame.page)?];
        if let Some(row) = frame.row.as_ref().filter(|r| !page.rows.iter().any(|known| known.id == **r)) {
            return Err(IdeError::not_found(format!("There is no row {row} on {}", page.title)));
        }
    }
    if let Some(option) = to.option {
        frame.option = letter(&option)?;
    }
    if let Some(becomes) = to.becomes {
        frame.becomes = screen(book, &frame, &becomes)?;
    }
    if to.width.is_some() || to.height.is_some() {
        let (width, height) = (to.width.unwrap_or(frame.width).round(), to.height.unwrap_or(frame.height).round());
        if !sized(width, height) {
            return Err(IdeError::invalid("A frame needs a size"));
        }
        (frame.width, frame.height) = (width, height);
    }
    if let Some(wanted) = to.states {
        frame.states = in_order(std::mem::take(&mut frame.states), wanted)?;
    }
    change.state.design.frames[at] = frame;
    change.made = Some(id.to_owned());
    Ok(())
}

/// The states as `wanted` names and orders them. It can't add one or leave one out.
fn in_order(mut states: Vec<DesignFrameState>, wanted: Vec<DesignStateTitle>) -> IdeResult<Vec<DesignFrameState>> {
    let other = || IdeError::invalid("Name every state of the frame once. A state is added by drawing it.");
    let mut out = Vec::with_capacity(states.len());
    for w in wanted {
        let at = states.iter().position(|s| s.id == w.id).ok_or_else(other)?;
        out.push(DesignFrameState { title: named(&w.title, "state")?, ..states.remove(at) });
    }
    if states.is_empty() { Ok(out) } else { Err(other()) }
}

fn not_in_use(book: &DesignBook, frame: &str) -> IdeResult<()> {
    let shown = book.entries.iter().find(|e| e.frame.as_deref() == Some(frame) && e.state == DesignState::InUse);
    shown.map_or(Ok(()), |entry| {
        Err(IdeError::invalid(format!("{} in the design book is drawn by this frame", entry.name)))
    })
}

fn remove_frame(change: &mut Change<'_>, id: &str, state: Option<&str>) -> IdeResult<()> {
    let at = free_frame(change, id)?;
    let frame = change.state.design.frames[at].clone();
    if let Some(state) = state {
        let Some(s) = frame.states.iter().position(|s| s.id == state) else {
            return Err(IdeError::not_found(format!("{} has no state {state}", frame.title)));
        };
        if frame.states.len() > 1 {
            let gone = change.state.design.frames[at].states.remove(s);
            drew(change, &format!("{id}/{state}"), gone.digest.as_deref());
            let on_it =
                |c: &&mut DesignComment| c.frame.as_deref() == Some(id) && c.frame_state.as_deref() == Some(state);
            change.state.design.comments.iter_mut().filter(on_it).for_each(|c| c.frame_state = None);
            let there = |p: &&mut DesignPresence| p.frame.as_deref() == Some(id) && p.state.as_deref() == Some(state);
            change.state.design.present.iter_mut().filter(there).for_each(|p| p.state = None);
            note(change, format!("{} removed {}, {}", voice(&change.author()), frame.title, gone.title));
            let text = format!("The design changed: {}, {} is no longer part of it.", frame.title, gone.title);
            tell_builder(change, &frame.page, &text);
            return Ok(());
        }
    }
    not_in_use(&change.state.design, id)?;
    removed::remember(change.state, &frame);
    for s in &frame.states {
        drew(change, &format!("{id}/{}", s.id), s.digest.as_deref());
    }
    let book = &mut change.state.design;
    book.frames.remove(at);
    for c in book.comments.iter_mut().filter(|c| c.frame.as_deref() == Some(id)) {
        (c.frame, c.frame_state) = (None, None);
    }
    for e in book.entries.iter_mut().filter(|e| e.frame.as_deref() == Some(id)) {
        e.frame = None;
    }
    for p in book.present.iter_mut().filter(|p| p.frame.as_deref() == Some(id)) {
        (p.frame, p.state) = (None, None);
    }
    note(change, format!("{} removed {}", voice(&change.author()), frame.title));
    tell_builder(change, &frame.page, &format!("The design changed: {} is no longer part of it.", frame.title));
    Ok(())
}

/// Takes in what the host drew. Of a page and a frame that are there only the drawings and new states
/// are taken: whatever else is on record may have changed since the host read it.
fn draw(change: &mut Change<'_>, page: DesignPage, frames: Vec<DesignFrame>) -> IdeResult<()> {
    if !change.drawn {
        return Err(denied("Only the factory names what was drawn, once it has stored it. Nothing was changed."));
    }
    if frames.is_empty() {
        return Err(IdeError::invalid("Nothing was drawn"));
    }
    let id = page.id.clone();
    match change.state.design.pages.iter().position(|p| p.id == id) {
        Some(_) => {
            let at = next_page(&change.state.design, &id)?;
            let there = &mut change.state.design.pages[at];
            for row in page.rows {
                if !there.rows.iter().any(|r| r.id == row.id) {
                    there.rows.push(row);
                }
            }
        }
        None => {
            if page.shelf == DesignShelf::Built {
                return Err(denied(ONLY_THE_CAPTURE));
            }
            let book = &change.state.design;
            if !is_id(&id) || free_page(book, &id) != id {
                return Err(IdeError::invalid(format!("\"{id}\" can't be the id of a new page")));
            }
            let group = known_group(book, page.group)?;
            let page = DesignPage {
                id: id.clone(),
                title: named(&page.title, "page")?,
                place: last_place(book, group.as_deref()),
                group,
                own_styles: page.own_styles,
                rows: page.rows,
                ..DesignPage::default()
            };
            note(change, format!("{} started the page {}", voice(&change.author()), page.title));
            change.state.design.pages.push(page);
        }
    }
    let mut changed = Vec::new();
    for mut frame in frames {
        // A file that is missing or can't be shown: the state stays and says why it is empty.
        for s in frame.states.iter_mut().filter(|s| s.digest.is_none() && s.problem.is_none()) {
            s.problem = Some("It has no drawing yet.".into());
        }
        if frame.page != id {
            return Err(IdeError::invalid("That frame is on another page"));
        }
        let (frame_id, title) = (frame.id.clone(), frame.title.trim().to_owned());
        let states = draw_frame(change, frame)?;
        changed.push(format!("The design changed: {title}, {}.", states.join(", ")));
        change.made.get_or_insert(frame_id);
    }
    tell_builder(change, &id, &changed.join("\n"));
    let task = task::open_task(change.state, &change.state.design.pages[page_at(&change.state.design, &id)?]);
    change.tasks.extend(task);
    Ok(())
}

/// Takes in one frame and answers the titles of the states that are drawn anew.
fn draw_frame(change: &mut Change<'_>, mut frame: DesignFrame) -> IdeResult<Vec<String>> {
    frame.title = named(&frame.title, "frame")?;
    drawable(change, &frame)?;
    let author = change.author();
    let (id, page) = (frame.id.clone(), frame.page.clone());
    let known = change.state.design.frames.iter().any(|f| f.id == id);
    let drawn: Vec<(String, String)>;
    if known {
        let at = free_frame(change, &id)?;
        let mut there = std::mem::take(&mut change.state.design.frames[at].states);
        let mut replaced = Vec::new();
        let mut anew = Vec::new();
        let mut after = 0;
        for s in &frame.states {
            match there.iter().position(|old| old.id == s.id) {
                // Nothing was drawn there, so what is on record says more.
                Some(old) if s.digest.is_none() => after = old + 1,
                Some(old) => {
                    if there[old].digest != s.digest {
                        anew.push((s.id.clone(), there[old].title.clone()));
                        replaced.push((format!("{id}/{}", s.id), there[old].digest.clone()));
                    }
                    there[old] = DesignFrameState { title: there[old].title.clone(), ..s.clone() };
                    after = old + 1;
                }
                None => {
                    if s.digest.is_some() {
                        anew.push((s.id.clone(), s.title.clone()));
                    }
                    there.insert(after, s.clone());
                    after += 1;
                }
            }
        }
        if there.len() > MOST_STATES {
            return Err(too_many(&frame.title));
        }
        // Only the page's styles changed: every state looks different.
        if anew.is_empty() {
            anew = of_drawn(&frame);
        }
        let now = &mut change.state.design.frames[at];
        now.states = there;
        now.holder = Some(author.clone());
        for (spot, before) in replaced {
            drew(change, &spot, before.as_deref());
        }
        drawn = anew;
        answered(change, &id, &drawn, &author);
        note(change, format!("{} changed {}", voice(&author), frame.title));
    } else {
        frame.holder = Some(author.clone());
        drawn = of_drawn(&frame);
        note(change, format!("{} drew {}", voice(&author), frame.title));
        change.state.design.frames.push(frame);
    }
    let state = drawn.first().map(|(state, _)| state.as_str());
    present(change, DesignDoing::Draws, &page, Some(&id), state, MIDDLE);
    turn_is_about(change, &id, state);
    Ok(drawn.into_iter().map(|(_, title)| title).collect())
}

/// Id and title of each state that has a drawing.
fn of_drawn(frame: &DesignFrame) -> Vec<(String, String)> {
    frame.states.iter().filter(|s| s.digest.is_some()).map(|s| (s.id.clone(), s.title.clone())).collect()
}

fn too_many(title: &str) -> IdeError {
    IdeError::invalid(format!("{title} would have more than {MOST_STATES} states. Draw another frame instead."))
}

/// Whether a frame the host planned can be taken in.
fn drawable(change: &Change<'_>, frame: &DesignFrame) -> IdeResult<()> {
    let spot: Spot = frame.id.parse()?;
    if spot.page != frame.page || spot.state.is_some() {
        return Err(IdeError::invalid("That frame is on another page"));
    }
    let book = &change.state.design;
    let sizes = frame.states.iter().all(|s| sized(s.width.unwrap_or(1.0), s.height.unwrap_or(1.0)));
    if !(frame.x.is_finite() && frame.y.is_finite() && sized(frame.width, frame.height) && sizes) {
        return Err(IdeError::invalid("A frame needs a place and a size"));
    }
    let mut ids = BTreeSet::new();
    if frame.states.is_empty() || !frame.states.iter().all(|s| is_id(&s.id) && ids.insert(&s.id)) {
        return Err(IdeError::invalid(format!("The states of {} need an id each", frame.title)));
    }
    if frame.states.len() > MOST_STATES {
        return Err(too_many(&frame.title));
    }
    // One of them can be empty, not all.
    if frame.states.iter().all(|s| s.digest.is_none()) {
        return Err(no_drawing(&frame.title));
    }
    if let Some(entry) = &frame.entry
        && !book.entries.iter().any(|e| e.id == *entry)
    {
        return Err(IdeError::not_found(format!("There is no design {entry} in the book")));
    }
    let page = &book.pages[page_at(book, &frame.page)?];
    if let Some(row) = &frame.row
        && !page.rows.iter().any(|r| r.id == *row)
    {
        return Err(IdeError::not_found(format!("There is no row {row} on {}", page.title)));
    }
    letter(frame.option.as_deref().unwrap_or_default()).map(drop)
}

fn no_drawing(title: &str) -> IdeError {
    IdeError::invalid(format!("{title} has no drawing yet."))
}

/// What others asked on a frame has an answer to look at.
fn answered(change: &mut Change<'_>, frame: &str, drawn: &[(String, String)], by: &str) {
    for c in change.state.design.comments.iter_mut().filter(|c| c.frame.as_deref() == Some(frame)) {
        let there = c.frame_state.as_ref().is_none_or(|state| drawn.iter().any(|(id, _)| id == state));
        let waits = matches!(c.state, CommentState::Open | CommentState::Drawing);
        if there && waits && first_author(c) != Some(by) {
            c.state = CommentState::Changed;
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Comments

fn first_author(c: &DesignComment) -> Option<&str> {
    c.messages.first().map(|m| m.by.as_str())
}

/// Numbers a page's comments as whoever reads its files does: by the time of the first message, then by id.
fn count(book: &mut DesignBook, page: &str) {
    let mut on_page: Vec<&mut DesignComment> = book.comments.iter_mut().filter(|c| c.page == page).collect();
    on_page.sort_by(|a, b| {
        let at = |c: &DesignComment| c.messages.first().map_or(0.0, |m| m.at_ms);
        at(a).total_cmp(&at(b)).then_with(|| a.id.cmp(&b.id))
    });
    for (i, c) in on_page.into_iter().enumerate() {
        c.number = i as u32 + 1;
    }
}

fn comment(
    change: &mut Change<'_>,
    page: &str,
    frame: Option<String>,
    frame_state: Option<String>,
    at: (f64, f64),
    text: &str,
) -> IdeResult<String> {
    let text = said(text)?;
    let book = &change.state.design;
    let task = if page == WHOLE_BOOK {
        if let Some(entry) = frame.as_ref().filter(|id| !book.entries.iter().any(|e| e.id == **id)) {
            return Err(IdeError::not_found(format!("There is no entry {entry} in the design book")));
        }
        None
    } else {
        let at = readable_page(book, page)?;
        if let Some(frame) = &frame {
            let frame = &book.frames[frame_at(book, frame)?];
            if frame.page != page {
                return Err(IdeError::invalid("That frame is on another page"));
            }
            if let Some(state) = frame_state.as_ref().filter(|id| !frame.states.iter().any(|s| s.id == **id)) {
                return Err(IdeError::not_found(format!("{} has no state {state}", frame.title)));
            }
        }
        own_task(change.state, &book.pages[at])
    };
    let place = |n: f64| if n.is_finite() { n.clamp(0.0, 1.0) } else { 0.0 };
    // On the canvas itself a comment sits where it was put, not in a frame. On the whole book it has no place.
    let (x, y) = if page == WHOLE_BOOK {
        (0.5, 0.5)
    } else if frame.is_some() {
        (place(at.0), place(at.1))
    } else {
        at
    };
    if !(x.is_finite() && y.is_finite()) {
        return Err(IdeError::invalid("A comment needs a place"));
    }
    let first = DesignNote { by: change.author(), at_ms: second(change.now_ms), text };
    let new = DesignComment {
        id: comment_id(),
        page: page.into(),
        frame_state: frame_state.filter(|_| frame.is_some() && page != WHOLE_BOOK),
        frame,
        number: 0,
        x,
        y,
        state: CommentState::Open,
        messages: vec![first],
    };
    let (id, shown, state) = (new.id.clone(), new.frame.clone(), new.frame_state.clone());
    change.state.design.comments.push(new);
    count(&mut change.state.design, page);
    present(change, DesignDoing::Reads, page, shown.as_deref(), state.as_deref(), (x, y));
    change.tasks.extend(task);
    Ok(id)
}

/// The comment, when its page can be written.
fn comment_at(book: &DesignBook, id: &str) -> IdeResult<usize> {
    let at = book
        .comments
        .iter()
        .position(|c| c.id == id)
        .ok_or_else(|| IdeError::not_found(format!("There is no comment {id}")))?;
    let page = &book.comments[at].page;
    if page != WHOLE_BOOK {
        readable_page(book, page)?;
    }
    Ok(at)
}

fn reply(change: &mut Change<'_>, id: &str, text: &str) -> IdeResult<()> {
    let text = said(text)?;
    let at = comment_at(&change.state.design, id)?;
    let draws = matches!(change.actor, Actor::Member { role: Role::Designer, .. });
    let author = change.author();
    let answer = DesignNote { by: author.clone(), at_ms: second(change.now_ms), text };
    let c = &mut change.state.design.comments[at];
    let own = first_author(c) == Some(&author);
    c.state = match c.state {
        // The Designer took it on.
        CommentState::Open if draws && !own => CommentState::Drawing,
        // Whoever asked is not satisfied yet.
        CommentState::Changed | CommentState::Resolved if own || author == "You" => CommentState::Open,
        state => state,
    };
    c.messages.push(answer);
    let (page, frame, state, at) = (c.page.clone(), c.frame.clone(), c.frame_state.clone(), (c.x, c.y));
    present(change, DesignDoing::Reads, &page, frame.as_deref(), state.as_deref(), at);
    let page = change.state.design.pages.iter().find(|p| p.id == page);
    let task = page.and_then(|p| own_task(change.state, p));
    change.tasks.extend(task);
    change.made = Some(id.to_owned());
    Ok(())
}

fn resolve(change: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let at = comment_at(&change.state.design, id)?;
    // Who drew the change doesn't decide that it is what the person meant.
    if first_author(&change.state.design.comments[at]) == Some("You") && !change.is_person() {
        return Err(denied("The person closes their own comments. Reply to it instead."));
    }
    change.state.design.comments[at].state = CommentState::Resolved;
    change.made = Some(id.to_owned());
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Choices

fn offer(change: &mut Change<'_>, page: &str, question: &str, options: Vec<ChoiceOption>) -> IdeResult<()> {
    let question = named(question, "question")?;
    let at = next_page(&change.state.design, page)?;
    if let Some(task) = task::open_task(change.state, &change.state.design.pages[at]) {
        return Err(task::builds_it(task));
    }
    if options.len() < 2 {
        return Err(IdeError::invalid("A choice needs at least two designs"));
    }
    for (i, o) in options.iter().enumerate() {
        if !is_letter(&o.letter) {
            return Err(IdeError::invalid("Options are called A, B, C or D"));
        }
        if options[..i].iter().any(|b| b.letter == o.letter) {
            return Err(IdeError::invalid(format!("Two designs are called {}", o.letter)));
        }
        let drawn = |f: &&DesignFrame| f.page == page && f.option.as_deref() == Some(&o.letter);
        if !change.state.design.frames.iter().any(|f| drawn(&f)) {
            return Err(IdeError::invalid(format!("Design {} has no frame on this page yet", o.letter)));
        }
    }
    if options.iter().filter(|o| o.pick).count() > 1 {
        return Err(IdeError::invalid("Recommend one design at most"));
    }
    note(change, format!("{} asked: {question}", voice(&change.author())));
    let first = |f: &&DesignFrame| f.page == page && f.option.as_ref() == Some(&options[0].letter);
    if let Some(frame) = change.state.design.frames.iter().find(first).map(|f| f.id.clone()) {
        turn_is_about(change, &frame, None);
    }
    change.state.design.pages[at].choice = Some(DesignChoice {
        question,
        options,
        state: ChoiceState::Open,
        chosen: None,
        by: None,
        note: None,
        mix: None,
        at_ms: None,
    });
    change.made = Some(page.to_owned());
    Ok(())
}

fn open_choice(change: &Change<'_>, page: &str) -> IdeResult<(usize, DesignChoice)> {
    let at = next_page(&change.state.design, page)?;
    let choice = change.state.design.pages[at]
        .choice
        .clone()
        .ok_or_else(|| IdeError::invalid("There is nothing to choose on this page"))?;
    Ok((at, choice))
}

/// Whether the page has options the person has not answered. A mix is with the Designer.
pub fn waits(page: &DesignPage) -> bool {
    page.choice.as_ref().is_some_and(|c| c.state == ChoiceState::Open && c.mix.is_none())
}

fn choose(change: &mut Change<'_>, page: &str, option: &str, asked: Option<&str>) -> IdeResult<()> {
    let asked = asked.and_then(filled);
    let (at, mut choice) = open_choice(change, page)?;
    let chosen = choice
        .options
        .iter()
        .find(|o| o.letter == option)
        .cloned()
        .ok_or_else(|| IdeError::not_found(format!("There is no design {option} here")))?;
    // The Lead doesn't change what the person picked.
    if choice.by.as_deref() == Some("You") && !change.is_person() {
        return Err(denied("The person already chose here. Ask them."));
    }
    let before = choice.chosen.replace(option.to_owned());
    choice.state = ChoiceState::Chosen;
    choice.by = Some(change.author());
    choice.at_ms = Some(second(change.now_ms));
    choice.note.clone_from(&asked);
    choice.mix = None;
    change.state.design.pages[at].choice = Some(choice);
    let title = change.state.design.pages[at].title.clone();
    let task = task::open_task(change.state, &change.state.design.pages[at]);

    // The book: what the chosen frames draw is used, what the others draw is not.
    let drawn: Vec<(String, bool)> = change
        .state
        .design
        .frames
        .iter()
        .filter(|f| f.page == page)
        .filter_map(|f| Some((f.entry.clone()?, f.option.as_deref()? == option)))
        .collect();
    for (id, used) in &drawn {
        let kept = drawn.iter().any(|(other, u)| other == id && *u);
        if let Some(e) = change.state.design.entries.iter_mut().find(|e| e.id == *id) {
            if *used {
                e.state = DesignState::InUse;
            } else if !kept && e.state != DesignState::InUse {
                e.state = DesignState::Retired;
            }
        }
    }
    // The task it feeds builds the chosen one.
    let mut line = format!("{} chose {option}, {}, for {title}", voice(&change.author()), chosen.title);
    if let Some(before) = before.filter(|b| b != option) {
        line.push_str(&format!(" instead of {before}"));
    }
    if let Some(id) = task
        && let Some(record) = change.state.tasks.get_mut(&id)
    {
        let mark = task::mark(&title);
        record.includes.retain(|i| !i.starts_with(&mark));
        let mut include = format!("{mark}{option}, {}", chosen.title);
        if let Some(asked) = &asked {
            include.push_str(&format!(". Change in it: {asked}"));
        }
        record.includes.push(include);
        record.card.revision += 1;
        line.push_str(&format!(". It goes into #{id}"));
        change.touch(id);
    }
    note(change, line);
    // What to change is asked on the chosen drawing, where the Designer answers.
    if let Some(asked) = asked {
        let shown = |f: &&DesignFrame| f.page == page && f.option.as_deref() == Some(option);
        let frame = change.state.design.frames.iter().find(shown).map(|f| f.id.clone());
        let at = if frame.is_some() { NOTE_AT } else { (0.0, 0.0) };
        comment(change, page, frame, None, at, &asked)?;
    }
    change.made = Some(page.to_owned());
    Ok(())
}

/// The person's choice in a book without a record, such as that of the files before a factory starts.
pub fn keep_choice(book: &mut DesignBook, page: &str, option: &str, note: Option<&str>, now_ms: f64) -> IdeResult<()> {
    let mut state = State::new("", "", "web");
    state.design = book.clone();
    choose(&mut Change::new(&mut state, &Actor::Person, now_ms), page, option, note)?;
    *book = state.design;
    Ok(())
}

fn mix(change: &mut Change<'_>, page: &str, text: &str) -> IdeResult<()> {
    let text = said(text)?;
    let (at, mut choice) = open_choice(change, page)?;
    choice.mix = Some(text.clone());
    choice.state = ChoiceState::Open;
    choice.chosen = None;
    choice.by = None;
    choice.note = None;
    choice.at_ms = Some(second(change.now_ms));
    change.state.design.pages[at].choice = Some(choice);
    // Asked on the canvas, where the Designer works.
    let id = comment(change, page, None, None, (0.0, 0.0), &text)?;
    note(change, format!("{} asked for a mix: {text}", voice(&change.author())));
    change.made = Some(id);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// What was built

/// The candidate of the page's task that can be looked at now.
fn built_now(change: &Change<'_>, page: usize) -> IdeResult<(u32, String)> {
    let design = &change.state.design.pages[page];
    let task =
        own_task(change.state, design).ok_or_else(|| IdeError::invalid(format!("No task builds {}", design.title)))?;
    let letter = change.state.tasks.get(&task).and_then(|t| t.card.candidate.clone());
    let letter = letter.ok_or_else(|| IdeError::invalid(format!("#{task} has nothing built yet")))?;
    Ok((task, letter))
}

fn compare(
    change: &mut Change<'_>,
    page: &str,
    picture: Option<String>,
    checked: Option<String>,
    differences: Vec<String>,
    frames: Vec<DesignBuiltFrame>,
) -> IdeResult<()> {
    let at = page_at(&change.state.design, page)?;
    let (task, candidate) = built_now(change, at)?;
    if let Some(digest) = &picture
        && !change.proof.get(digest).is_some_and(|p| p.mime.starts_with("image/"))
    {
        return Err(IdeError::invalid(format!("{digest} is not a picture the factory recorded")));
    }
    let before = change.state.design_local.built.get(page);
    if before.is_some_and(|b| b.accepted && b.candidate == candidate) && !change.is_person() {
        return Err(denied("The person already said this one looks right."));
    }
    let differences: Vec<String> = differences.iter().filter_map(|d| filled(d)).collect();
    let title = change.state.design.pages[at].title.clone();
    let found = match differences.len() + frames.iter().map(|f| f.differences.len()).sum::<usize>() {
        0 => "It matches".to_owned(),
        1 => "One thing differs".to_owned(),
        n => format!("{n} things differ"),
    };
    note(change, format!("{} held {title} beside its design. {found}", voice(&change.author())));
    let differs = frames.iter().find(|f| !f.differences.is_empty()).or(frames.first());
    let held = differs.map(|f| (f.frame.clone(), Some(f.state.clone()))).or_else(|| {
        let book = &change.state.design;
        task::wanted(book, &book.pages[at]).first().map(|f| (f.id.clone(), None))
    });
    if let Some((frame, state)) = held {
        turn_is_about(change, &frame, state.as_deref());
    }
    let built = DesignBuilt {
        candidate,
        picture,
        checked: checked.as_deref().and_then(filled),
        differences,
        frames,
        by: change.author(),
        at_ms: change.now_ms,
        accepted: false,
    };
    change.state.design_local.built.insert(page.into(), built);
    stories::settle_line(change, page, task);
    change.touch(task);
    change.made = Some(page.to_owned());
    Ok(())
}

fn accept(change: &mut Change<'_>, page: &str, candidate: String) -> IdeResult<()> {
    let at = page_at(&change.state.design, page)?;
    let (task, now) = built_now(change, at)?;
    if now != candidate {
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            format!("You looked at {candidate}. {now} is built now, so look at that one."),
        ));
    }
    let kept = change.state.design_local.built.remove(page).filter(|b| b.candidate == candidate);
    let nobody_compared = || DesignBuilt {
        candidate,
        picture: None,
        checked: None,
        differences: Vec::new(),
        frames: Vec::new(),
        by: change.author(),
        at_ms: change.now_ms,
        accepted: true,
    };
    let built = DesignBuilt { accepted: true, ..kept.unwrap_or_else(nobody_compared) };
    change.state.design_local.built.insert(page.into(), built);
    let title = change.state.design.pages[at].title.clone();
    note(change, format!("{} said {title} looks right", voice(&change.author())));
    stories::settle_line(change, page, task);
    change.touch(task);
    change.made = Some(page.to_owned());
    // It may have waited only for this.
    standing::arrived(change);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Entries

/// The digest of what an entry shows now.
fn content(book: &DesignBook, entry: &DesignEntry) -> IdeResult<String> {
    match (&entry.frame, &entry.value) {
        (Some(frame), _) => {
            let frame = &book.frames[frame_at(book, frame)?];
            let first = frame.states.first().and_then(|s| s.digest.clone());
            first.ok_or_else(|| no_drawing(&frame.title))
        }
        (None, Some(value)) => Ok(digest(value)),
        (None, None) => match &entry.path {
            Some(path) => Ok(digest(path)),
            None => Err(IdeError::invalid("A design needs a value, a frame or a file")),
        },
    }
}

/// Adds a version when the entry shows something else than its last one. Answers whether it did.
fn new_version(entry: &mut DesignEntry, digest: String, at_ms: f64, by: &str, note: &str) -> bool {
    if entry.versions.last().is_some_and(|v| v.digest == digest) {
        return false;
    }
    entry.versions.push(DesignVersion { digest, at_ms, by: by.into(), note: note.trim().into() });
    entry.versions.drain(..entry.versions.len().saturating_sub(MOST_VERSIONS));
    true
}

fn free_entry(book: &DesignBook, name: &str) -> String {
    free(&slug(name, "design"), |id| book.entries.iter().any(|e| e.id == id))
}

fn save_entry(change: &mut Change<'_>, mut entry: DesignEntry, why: &str) -> IdeResult<()> {
    entry.name = named(&entry.name, "design")?;
    let book = &change.state.design;
    let known = book.entries.iter().position(|e| e.id == entry.id && !entry.id.is_empty());
    let old = known.map(|at| &book.entries[at]);
    if entry.captured || old.is_some_and(|o| o.captured) {
        return Err(denied(format!("The capture keeps {}. Change it in the product.", entry.name)));
    }
    if !change.is_person() {
        // What the project builds on is the person's word, or follows from a choice.
        if let Some(old) = old.filter(|o| o.state == DesignState::InUse) {
            return Err(denied(format!("{} is in use. Propose another one beside it.", old.name)));
        }
        if entry.state == DesignState::InUse {
            return Err(denied("Only the person puts a design in use. Propose it."));
        }
    }
    let last = |e: &DesignEntry| e.versions.last().map(|v| v.digest.clone());
    // Someone else's newer version is not written over.
    if let Some(old) = old.filter(|o| last(o) != last(&entry)) {
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            format!("{} has changed since you read it. Nothing changed.", old.name),
        ));
    }
    for used in &entry.uses {
        if *used == entry.id || !book.entries.iter().any(|e| e.id == *used) {
            return Err(IdeError::not_found(format!("There is no design {used} to be made of")));
        }
    }
    let digest = content(book, &entry)?;
    entry.versions = old.map(|o| o.versions.clone()).unwrap_or_default();
    if !entry.id.is_empty() && !is_id(&entry.id) {
        return Err(IdeError::invalid(format!("\"{}\" can't be the id of a design", entry.id)));
    }
    if entry.id.is_empty() {
        entry.id = free_entry(book, &entry.name);
    }
    // Drawn by a frame of Coming Next, the frame says so too. A built page only the capture changes.
    let marks = entry.frame.as_ref().filter(|id| {
        let unmarked = |f: &&DesignFrame| f.id == **id && f.entry.as_ref() != Some(&entry.id);
        book.frames.iter().find(unmarked).is_some_and(|f| next_page(book, &f.page).is_ok())
    });
    if let Some(frame) = marks.cloned() {
        let at = free_frame(change, &frame)?;
        change.state.design.frames[at].entry = Some(entry.id.clone());
    }
    let author = change.author();
    if new_version(&mut entry, digest, change.now_ms, &author, why) {
        note(change, format!("{} saved {}", voice(&author), entry.name));
    }
    change.made = Some(entry.id.clone());
    match known {
        Some(at) => change.state.design.entries[at] = entry,
        None => change.state.design.entries.push(entry),
    }
    Ok(())
}

fn entry_from(change: &mut Change<'_>, frame: &str, name: &str, kind: DesignKind) -> IdeResult<()> {
    let name = named(name, "design")?;
    let at = free_frame(change, frame)?;
    let book = &change.state.design;
    let drawn = &book.frames[at];
    if let Some(entry) = drawn.entry.as_ref().and_then(|id| book.entries.iter().find(|e| e.id == *id)) {
        return Err(IdeError::invalid(format!("{} is in the book already, as {}", drawn.title, entry.name)));
    }
    let mut entry = DesignEntry {
        id: free_entry(book, &name),
        kind,
        name,
        state: DesignState::Proposed,
        value: None,
        frame: Some(frame.into()),
        uses: Vec::new(),
        width: None,
        path: None,
        captured: false,
        versions: Vec::new(),
    };
    let digest = content(book, &entry)?;
    let author = change.author();
    new_version(&mut entry, digest, change.now_ms, &author, "");
    note(change, format!("{} added {} to the book", voice(&author), entry.name));
    change.state.design.frames[at].entry = Some(entry.id.clone());
    change.made = Some(entry.id.clone());
    change.state.design.entries.push(entry);
    Ok(())
}

#[cfg(test)]
mod tests;
