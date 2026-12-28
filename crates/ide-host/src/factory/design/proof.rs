//! Holds what a task built beside its design: both are drawings in files, so no browser is needed.

use super::merge::drawing_of;
use super::sync::page_css;
use super::{CompareAsk, FOLDER, pictures, request};
use crate::factory::runner::Running;
use crate::factory::{git, names, versions};
use crate::ops::blocking;
use ide_agent::AgentTaskFactory;
use ide_core::{IdeError, IdeResult};
use ide_design::files::{drawing_file, from_file};
use ide_design::{Shared, Spot, compose, digest};
use ide_factory::design as engine;
use ide_factory::{
    Actor, DesignBook, DesignBuiltBy, DesignBuiltFrame, DesignFrame, DesignPage, DesignShelf, Drawings, FactoryAction,
    State,
};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Lines about one state that the answer names.
const TOLD: usize = 8;

struct Asked {
    page: DesignPage,
    frames: Vec<DesignFrame>,
    built_by: DesignBuiltBy,
    task: u32,
    candidate: Option<String>,
    workspace: Option<PathBuf>,
}

/// The page by its id or title, with the frames that are built: of the chosen option and of none.
fn asked(s: &State, page: &str) -> IdeResult<Asked> {
    let name = page.trim();
    let next = || s.design.pages.iter().filter(|p| p.shelf == DesignShelf::Next);
    let page = next().find(|p| p.id == name).or_else(|| next().find(|p| p.title.eq_ignore_ascii_case(name)));
    let page = page.ok_or_else(|| IdeError::not_found(format!("Coming Next has no page {name}")))?;
    let too_early = || IdeError::invalid(format!("No task builds {} yet, so there is nothing to compare.", page.title));
    let task = engine::own_task(s, page).ok_or_else(too_early)?;
    let chosen = page.choice.as_ref().and_then(|c| c.chosen.as_deref());
    let counts = |f: &&DesignFrame| {
        f.page == page.id && f.option.as_deref().is_none_or(|o| chosen.is_none_or(|chosen| chosen == o))
    };
    Ok(Asked {
        page: page.clone(),
        frames: s.design.frames.iter().filter(counts).cloned().collect(),
        built_by: s.design.built_by,
        task,
        candidate: s.tasks.get(&task).and_then(|t| t.card.candidate.clone()),
        workspace: s.tasks.get(&task).and_then(|t| t.workspace.path.as_ref()).map(|p| p.0.clone()),
    })
}

#[derive(Default)]
pub(super) struct Held {
    pub frames: Vec<DesignBuiltFrame>,
    /// `page/frame/state` of what was not captured.
    pub missing: Vec<String>,
    pub told: String,
    /// Something is only shown beside its design, so somebody has to say what differs.
    pub unsaid: bool,
}

/// Compares each state of the design in `root` with the built one in the checkout `at`, with that one's styles.
pub(super) fn held(
    root: &Path,
    at: &Path,
    drawings: &Drawings,
    page: &DesignPage,
    frames: &[DesignFrame],
) -> IdeResult<Held> {
    let mut out = Held::default();
    let shared = Shared::read(at)?;
    let css = page_css(root, page);
    // The built page as that checkout has it: it says whether it brings its own look.
    let there = ide_design::read(at)?.map_or_else(DesignBook::default, |read| read.book);
    for frame in frames {
        let screen: Spot = frame.screen().parse()?;
        let page_there = there.pages.iter().find(|p| p.id == screen.page && p.shelf == DesignShelf::Built);
        for state in &frame.states {
            let spot = format!("{}/{}", frame.id, state.id);
            let built = match page_there {
                Some(_) => drawing_file(at, &format!("built/{}/{}.{}.html", screen.page, screen.frame, state.id))?,
                None => None,
            };
            let first = drawing_file(root, &from_file(&page.id, frame.name(), &state.id))?;
            let itself = Spot { state: Some(state.id.clone()), ..screen.clone() };
            // Still what the proposal began with: nobody has captured this one since.
            let is_from = state.from == Some(itself.to_string());
            let is_old = is_from && built.is_some() && built == first;
            let (Some(built), Some(page_there), false) = (built, page_there, is_old) else {
                out.missing.push(spot);
                continue;
            };
            let wanted = drawing_file(root, &drawing_of(&page.id, frame.name(), &state.id))?
                .filter(|text| state.digest.as_ref() == Some(&digest(text)))
                .or_else(|| drawings.get(state.digest.as_deref()?));
            let Some(wanted) = wanted else {
                return Err(IdeError::invalid(format!("{spot} has no drawing, so nothing can be held beside it.")));
            };
            let found = ide_design::compare(&wanted, &built, &css, &shared.sheets)?.differences;
            let size = (state.width.unwrap_or(frame.width), state.height.unwrap_or(frame.height));
            let document = drawings.put(&compose(at, &shared, page_there, &built, size)?)?;
            let _ = match found.len() {
                0 => writeln!(out.told, "{spot}: as designed."),
                1 => writeln!(out.told, "{spot}: one thing differs."),
                n => writeln!(out.told, "{spot}: {n} things differ."),
            };
            for d in found.iter().take(TOLD) {
                let (was, now) = (d.was.as_deref().unwrap_or("nothing"), d.now.as_deref().unwrap_or("nothing"));
                let _ = writeln!(out.told, "  {}: designed {was}, built {now}", d.at);
            }
            if found.len() > TOLD {
                let _ = writeln!(out.told, "  and {} more", found.len() - TOLD);
            }
            out.frames.push(DesignBuiltFrame {
                frame: frame.id.clone(),
                state: state.id.clone(),
                document: Some(document),
                differences: found,
            });
        }
    }
    Ok(out)
}

