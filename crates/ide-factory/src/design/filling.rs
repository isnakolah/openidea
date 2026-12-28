//! How the Built side is filled: by whom, what the privacy scan lets through, and the Tester's pictures
//! that wait for their candidate.

use super::{denied, filled, note, voice};
use crate::change::Change;
use crate::model::*;
use crate::state::{Actor, DesignPicture, State};
use ide_core::{IdeError, IdeResult};
use ide_design::{Spot, is_id};

/// How Built is filled where nobody chose: by the project's own command when it has one, by the browser
/// for a product with web pages, else by the Tester's pictures.
pub fn way(kind: &FactoryKind, capture: Option<&str>) -> SetupDesign {
    let capture = capture.and_then(filled);
    let by = match capture {
        Some(_) => DesignBuiltBy::Command,
        None if kind.shows_pages() => DesignBuiltBy::Browser,
        None => DesignBuiltBy::Pictures,
    };
    SetupDesign { by, capture }
}

/// `to` as it is kept: only the command has a command, and it needs one.
pub fn checked_way(to: SetupDesign) -> IdeResult<SetupDesign> {
    let capture = to.capture.as_deref().and_then(filled).filter(|_| to.by == DesignBuiltBy::Command);
    if capture.as_ref().is_some_and(|line| line.contains(['\n', '\r'])) {
        return Err(IdeError::invalid("The command is one line"));
    }
    if to.by == DesignBuiltBy::Command && capture.is_none() {
        return Err(IdeError::invalid("Say which command fills Built"));
    }
    Ok(SetupDesign { by: to.by, capture })
}

pub(super) fn set_built_by(change: &mut Change<'_>, by: DesignBuiltBy, capture: Option<String>) -> IdeResult<()> {
    let to = checked_way(SetupDesign { by, capture })?;
    let book = &change.state.design;
    if book.built_by == to.by && book.capture == to.capture {
        return Ok(());
    }
    let how = match &to.capture {
        Some(line) => format!("`{line}`"),
        None if to.by == DesignBuiltBy::Browser => "the browser".to_owned(),
        None => "the Tester's pictures".to_owned(),
    };
    fill_with(change.state, to);
    note(change, format!("{} said that Built is filled by {how}", voice(&change.author())));
    Ok(())
}

/// Notes how Built is filled, without a line.
pub fn fill_with(state: &mut State, to: SetupDesign) {
    (state.design.built_by, state.design.capture) = (to.by, to.capture);
    state.design.built_said = true;
    if to.by != DesignBuiltBy::Pictures {
        state.design_local.pictures.clear();
    }
}

/// Lets the privacy scan accept these words of the book from now on. The host has looked them up and has
/// asked nobody else than the person; no line says what they are.
pub fn accept_samples(change: &mut Change<'_>, by: &Actor, words: &[String]) -> IdeResult<()> {
    if *by != Actor::Person {
        return Err(denied("Only the person says what is made up."));
    }
    let samples = &mut change.state.design.samples;
    let before = samples.len();
    for word in words.iter().filter(|w| !w.trim().is_empty()) {
        if !samples.iter().any(|s| s.eq_ignore_ascii_case(word)) {
            samples.push(word.clone());
        }
    }
    if samples.len() > before {
        note(change, "You accepted something the capture had left out as made up");
    }
    Ok(())
}

/// Keeps a picture or a log the Tester recorded until the candidate it shows has landed.
pub fn keep_picture(change: &mut Change<'_>, picture: DesignPicture) -> IdeResult<()> {
    if change.state.design.built_by != DesignBuiltBy::Pictures {
        return Err(IdeError::invalid("Built is not filled with pictures in this project."));
    }
    let screen: Spot = picture.screen.parse()?;
    if screen.state.is_some() || !is_id(&picture.state) {
        return Err(IdeError::invalid("Name the screen as page/frame, and its state"));
    }
    let known = change.proof.get(&picture.proof);
    if !known.is_some_and(|p| p.mime.starts_with("image/") || p.mime.starts_with("text/")) {
        return Err(IdeError::invalid(format!("{} is not a picture or log the factory recorded", picture.proof)));
    }
    let task = change.state.tasks.get(&picture.task).filter(|t| !t.is_aside() && t.landing.is_none());
    if !task.is_some_and(|t| t.card.candidate.as_ref() == Some(&picture.candidate)) {
        return Err(IdeError::invalid(format!("{} is not what #{} has built now", picture.candidate, picture.task)));
    }
    let task = picture.task;
    let all = &mut change.state.design_local.pictures;
    all.retain(|p| (p.task, &p.screen, &p.state) != (picture.task, &picture.screen, &picture.state));
    all.push(picture);
    change.touch(task);
    Ok(())
}

/// The pictures whose candidate has landed, and those of one that never will.
pub fn settled_pictures(state: &State) -> (Vec<DesignPicture>, Vec<DesignPicture>) {
    let (mut landed, mut gone) = (Vec::new(), Vec::new());
    for p in &state.design_local.pictures {
        match state.tasks.get(&p.task) {
            Some(t) if t.landing.as_ref().is_some_and(|l| l.candidate == p.candidate) => landed.push(p.clone()),
            Some(t) if t.landing.is_none() && !t.is_aside() && t.card.state != TaskState::Done => {}
            _ => gone.push(p.clone()),
        }
    }
    (landed, gone)
}

/// They are on the Built shelf, or never will be.
pub fn forget_pictures(state: &mut State, these: &[DesignPicture]) {
    state.design_local.pictures.retain(|p| !these.contains(p));
}

/// The screens of Built that a page of Coming Next waits for: its task is done and they are not captured.
pub fn awaited(state: &State) -> Vec<(String, Vec<String>)> {
    let waits = |p: &&DesignPage| {
        p.shelf == DesignShelf::Next && p.problem.is_none() && super::standing(state, p) == DesignStanding::Built
    };
    let screens = |p: &DesignPage| {
        let mut out: Vec<String> = Vec::new();
        for screen in super::task::wanted(&state.design, p).iter().map(|f| f.screen()) {
            if !out.contains(&screen) {
                out.push(screen);
            }
        }
        out
    };
    state.design.pages.iter().filter(waits).map(|p| (p.id.clone(), screens(p))).collect()
}
