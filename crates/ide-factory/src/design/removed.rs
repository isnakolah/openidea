//! A frame that was removed, and how it comes back.

use super::{next_page, note, screen, tell_builder, voice};
use crate::change::Change;
use crate::model::*;
use crate::state::{DesignLocal, DesignRemoved, State};
use ide_core::{IdeError, IdeResult};
use std::collections::BTreeMap;

/// Frames that can be put back.
const MOST_REMOVED: usize = 30;

fn covers(a: &DesignFrame, b: &DesignFrame) -> bool {
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/// Keeps `frame` as it is on record now, before it goes.
pub(super) fn remember(state: &mut State, frame: &DesignFrame) {
    let book = &state.design;
    let beside = || book.frames.iter().filter(|f| f.page == frame.page);
    let place = format!("next/{}/page.json#frames/{}", frame.page, frame.name());
    let is_of_it = |key: &str| key.strip_prefix(&place).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'));
    let on_it = book.comments.iter().filter(|c| c.frame.as_ref() == Some(&frame.id));
    let kept = DesignRemoved {
        frame: DesignFrame { holder: None, ..frame.clone() },
        at: beside().take_while(|f| f.id != frame.id).count(),
        over: beside().filter(|f| f.id != frame.id && covers(f, frame)).map(|f| f.id.clone()).collect(),
        comments: on_it.map(|c| (c.id.clone(), c.frame_state.clone())).collect(),
        entries: book.entries.iter().filter(|e| e.frame.as_ref() == Some(&frame.id)).map(|e| e.id.clone()).collect(),
        unknown: book.unknown.iter().filter(|(key, _)| is_of_it(key)).map(|(k, v)| (k.clone(), v.clone())).collect(),
        firsts: None,
    };
    let all = &mut state.design_local.removed;
    all.retain(|r| r.frame.id != frame.id);
    all.push(kept);
    all.drain(..all.len().saturating_sub(MOST_REMOVED));
}

/// What is kept of a removed frame, `page/frame`.
pub fn removed<'a>(state: &'a State, frame: &str) -> Option<&'a DesignRemoved> {
    state.design_local.removed.iter().find(|r| r.frame.id == frame)
}

/// Removed frames of which the host has not noted yet what they were copied from.
pub fn without_firsts(state: &State) -> Vec<DesignFrame> {
    state.design_local.removed.iter().filter(|r| r.firsts.is_none()).map(|r| r.frame.clone()).collect()
}

/// Notes the files a removed frame was copied from. The host has put their content in
/// [`crate::Factory::drawings`].
pub fn note_firsts(state: &mut State, frame: &str, firsts: BTreeMap<String, String>) {
    if let Some(r) = state.design_local.removed.iter_mut().find(|r| r.frame.id == frame && r.firsts.is_none()) {
        r.firsts = Some(firsts);
    }
}

/// The digests these need.
pub(super) fn kept(local: &DesignLocal) -> impl Iterator<Item = &String> {
    let drawn = local.removed.iter().flat_map(|r| &r.frame.states).filter_map(|s| s.digest.as_ref());
    let firsts = local.removed.iter().filter_map(|r| r.firsts.as_ref()).flat_map(BTreeMap::values);
    drawn.chain(firsts).chain(local.firsts.values())
}

/// Puts a removed frame back where it was. The host has seen that its drawings are still there.
pub(super) fn put_back(change: &mut Change<'_>, page: &str, id: &str) -> IdeResult<()> {
    let at = next_page(&change.state.design, page)?;
    let book = &change.state.design;
    if let Some(other) = book.frames.iter().find(|f| f.id == id) {
        return Err(IdeError::invalid(format!("{} has its place on the page now. Nothing was put back.", other.title)));
    }
    let Some(kept) = removed(change.state, id).filter(|r| r.frame.page == page).cloned() else {
        return Err(IdeError::not_found("This frame is not kept any more, so it can't be put back."));
    };
    let frame = &kept.frame;
    let over = |f: &&DesignFrame| f.page == page && !kept.over.contains(&f.id) && covers(f, frame);
    if let Some(other) = book.frames.iter().find(over) {
        return Err(IdeError::invalid(format!("{} stands where {} was. Move it first.", other.title, frame.title)));
    }
    if frame.row.as_ref().is_some_and(|row| !book.pages[at].rows.iter().any(|r| r.id == *row)) {
        return Err(IdeError::invalid(format!("The row {} was in is gone. Nothing was put back.", frame.title)));
    }
    // Another frame may become the same screen by now.
    screen(book, frame, frame.becomes.as_deref().unwrap_or_default())?;

    let (page_of, title) = (frame.page.clone(), frame.title.clone());
    let local = &mut change.state.design_local;
    local.removed.retain(|r| r.frame.id != id);
    local.firsts.extend(kept.firsts.into_iter().flatten());
    for s in &kept.frame.states {
        // The removal had put it among the earlier ones.
        if let Some(all) = local.versions.get_mut(&format!("{id}/{}", s.id))
            && all.last().is_some_and(|v| Some(&v.digest) == s.digest.as_ref())
        {
            all.pop();
        }
    }
    local.versions.retain(|_, all| !all.is_empty());
    let book = &mut change.state.design;
    let beside: Vec<usize> = (0..book.frames.len()).filter(|i| book.frames[*i].page == page).collect();
    let to = beside.get(kept.at).copied().or_else(|| beside.last().map(|last| last + 1)).unwrap_or(book.frames.len());
    book.frames.insert(to, kept.frame);
    book.unknown.extend(kept.unknown);
    for (comment, state) in kept.comments {
        // One that was put elsewhere since stays there.
        if let Some(c) = book.comments.iter_mut().find(|c| c.id == comment && c.page == page && c.frame.is_none()) {
            (c.frame, c.frame_state) = (Some(id.to_owned()), state);
        }
    }
    for e in book.entries.iter_mut().filter(|e| e.frame.is_none() && kept.entries.contains(&e.id)) {
        e.frame = Some(id.to_owned());
    }
    note(change, format!("{} put {title} back", voice(&change.author())));
    tell_builder(change, &page_of, &format!("The design changed: {title} is part of it again."));
    change.made = Some(id.to_owned());
    Ok(())
}
