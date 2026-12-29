//! What the person decides about designs with a factory and without one: their stories, which option is
//! built, approving them and taking it back.
//!
//! Without a factory the approvals are kept in a file of the project's data folder. It is this computer's: in
//! the book another checkout would make the same stories again. [`make`] turns each into its story when the
//! factory starts. The story has the id of its approval, so one whose file was not cleared in time is made once.

use super::sync::{GIT_IS_BUSY, desk, is_busy};
use super::{BOOK, FOLDER, request};
use crate::factory::{design_changed, now_ms};
use crate::ops::blocking;
use ide_core::{IdeError, IdeResult};
use ide_factory::design::{self as engine, Known};
use ide_factory::{
    Actor, DesignApprove, DesignApproveRequest, DesignApproved, DesignApprovedStory, DesignBook, DesignTakenBack,
    Factory, FactoryAction, FactoryPaths, FactoryRequest,
};
use std::path::Path;

const APPROVALS: &str = "design-approvals.json";

/// In the order they were approved.
pub(super) type Approvals = Vec<engine::KeptApproval>;

pub(super) fn load(data: &Path) -> IdeResult<Approvals> {
    match std::fs::read(data.join(APPROVALS)) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|e| IdeError::invalid(format!("The approved designs of this project can't be read: {e}"))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Approvals::new()),
        Err(e) => Err(e.into()),
    }
}

fn save(data: &Path, all: &Approvals) -> IdeResult<()> {
    let file = data.join(APPROVALS);
    if all.is_empty() {
        return match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        };
    }
    std::fs::create_dir_all(data)?;
    let bytes = serde_json::to_vec_pretty(all).map_err(|e| IdeError::internal(e.to_string()))?;
    ide_vfs::write_atomic_private(&file, &bytes).map(drop)
}

/// The book of the files. Call it with the desk held.
fn book(root: &Path) -> IdeResult<DesignBook> {
    let read = ide_design::read(root)?;
    read.map(|r| r.book).ok_or_else(|| IdeError::not_found("The project has no design book"))
}

/// Who wants a group's designs, and why. Without a factory it is written to the book's file.
pub async fn set_story(factory: Option<&Factory>, paths: &FactoryPaths, group: String, story: String) -> IdeResult<()> {
    if let Some(factory) = factory {
        factory.act(Actor::Person, request(FactoryAction::DesignStory { group, story })).await?;
        design_changed(factory, paths).await;
        return Ok(());
    }
    let desk = desk(paths);
    let _files = desk.work.lock().await;
    let root = paths.root.clone();
    blocking(move || {
        if is_busy(&root) {
            return Err(IdeError::unavailable(GIT_IS_BUSY));
        }
        let mut book = book(&root)?;
        let file = format!("{FOLDER}/{BOOK}");
        if let Some(trouble) = book.trouble.iter().find(|t| t.path == file) {
            return Err(IdeError::invalid(format!("{BOOK} can't be read. {}", trouble.text)));
        }
        if engine::keep_story(&mut book, &group, &story)?
            && let Some(bytes) = ide_design::book_files(&book)?.0.get(BOOK)
        {
            ide_design::put(&root, BOOK, bytes)?;
        }
        Ok(())
    })
    .await
}

/// Chooses between the options of a page. Without a factory it is written to the page's files, and to the
/// entries the options draw; a factory that starts later reads it there.
pub async fn choose(
    factory: Option<&Factory>,
    paths: &FactoryPaths,
    page: String,
    option: String,
    note: Option<String>,
) -> IdeResult<()> {
    if let Some(factory) = factory {
        factory.act(Actor::Person, request(FactoryAction::DesignChoose { page, option, note })).await?;
        design_changed(factory, paths).await;
        return Ok(());
    }
    let desk = desk(paths);
    let _files = desk.work.lock().await;
    let root = paths.root.clone();
    blocking(move || {
        if is_busy(&root) {
            return Err(IdeError::unavailable(GIT_IS_BUSY));
        }
        let mut book = book(&root)?;
        let before = book.clone();
        engine::keep_choice(&mut book, &page, &option, note.as_deref(), now_ms())?;
        // The page last: with it the choice is made.
        for (was, is) in [
            (ide_design::book_files(&before)?, ide_design::book_files(&book)?),
            (ide_design::page_files(&before, &page)?, ide_design::page_files(&book, &page)?),
        ] {
            for (path, bytes) in is.0.iter().filter(|(path, bytes)| was.0.get(*path) != Some(*bytes)) {
                ide_design::put(&root, path, bytes)?;
            }
        }
        Ok(())
    })
    .await
}