/// The checkouts that may have what the task built, the likeliest first: where the one who asks works, the
/// Tester's copy, the task's workspace.
fn checkouts(running: &Running, seat: &AgentTaskFactory, check: PathBuf, workspace: Option<PathBuf>) -> Vec<PathBuf> {
    let session = running.holder(&seat.member);
    let ground = session.and_then(|session| running.ground(&session).ok()).map(|g| g.worktree);
    [ground, Some(check), workspace].into_iter().flatten().collect()
}

/// The project in the first of them that has a book, and is not the main checkout.
fn with_book(root: &Path, checkouts: Vec<PathBuf>) -> Option<PathBuf> {
    let folder = git::project_folder(root).unwrap_or_default();
    let mut all = checkouts.into_iter().map(|at| git::in_checkout(&at, &folder));
    all.find(|at| at.join(FOLDER).join(super::BOOK).is_file() && !versions::same(at, root))
}

/// Why this can't be recorded without a word about what differs.
fn has_to_say(built_by: DesignBuiltBy, held: &Held, is_said: bool) -> Option<&'static str> {
    if is_said || !held.frames.is_empty() && !held.unsaid {
        return None;
    }
    Some(match built_by {
        DesignBuiltBy::Browser | DesignBuiltBy::Command => "Run the capture, or say what differs.",
        DesignBuiltBy::Pictures if held.unsaid => {
            "A picture beside a drawing is only shown. Say what differs; an empty list when it matches."
        }
        DesignBuiltBy::Pictures => "This project has no capture, so say what differs; an empty list when it matches.",
    })
}

pub(super) async fn compare(
    running: &Arc<Running>,
    actor: Actor,
    seat: &AgentTaskFactory,
    ask: CompareAsk,
) -> IdeResult<String> {
    let of = running.factory.read(|s| asked(s, &ask.page)).await??;
    let places = running.places_of(of.task).await?;
    let check = places.worktrees.join(names::check_folder(&places, of.task));
    let checkouts = checkouts(running, seat, check, of.workspace.clone());
    let (root, drawings) = (running.places.root.clone(), running.factory.drawings().clone());
    let (page, frames) = (of.page.clone(), of.frames.clone());
    let held = if of.built_by == DesignBuiltBy::Pictures {
        let candidate = seat.candidate.clone().or(of.candidate);
        let kept = pictures::of_task(&running.factory, of.task, candidate.as_deref()).await?;
        blocking(move || pictures::held(&root, &drawings, &page, &frames, &kept)).await?
    } else {
        blocking(move || match with_book(&root, checkouts) {
            Some(at) => held(&root, &at, &drawings, &page, &frames),
            None => Ok(Held { missing: frames.iter().map(|f| f.id.clone()).collect(), ..Held::default() }),
        })
        .await?
    };
    if let Some(why) = has_to_say(of.built_by, &held, ask.differences.is_some()) {
        return Err(IdeError::invalid(why));
    }
    let Held { frames, missing, mut told, .. } = held;
    let action = FactoryAction::DesignCompare {
        page: of.page.id,
        picture: ask.picture,
        checked: ask.checked,
        differences: ask.differences.unwrap_or_default(),
        frames,
    };
    running.factory.draw(actor, request(action)).await?;
    if !missing.is_empty() {
        let _ = writeln!(told, "Not captured: {}. The screenshot is the proof there.", missing.join(", "));
    }
    told.push_str("Recorded beside the design.");
    Ok(told)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_checkout_with_a_book_is_compared_and_never_the_main_one() {
        let temp = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(temp.path()).unwrap();
        let at = |name: &str, has_book: bool| {
            let root = base.join(name);
            std::fs::create_dir_all(root.join(FOLDER)).unwrap();
            if has_book {
                std::fs::write(root.join(FOLDER).join("book.json"), "{ \"format\": 2 }\n").unwrap();
            }
            root
        };
        let (main, bare) = (at("main", true), at("bare", false));
        let (tester, builder) = (at("check-1", true), at("task-1", true));
        let pick = |all: &[&PathBuf]| with_book(&main, all.iter().map(|p| (*p).clone()).collect());
        assert_eq!(pick(&[&bare, &tester, &builder]), Some(tester.clone()));
        assert_eq!(pick(&[&builder, &tester]), Some(builder.clone()), "where the one who asks works comes first");
        assert_eq!(pick(&[&main, &builder]), Some(builder));
        assert_eq!(pick(&[&main, &bare, &base.join("gone")]), None);
    }

    #[test]
    fn a_picture_beside_a_drawing_needs_somebodys_words() {
        let frame =
            DesignBuiltFrame { frame: "p/f".into(), state: "usual".into(), document: None, differences: vec![] };
        let shown = Held { frames: vec![frame], ..Held::default() };
        let unsaid = Held { unsaid: true, frames: shown.frames.clone(), ..Held::default() };
        let why = |by, held: &Held, said| has_to_say(by, held, said);
        assert_eq!(why(DesignBuiltBy::Browser, &shown, false), None);
        assert_eq!(why(DesignBuiltBy::Pictures, &shown, false), None);
        assert!(why(DesignBuiltBy::Pictures, &unsaid, false).unwrap().contains("Say what differs"));
        assert_eq!(why(DesignBuiltBy::Pictures, &unsaid, true), None);
        assert!(why(DesignBuiltBy::Browser, &Held::default(), false).unwrap().starts_with("Run the capture"));
    }
}