/// Makes designs user stories; without a factory they are kept until it starts. The same request again
/// answers the same and makes nothing.
pub async fn approve(
    factory: Option<&Factory>,
    paths: &FactoryPaths,
    asked: DesignApproveRequest,
) -> IdeResult<DesignApproved> {
    let DesignApproveRequest { id, approve } = asked;
    let id = engine::checked_id(&id)?.to_owned();
    if let Some(factory) = factory {
        let action = FactoryAction::DesignApprove { id: id.clone(), approve: approve.clone() };
        factory.act(Actor::Person, FactoryRequest { id: id.clone(), action }).await?;
        design_changed(factory, paths).await;
        return factory.read(move |s| engine::approved(s, &id, &approve)).await?;
    }
    let desk = desk(paths);
    let _files = desk.work.lock().await;
    let (root, data) = (paths.root.clone(), paths.data.clone());
    blocking(move || {
        let (book, mut kept) = (book(&root)?, load(&data)?);
        if !kept.iter().any(|k| k.id == id) {
            let stories = engine::plan(Known::Files(&book, &kept), &approve)?;
            let at_ms = now_ms();
            kept.extend(stories.into_iter().enumerate().map(|(at, story)| engine::KeptApproval {
                id: engine::approval_id(&id, at),
                by: "You".into(),
                at_ms,
                story,
                size: approve.size,
                again: approve.again,
            }));
            save(&data, &kept)?;
        }
        said(&book, &kept, &id, &approve)
    })
    .await
}

/// The answer to an approval that is kept.
fn said(book: &DesignBook, kept: &Approvals, id: &str, asked: &DesignApprove) -> IdeResult<DesignApproved> {
    let ids: Vec<String> = (0..kept.len()).map(|at| engine::approval_id(id, at)).collect();
    let stories: Vec<DesignApprovedStory> = kept
        .iter()
        .filter(|k| ids.contains(&k.id))
        .map(|k| DesignApprovedStory {
            approval: k.id.clone(),
            title: k.story.title.clone(),
            number: None,
            designs: k.story.pages.clone(),
        })
        .collect();
    let covered: Vec<String> = stories.iter().flat_map(|s| s.designs.clone()).collect();
    let left_out = engine::left_out(Known::Files(book, kept), asked, &covered)?;
    Ok(DesignApproved { stories, left_out, kept: true })
}

/// Takes a story back while nobody has begun it, or forgets an approval that is kept.
pub async fn take_back(
    factory: Option<&Factory>,
    paths: &FactoryPaths,
    approval: String,
) -> IdeResult<DesignTakenBack> {
    if let Some(factory) = factory {
        let id = approval.clone();
        // One that is still kept has no story yet: the factory has just started.
        if factory.read(move |s| engine::knows(s, &id)).await? {
            let action = FactoryAction::DesignTakeBack { approval: approval.clone() };
            factory.act(Actor::Person, request(action)).await?;
            design_changed(factory, paths).await;
            let again = factory.read(move |s| engine::again(s, &approval)).await??;
            return Ok(DesignTakenBack { again });
        }
    }
    let desk = desk(paths);
    let _files = desk.work.lock().await;
    let (root, data) = (paths.root.clone(), paths.data.clone());
    blocking(move || {
        let mut kept = load(&data)?;
        let at = kept.iter().position(|k| k.id == approval);
        let at = at.ok_or_else(|| IdeError::not_found("This approval is not known any more."))?;
        // The approval goes also when the book can't be read: then nothing of it is there to approve again.
        let book = book(&root).unwrap_or_default();
        let again = kept.remove(at).again(&book);
        save(&data, &kept)?;
        Ok(DesignTakenBack { again })
    })
    .await
}

/// Makes the story of one approval, unless it has one.
pub(super) async fn story(factory: &Factory, kept: &engine::KeptApproval) -> IdeResult<Option<u32>> {
    factory.record(|c| engine::make_kept(c, kept)).await
}

/// Makes the stories of what was approved without a factory, in list order, and forgets each approval once
/// its story is on record. Call it with the desk held and the files read. Whether there were any.
pub(super) async fn make(factory: &Factory, paths: &FactoryPaths) -> IdeResult<bool> {
    let data = paths.data.clone();
    let mut kept = blocking(move || load(&data)).await?;
    if kept.is_empty() || !factory.is_writer().await {
        return Ok(false);
    }
    let order: Vec<String> = factory.read(|s| s.design.pages.iter().map(|p| p.id.clone()).collect()).await?;
    let place = |k: &engine::KeptApproval| {
        let at = |id: &String| order.iter().position(|p| p == id);
        k.story.pages.iter().filter_map(at).min().unwrap_or(usize::MAX)
    };
    kept.sort_by_key(place);
    for k in kept {
        if let Err(e) = story(factory, &k).await {
            // It stays, and is tried again.
            tracing::warn!("factory: the story of {}: {}", k.story.title, e.message);
            continue;
        }
        let data = paths.data.clone();
        blocking(move || {
            let mut all = load(&data)?;
            all.retain(|one| one.id != k.id);
            save(&data, &all)
        })
        .await?;
    }
    Ok(true)
}
