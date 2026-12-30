//! Reads the design book's files into the record and writes the record's changes to them.
//!
//! One look at a time per project, whoever asks for it: a batch of the watcher, the runner every 30
//! seconds, or a change in the app. While Git is in the middle of something nothing is read or written.

use super::drawings::Cache;
use super::merge::{Base, Mine, merge, styles_of};
use super::{FOLDER, gather};
use super::{approvals, bring};
use crate::factory::landing;
use crate::factory::runner::Running;
use crate::ops::blocking;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_design::files::from_file;
use ide_design::{Beginning, DesignFoundations, MOST_DRAWING, Read, digest, is_built_side, reread, written};
use ide_factory::design::{self as engine, drew, note};
use ide_factory::{
    Actor, Change, DESIGN_FILES, DesignBook, DesignShelf, DesignStanding, DesignTrouble, Drawings, Factory,
    FactoryAction, FactoryPaths, FactoryReceipt, FactoryRequest, SetupDesign,
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant, SystemTime};

const FORMAT: u32 = 1;
/// Nothing may have changed for this long before the files are read.
const QUIET: Duration = Duration::from_millis(400);
/// How often it is seen whether Git has finished.
const BUSY: Duration = Duration::from_secs(2);
/// Someone who draws waits this long for Git.
const PATIENCE: Duration = Duration::from_secs(5);
/// A file that changes again under a look is looked at again.
const LOOKS: usize = 4;

/// Name, size and time of every file.
type Marks = BTreeMap<String, (u64, Option<SystemTime>)>;

/// What this process knows of one project's book.
pub(super) struct Desk {
    /// Held by whoever reads or writes the files.
    pub work: tokio::sync::Mutex<Memory>,
    pub cache: Mutex<Cache>,
    changed: Mutex<Instant>,
    /// Somebody waits for the files to come to rest.
    waits: AtomicBool,
}

#[derive(Default)]
pub(super) struct Memory {
    read: Option<Read>,
    marks: Marks,
    /// The drawings and styles whose content is in the store, by path.
    kept: BTreeMap<String, String>,
}

static DESKS: LazyLock<Mutex<HashMap<PathBuf, Arc<Desk>>>> = LazyLock::new(Mutex::default);

pub(super) fn desk(paths: &FactoryPaths) -> Arc<Desk> {
    let new = || {
        Arc::new(Desk {
            work: tokio::sync::Mutex::default(),
            cache: Mutex::default(),
            changed: Mutex::new(Instant::now()),
            waits: AtomicBool::new(false),
        })
    };
    DESKS.lock().entry(paths.data.clone()).or_insert_with(new).clone()
}

/// A drawing the record has and no file can hold.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Unfit {
    /// `page/frame/state`
    pub spot: String,
    pub digest: Option<String>,
    pub bytes: usize,
    pub problem: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Looked {
    Done,
    /// Git is in the middle of something.
    Busy,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    format: u32,
    #[serde(flatten)]
    base: Base,
}

/// `design-files.json`. One that can't be read is as none: then both sides meet as for the first time.
pub(super) fn load(data: &Path) -> Base {
    let bytes = std::fs::read(data.join(DESIGN_FILES)).unwrap_or_default();
    let saved: Saved = serde_json::from_slice(&bytes).unwrap_or_default();
    if saved.format == FORMAT { saved.base } else { Base::default() }
}

pub(super) fn save(data: &Path, base: &Base) -> IdeResult<()> {
    let saved = Saved { format: FORMAT, base: base.clone() };
    let bytes = serde_json::to_vec(&saved).map_err(|e| IdeError::internal(e.to_string()))?;
    let file = data.join(DESIGN_FILES);
    if std::fs::read(&file).is_ok_and(|old| old == bytes) {
        return Ok(());
    }
    ide_vfs::write_atomic_private(&file, &bytes).map(drop)
}

/// Whether Git is in the middle of a merge, a rebase or a single command in the checkout of `root`.
pub(super) fn is_busy(root: &Path) -> bool {
    let Some(git) = root.ancestors().map(|at| at.join(".git")).find(|git| git.exists()) else { return false };
    let folder = match std::fs::read_to_string(&git) {
        // A linked worktree has a file that says where its folder is.
        Ok(text) => {
            let to = text.trim().strip_prefix("gitdir:").map(str::trim).unwrap_or_default().to_owned();
            git.parent().unwrap_or(root).join(to)
        }
        Err(_) => git,
    };
    ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "index.lock"]
        .iter()
        .any(|name| folder.join(name).exists())
}

fn marks(root: &Path) -> Marks {
    fn walk(folder: &Path, prefix: &str, depth: usize, into: &mut Marks) {
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(meta) = entry.metadata() else { continue };
            if name.starts_with('.') {
                continue;
            }
            let path = format!("{prefix}{name}");
            if meta.is_dir() && depth < 8 {
                walk(&entry.path(), &format!("{path}/"), depth + 1, into);
            } else {
                into.insert(path, (meta.len(), meta.modified().ok()));
            }
        }
    }
    let mut out = Marks::new();
    walk(&root.join(FOLDER), "", 0, &mut out);
    out
}

/// The state of every file of the book.
pub(super) fn all_marks(root: &Path) -> String {
    digest(format!("{:?}", marks(root)))
}

/// Whether there is anything in the record's book.
pub(super) fn has_book(book: &DesignBook) -> bool {
    !(book.pages.is_empty()
        && book.frames.is_empty()
        && book.entries.is_empty()
        && book.comments.is_empty()
        && book.groups.is_empty()
        && book.left.is_empty())
}

enum Found {
    Busy,
    /// No book, and nothing in its place.
    Nothing,
    Unreadable(String),
    Book(Box<Read>),
}

/// Reads what changed since the last look.
fn see(root: &Path, drawings: &Drawings, memory: &mut Memory) -> IdeResult<Found> {
    if is_busy(root) {
        return Ok(Found::Busy);
    }
    let now = marks(root);
    let read = match &memory.read {
        _ if now.is_empty() => ide_design::read(root),
        Some(before) => {
            let all: BTreeSet<&String> = now.keys().chain(memory.marks.keys()).collect();
            let differs = all.into_iter().filter(|path| now.get(*path) != memory.marks.get(*path));
            let changed: BTreeSet<String> = differs.cloned().collect();
            if changed.is_empty() { Ok(Some(before.clone())) } else { reread(root, before, &changed).map(Some) }
        }
        None => ide_design::read(root),
    };
    let found = match read {
        Ok(None) => Found::Nothing,
        Ok(Some(read)) => Found::Book(Box::new(read)),
        Err(e) if e.kind == ErrorKind::OutOfSync => match bring::bring(root, drawings) {
            Ok(Some(read)) => Found::Book(Box::new(read)),
            // It says it is an old one and is none that is known: nothing is written over it.
            Ok(None) => Found::Unreadable(e.message),
            Err(e) => Found::Unreadable(e.message),
        },
        Err(e) => Found::Unreadable(e.message),
    };
    // It began while the files were read: they may be half of one side and half of the other.
    if is_busy(root) {
        return Ok(Found::Busy);
    }
    match &found {
        Found::Book(read) => {
            keep(root, drawings, read, &mut memory.kept)?;
            memory.read = Some((**read).clone());
            memory.marks = now;
        }
        _ => (memory.read, memory.marks) = (None, Marks::new()),
    }
    Ok(found)
}

/// Puts the drawings and page styles in the store, so that there is a "before" when they change.
fn keep(root: &Path, drawings: &Drawings, read: &Read, kept: &mut BTreeMap<String, String>) -> IdeResult<()> {
    for (path, is) in &read.digests {
        let is_drawn = path.ends_with(".html") && (path.starts_with("built/") || path.starts_with("next/"))
            || path.starts_with("next/") && path.ends_with(".css");
        if !is_drawn || kept.get(path) == Some(is) {
            continue;
        }
        let file = root.join(FOLDER).join(path);
        if std::fs::metadata(&file).is_ok_and(|m| m.len() <= MOST_DRAWING as u64)
            && let Ok(text) = std::fs::read_to_string(&file)
            && digest(&text) == *is
        {
            drawings.put(&text)?;
            kept.insert(path.clone(), is.clone());
        }
    }
    kept.retain(|path, _| read.digests.contains_key(path));
    Ok(())
}

/// The digest each changed file would have in the app's own form.
fn forms(root: &Path, read: &Read, base: &Base, mine: &Mine) -> BTreeMap<String, String> {
    let changed = read.digests.iter().filter(|(path, is)| base.disk(path) != Some(is.as_str()));
    let differs = changed
        .filter(|(path, is)| path.ends_with(".json") || mine.digest(path).is_some_and(|mine| mine != is.as_str()));
    let form = |(path, _): (&String, &String)| {
        let bytes = std::fs::read(root.join(FOLDER).join(path)).ok()?;
        Some((path.clone(), digest(written(path, &bytes).ok()?)))
    };
    differs.filter_map(form).collect()
}

/// Whether the files say something the record does not know.
fn is_new(read: &Read, base: &Base) -> bool {
    read.digests.len() != base.files.len() || read.digests.iter().any(|(path, is)| base.disk(path) != Some(is.as_str()))
}

/// Notes on the page why a drawing has no file, and keeps it among the earlier ones.
fn set_aside(c: &mut Change<'_>, all: &[Unfit]) {
    for one in all {
        let Some((frame, state)) = one.spot.rsplit_once('/') else { continue };
        let frames = &mut c.state.design.frames;
        let frame = frames.iter_mut().find(|f| f.id == frame);
        let Some(state) = frame.and_then(|f| f.states.iter_mut().find(|s| s.id == state)) else { continue };
        state.digest = None;
        state.bytes = u32::try_from(one.bytes).unwrap_or(u32::MAX);
        state.problem = Some(one.problem.clone());
        let is_known = |is: &String| engine::versions(c.state, &one.spot).iter().any(|v| v.digest == *is);
        if let Some(is) = one.digest.as_ref().filter(|is| !is_known(is)) {
            drew(c, &one.spot, Some(is));
        }
    }
}

/// Takes what the files say into the record. Answers the new base and what is still to be written.
fn take(
    c: &mut Change<'_>,
    mut base: Base,
    read: &Read,
    forms: &BTreeMap<String, String>,
    drawings: &Drawings,
) -> IdeResult<(Base, Mine)> {
    let before = c.state.design.clone();
    let styles = |path: &String| {
        !base.files.is_empty()
            && base.disk(path) != read.digests.get(path).map(String::as_str)
            && !path.ends_with(".json")
    };
    let only_looks = read.digests.keys().chain(base.files.keys()).any(styles);
    let redrawn = if !base.files.is_empty() {
        let (book, lines) = merge(c.state, &mut base, read, forms, &|is: &str| drawings.get(is))?;
        let redrawn = engine::take_files(c, Read { book, digests: read.digests.clone() });
        lines.into_iter().for_each(|line| note(c, line));
        redrawn
    } else if has_book(&before) {
        engine::join_files(c, read.clone());
        Vec::new()
    } else {
        engine::take_files(c, read.clone())
    };
    for r in redrawn {
        if drawings.get(&r.before).is_some() {
            drew(c, &r.spot, Some(&r.before));
        }
    }
    engine::arrived(c);
    if only_looks && c.state.design == before {
        // Without a line nobody would hear that every drawing looks different.
        note(c, "The styles of the design changed on disk");
    }
    base.word = engine::word(c.state);
    base.settle(read, forms, &Mine::of(c.state, &base)?);
    // Again, because styles and first drawings follow what was settled: with the earlier digests the old
    // text would be written over what somebody changed on disk.
    let mine = Mine::of(c.state, &base)?;
    Ok((base, mine))
}

enum Flushed {
    Done(Vec<Unfit>),
    /// A file changed since it was read.
    Again,
    Busy,
}

fn digest_at(root: &Path, path: &str) -> IdeResult<Option<String>> {
    match std::fs::read(root.join(FOLDER).join(path)) {
        Ok(bytes) => Ok(Some(digest(bytes))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(IdeError::new(ErrorKind::Io, format!("{FOLDER}/{path}: {e}"))),
    }
}

/// Writes what only the record has: drawings before the page that names them, deletions last. A file
/// that is no longer as it was read stays as it is.
fn flush(root: &Path, base: &mut Base, mine: &Mine, drawings: &Drawings) -> IdeResult<Flushed> {
    let mut todo = mine.pending(base);
    todo.sort_by_key(|path| match mine.digest(path) {
        None => 3,
        Some(_) if path.ends_with("/page.json") => 2,
        Some(_) if path.ends_with(".json") => 1,
        Some(_) => 0,
    });
    let mut unfit = Vec::new();
    for path in todo {
        if is_busy(root) {
            return Ok(Flushed::Busy);
        }
        let (there, wanted) = (digest_at(root, &path)?, mine.digest(&path));
        if there.as_deref() != base.disk(&path) && there.as_deref() != wanted {
            return Ok(Flushed::Again);
        }
        let Some(wanted) = wanted else {
            if there.is_some() {
                ide_design::remove(root, &path)?;
            }
            base.files.remove(&path);
            continue;
        };
        let kept = || base.waiting.get(&path).cloned().or_else(|| drawings.get(wanted)).map(String::into_bytes);
        let bytes = mine.small.get(&path).cloned().or_else(kept);
        let is_drawing = path.ends_with(".html") && !path.contains("/from/");
        if is_drawing {
            let text = bytes.as_ref().map(|bytes| String::from_utf8_lossy(bytes));
            let problem = match &text {
                Some(text) => bring::unfit(&path, text),
                None => Some("The drawing is gone. Draw it again.".to_owned()),
            };
            if let Some(problem) = problem {
                let spot = path["next/".len()..path.len() - ".html".len()].replacen('.', "/", 1);
                let bytes = bytes.as_ref().map_or(0, Vec::len);
                unfit.push(Unfit { spot, digest: text.is_some().then(|| wanted.to_owned()), bytes, problem });
                continue;
            }
        }
        let Some(bytes) = bytes else { continue };
        let disk = ide_design::put(root, &path, &bytes)?;
        base.files.insert(path.clone(), super::merge::Same { disk: Some(disk), mine: Some(wanted.to_owned()) });
        if path == super::BOOK {
            base.way.clone_from(&mine.way);
        }
        base.waiting.remove(&path);
    }
    Ok(Flushed::Done(unfit))
}

/// Everything is written again: the folder is gone, and something was changed here since.
fn begin_again(base: &mut Base, drawings: &Drawings) {
    for (path, same) in std::mem::take(&mut base.files) {
        let is_beside = path.starts_with("next/") && (path.ends_with(".css") || path.contains("/from/"));
        if is_beside
            && !base.waiting.contains_key(&path)
            && let Some(text) = same.mine.and_then(|is| drawings.get(&is))
        {
            base.waiting.insert(path, text);
        }
    }
    base.entries.clear();
}

/// Puts what removed frames were copied from in the store while the files are still there.
async fn note_firsts(factory: &Factory, paths: &FactoryPaths) -> IdeResult<()> {
    let frames = factory.read(engine::without_firsts).await?;
    if frames.is_empty() {
        return Ok(());
    }
    let (root, drawings) = (paths.root.clone(), factory.drawings().clone());
    let noted = blocking(move || {
        let mut noted = Vec::with_capacity(frames.len());
        for f in frames {
            let mut firsts = BTreeMap::new();
            for s in &f.states {
                let path = from_file(&f.page, f.name(), &s.id);
                // One that can't be read must not keep the others out.
                if let Some(text) = ide_design::files::drawing_file(&root, &path).ok().flatten() {
                    firsts.insert(path, drawings.put(&text)?);
                }
            }
            noted.push((f.id, firsts));
        }
        Ok(noted)
    })
    .await?;
    factory
        .record(|c| {
            noted.into_iter().for_each(|(frame, firsts)| engine::note_firsts(c.state, &frame, firsts));
            Ok(())
        })
        .await
}

/// Puts a removed frame back in the record, when everything of it is still there.
pub async fn put_back(factory: &Factory, paths: &FactoryPaths, request: FactoryRequest) -> IdeResult<FactoryReceipt> {
    let desk = desk(paths);
    let mut memory = desk.work.lock().await;
    look_now(factory, paths, &mut memory).await?;
    if let FactoryAction::DesignPutBack { frame, .. } = &request.action
        && let Some(kept) = factory.read(|s| engine::removed(s, frame).cloned()).await?
    {
        let (drawings, title) = (factory.drawings().clone(), kept.frame.title.clone());
        let is_there = blocking(move || {
            // One that could not be shown was in no store, and its file went with the frame.
            let is_lost = kept.frame.states.iter().any(|s| s.digest.is_none() && s.bytes > 0);
            let drawn = kept.frame.states.iter().filter_map(|s| s.digest.as_ref());
            let mut all = drawn.chain(kept.firsts.iter().flat_map(BTreeMap::values));
            Ok(!is_lost && all.all(|digest| drawings.get(digest).is_some()))
        })
        .await?;
        if !is_there {
            return Err(IdeError::not_found(format!(
                "A drawing of {title} is not kept any more, so it can't be put back."
            )));
        }
    }
    factory.act(Actor::Person, request).await
}

/// Reads the files, takes in what changed and writes what the record has more. `first`: what a project
/// without a book has of its own is gathered.
pub(super) async fn look(
    factory: &Factory,
    paths: &FactoryPaths,
    memory: &mut Memory,
    first: Option<&CancellationToken>,
) -> IdeResult<Looked> {
    if !factory.is_writer().await {
        return Ok(Looked::Done);
    }
    for _ in 0..LOOKS {
        let (root, drawings, mut known) = (paths.root.clone(), factory.drawings().clone(), std::mem::take(memory));
        let (found, known) = blocking(move || {
            let found = see(&root, &drawings, &mut known)?;
            Ok((found, known))
        })
        .await?;
        *memory = known;
        let (data, word) = (paths.data.clone(), factory.read(|s| s.design_local.word.clone()).await?);
        let mut base = blocking(move || Ok(load(&data))).await?;
        if base.word != word {
            base = Base::default();
        }
        let (base, mine) = match found {
            Found::Busy => return Ok(Looked::Busy),
            Found::Unreadable(text) => {
                let trouble = vec![DesignTrouble { path: FOLDER.into(), page: None, text }];
                factory
                    .record(|c| {
                        c.state.design.trouble = trouble;
                        Ok(())
                    })
                    .await?;
                return Ok(Looked::Done);
            }
            Found::Nothing => {
                let is_empty = !factory.read(|s| has_book(&s.design)).await?;
                if !base.files.is_empty() {
                    let mine = factory.read(|s| Mine::of(s, &base)).await??;
                    // Another branch may have no book. Nothing is taken from that, and nothing written.
                    if mine.pending(&base).is_empty() {
                        return Ok(Looked::Done);
                    }
                    begin_again(&mut base, factory.drawings());
                } else if is_empty {
                    let Some(cancel) = first else { return Ok(Looked::Done) };
                    let (root, drawings, cancel) = (paths.root.clone(), factory.drawings().clone(), cancel.clone());
                    let gathered = blocking(move || gather::project(&root, &drawings, &cancel)).await?;
                    factory
                        .record(|c| {
                            // Someone may have drawn meanwhile.
                            if has_book(&c.state.design) { Ok(()) } else { engine::take_in(c, gathered) }
                        })
                        .await?;
                }
                factory
                    .record(|c| {
                        c.state.design.trouble.clear();
                        base.word = engine::word(c.state);
                        let mine = Mine::of(c.state, &base)?;
                        Ok((base, mine))
                    })
                    .await?
            }
            Found::Book(read) => {
                let built = |s: &ide_factory::State| {
                    let next = s.design.pages.iter().filter(|p| p.shelf == DesignShelf::Next);
                    next.into_iter().any(|p| engine::standing(s, p) == DesignStanding::Built)
                };
                let (mine, is_other, may_leave) =
                    factory.read(|s| (Mine::of(s, &base), s.design.trouble != read.book.trouble, built(s))).await?;
                let mine = mine?;
                if is_new(&read, &base) || is_other || may_leave {
                    let (root, there, was) = (paths.root.clone(), read.clone(), base.clone());
                    let forms = blocking(move || Ok(forms(&root, &there, &was, &mine))).await?;
                    let drawings = factory.drawings();
                    factory.record(|c| take(c, base, &read, &forms, drawings)).await?
                } else {
                    (base, mine)
                }
            }
        };
        let (root, data, drawings) = (paths.root.clone(), paths.data.clone(), factory.drawings().clone());
        let back = mine.back.clone();
        // After `mine`: every frame it leaves out is among these.
        note_firsts(factory, paths).await?;
        let flushed = blocking(move || {
            let mut base = base;
            save(&data, &base)?;
            let flushed = flush(&root, &mut base, &mine, &drawings);
            save(&data, &base)?;
            flushed
        })
        .await?;
        match flushed {
            Flushed::Done(unfit) => {
                let is_back = !back.is_empty();
                if is_back || !unfit.is_empty() {
                    factory
                        .record(|c| {
                            set_aside(c, &unfit);
                            c.state.design_local.firsts.retain(|path, _| !back.contains_key(path));
                            Ok(())
                        })
                        .await?;
                }
                return Ok(Looked::Done);
            }
            Flushed::Busy => return Ok(Looked::Busy),
            Flushed::Again => {}
        }
    }
    tracing::warn!("factory: the design book keeps changing; it is looked at again later");
    Ok(Looked::Done)
}

pub(super) const GIT_IS_BUSY: &str =
    "Git is in the middle of a merge or rebase in the project. Try again when it is finished. Nothing was changed.";

/// Whether someone who draws has waited long enough for Git.
fn is_over(began: Instant, now: Instant) -> bool {
    now.saturating_duration_since(began) > PATIENCE
}

/// How long the files still have to be left alone before they are read.
fn still_loud(changed: Instant, now: Instant) -> Option<Duration> {
    QUIET.checked_sub(now.saturating_duration_since(changed)).filter(|left| !left.is_zero())
}

/// [`look`] for someone who is about to draw: what they see must be what is there.
pub(super) async fn look_now(factory: &Factory, paths: &FactoryPaths, memory: &mut Memory) -> IdeResult<()> {
    let began = Instant::now();
    while look(factory, paths, memory, None).await? == Looked::Busy {
        if is_over(began, Instant::now()) {
            return Err(IdeError::unavailable(GIT_IS_BUSY));
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let whole = |s: &ide_factory::State| s.design.trouble.iter().find(|t| t.path == FOLDER).map(|t| t.text.clone());
    match factory.read(whole).await? {
        Some(why) => Err(IdeError::invalid(format!("The design book can't be read. {why}"))),
        None => Ok(()),
    }
}

/// Takes in the files that were added to the book.
async fn read_added(factory: &Factory, paths: &FactoryPaths) -> IdeResult<()> {
    let wanted = factory.read(engine::unread).await?;
    if wanted.is_empty() {
        return Ok(());
    }
    let (root, drawings) = (paths.root.clone(), factory.drawings().clone());
    let (gathered, failed) = blocking(move || Ok(gather::added(&root, &drawings, &wanted))).await?;
    factory
        .record(|c| {
            for (id, why) in failed {
                engine::not_read(c, &id, why);
            }
            engine::take_in(c, gathered)
        })
        .await
}

/// How Built is filled in a project whose book says nothing: as the review has it, else by what it is.
async fn way(factory: &Factory, paths: &FactoryPaths) -> IdeResult<SetupDesign> {
    let (chosen, kind, capture) =
        factory.read(|s| (s.design_local.way.clone(), s.kind.clone(), s.design.capture.clone())).await?;
    if let Some(way) = chosen {
        return Ok(way);
    }
    let root = paths.root.clone();
    blocking(move || {
        let capture = capture.or_else(|| gather::capture_command(&root));
        let kind = ide_factory::kinds::all(&root).into_iter().find(|k| k.id == kind);
        // A kind of the project's own whose file is gone.
        Ok(kind.map_or_else(SetupDesign::default, |kind| engine::way(&kind, capture.as_deref())))
    })
    .await
}

/// Writes the first files of a project that has no design book, and takes in what it has of its own.
/// A book in the files or in the record is never begun again.
async fn begin(
    factory: &Factory,
    paths: &FactoryPaths,
    memory: &mut Memory,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    if factory.read(|s| has_book(&s.design)).await? {
        return Ok(());
    }
    let (root, data) = (paths.root.clone(), paths.data.clone());
    let is_new = move || {
        // Another branch may have no book, and one that can't be read is still somebody's.
        let has_none = !root.join(FOLDER).exists() || std::fs::read_dir(root.join(FOLDER))?.next().is_none();
        Ok(has_none && load(&data).files.is_empty() && !is_busy(&root))
    };
    if !blocking(is_new).await? {
        return Ok(());
    }
    let way = way(factory, paths).await?;
    let (root, drawings, stop) = (paths.root.clone(), factory.drawings().clone(), cancel.clone());
    let gathered = blocking(move || {
        let gathered = gather::project(&root, &drawings, &stop)?;
        let start = Beginning {
            built_by: way.by,
            capture: way.capture,
            samples: gather::samples(&root),
            run: gather::serving(&root),
        };
        ide_design::screens::begin(&root, &start)?;
        Ok(gathered)
    })
    .await?;
    // First what was written, so that the record says the same of Built.
    look(factory, paths, memory, None).await?;
    factory
        .record(|c| {
            c.state.design_local.way = None;
            // Someone may have drawn meanwhile.
            if has_book(&c.state.design) { Ok(()) } else { engine::take_in(c, gathered) }
        })
        .await
}

/// Gives a book of before what it lacks: who fills Built, the README, the attributes and how screens are
/// opened. What is there stays, and a book that can't be read is left alone.
pub(super) async fn fill(factory: &Factory, paths: &FactoryPaths, memory: &mut Memory) -> IdeResult<Looked> {
    let root = paths.root.clone();
    let read = blocking(move || Ok(if is_busy(&root) { None } else { ide_design::read(&root).ok().flatten() }));
    let Some(read) = read.await? else { return Ok(Looked::Done) };
    let chosen = factory.read(|s| s.design_local.way.clone()).await?;
    let is_said = read.book.built_said;
    let wanted = if is_said { chosen } else { Some(way(factory, paths).await?) };
    if let Some(to) = wanted {
        factory
            .record(|c| {
                if !is_said || (c.state.design.built_by, &c.state.design.capture) != (to.by, &to.capture) {
                    engine::fill_with(c.state, to);
                }
                c.state.design_local.way = None;
                Ok(())
            })
            .await?;
        if look(factory, paths, memory, None).await? == Looked::Busy {
            return Ok(Looked::Busy);
        }
    }
    let root = paths.root.clone();
    let written = blocking(move || ide_design::screens::ensure(&root)).await?;
    if written.is_empty() { Ok(Looked::Done) } else { look(factory, paths, memory, None).await }
}

/// After the person chose another way: its files are written.
pub async fn filled(factory: &Factory, paths: &FactoryPaths) -> IdeResult<()> {
    let desk = desk(paths);
    let mut memory = desk.work.lock().await;
    look(factory, paths, &mut memory, None).await?;
    fill(factory, paths, &mut memory).await.map(drop)
}

/// Starts the book of an active factory: from its files, or from what the project has.
pub async fn start(factory: &Factory, paths: &FactoryPaths, cancel: CancellationToken) -> IdeResult<()> {
    if !factory.is_writer().await {
        return Ok(());
    }
    // An earlier version kept the book out of the history.
    let (root, own) = (paths.root.clone(), factory.read(|s| s.delegation.own_files).await?);
    if let Err(e) = blocking(move || landing::keep_own_files(&root, own)).await {
        tracing::debug!("factory: the lines of an earlier version: {}", e.message);
    }
    let root = paths.root.clone();
    let begins = !factory.read(|s| has_book(&s.design)).await?
        && blocking(move || Ok(!root.join(FOLDER).join("book.json").exists())).await?;
    let desk = desk(paths);
    loop {
        let looked = {
            let mut memory = desk.work.lock().await;
            if let Err(e) = begin(factory, paths, &mut memory, &cancel).await {
                tracing::warn!("factory: beginning the design book: {}", e.message);
            }
            read_added(factory, paths).await?;
            look(factory, paths, &mut memory, Some(&cancel)).await?
        };
        if looked == Looked::Done {
            let mut memory = desk.work.lock().await;
            if fill(factory, paths, &mut memory).await? == Looked::Done {
                // Only now the record knows every page.
                made(factory, paths, &mut memory).await?;
                drop(memory);
                if begins && let Err(e) = foundations(Some(factory), paths, &cancel).await {
                    tracing::warn!("factory: the colours, type and spacing of the project: {}", e.message);
                }
                return Ok(());
            }
        }
        tokio::select! {
            () = cancel.cancelled() => return Ok(()),
            () = tokio::time::sleep(BUSY) => {}
        }
    }
}

/// Makes the stories that were approved without a factory, and writes which designs have a task now.
async fn made(factory: &Factory, paths: &FactoryPaths, memory: &mut Memory) -> IdeResult<()> {
    if approvals::make(factory, paths).await? { look(factory, paths, memory, None).await.map(drop) } else { Ok(()) }
}

/// Reads the project's own colours, type and spacing into the book's files, also without a factory. The
/// record takes them in like a change from Git.
pub async fn foundations(
    factory: Option<&Factory>,
    paths: &FactoryPaths,
    cancel: &CancellationToken,
) -> IdeResult<DesignFoundations> {
    if let Some(factory) = factory
        && !factory.is_writer().await
    {
        return Err(IdeError::unavailable(
            "Another OpenIDEA works on this factory now. Try again in a moment. Nothing was changed.",
        ));
    }
    let desk = desk(paths);
    let mut memory = desk.work.lock().await;
    if let Some(factory) = factory {
        look_now(factory, paths, &mut memory).await?;
    }
    fill_from_code(factory, paths, &mut memory, cancel).await
}

/// The reading itself, for files and a record that agree.
pub(super) async fn fill_from_code(
    factory: Option<&Factory>,
    paths: &FactoryPaths,
    memory: &mut Memory,
    cancel: &CancellationToken,
) -> IdeResult<DesignFoundations> {
    let (root, data, cancel) = (paths.root.clone(), paths.data.clone(), cancel.clone());
    let (filled, own) = blocking(move || {
        if is_busy(&root) {
            return Err(IdeError::unavailable(GIT_IS_BUSY));
        }
        let was = digest_at(&root, super::BOOK)?;
        let filled = ide_design::foundations::fill(&root, &root, &cancel)?;
        let is_ours = was.is_some() && was.as_deref() == load(&data).disk(super::BOOK);
        let book = if is_ours { ide_design::read(&root)?.map(|read| read.book) } else { None };
        Ok((filled, book))
    })
    .await?;
    let Some(factory) = factory else { return Ok(filled) };
    // The app wrote `book.json` itself. Taken for a change from outside, it would lead over what a person
    // chose here meanwhile.
    if let Some(book) = own {
        factory
            .record(|c| {
                c.state.design.foundations_read = book.foundations_read;
                c.state.design.foundations_left = book.foundations_left;
                Ok(())
            })
            .await?;
        let (root, data) = (paths.root.clone(), paths.data.clone());
        blocking(move || {
            let mut base = load(&data);
            let disk = digest_at(&root, super::BOOK)?;
            if let Some(same) = base.files.get_mut(super::BOOK) {
                same.disk = disk;
            }
            save(&data, &base)
        })
        .await?;
    }
    look(factory, paths, memory, None).await?;
    Ok(filled)
}

/// Brings files and record in line. Call after a change of the book. While Git is busy the change is on
/// record only, and written by a later look.
pub async fn sync(factory: &Factory, paths: &FactoryPaths) -> IdeResult<()> {
    let desk = desk(paths);
    let mut memory = desk.work.lock().await;
    read_added(factory, paths).await?;
    look(factory, paths, &mut memory, None).await.map(drop)
}

/// Something in the book's folder may have changed: looks once it has come to rest.
pub fn on_disk(running: &Arc<Running>) {
    let desk = desk(&running.paths());
    *desk.changed.lock() = Instant::now();
    if desk.waits.swap(true, Ordering::SeqCst) {
        return;
    }
    let running = running.clone();
    crate::factory::spawn(&running.runtime().clone(), async move {
        loop {
            let left = still_loud(*desk.changed.lock(), Instant::now());
            if let Some(left) = left {
                tokio::time::sleep(left).await;
                continue;
            }
            if running.is_stopped() {
                break;
            }
            let began = Instant::now();
            let looked = {
                let mut memory = desk.work.lock().await;
                let looked = look(&running.factory, &running.paths(), &mut memory, None).await;
                // One that was approved just as the factory started.
                if matches!(looked, Ok(Looked::Done))
                    && let Err(e) = made(&running.factory, &running.paths(), &mut memory).await
                {
                    tracing::warn!("factory: the approved designs: {}", e.message);
                }
                looked
            };
            match looked {
                Ok(Looked::Busy) => {
                    tokio::select! {
                        () = running.stop.cancelled() => break,
                        () = tokio::time::sleep(BUSY) => {}
                    }
                    continue;
                }
                Ok(Looked::Done) => {}
                Err(e) => tracing::warn!("factory: reading the design book: {}", e.message),
            }
            if *desk.changed.lock() <= began {
                desk.waits.store(false, Ordering::SeqCst);
                // Something may have come in between, and seen that somebody waits.
                if *desk.changed.lock() <= began || desk.waits.swap(true, Ordering::SeqCst) {
                    return;
                }
            }
        }
        desk.waits.store(false, Ordering::SeqCst);
    });
}

/// Notes styles and first drawings that no file has yet. Call it with the desk held, before the change is
/// asked of the record.
/// Answers what was noted before.
pub(super) async fn wait(factory: &Factory, paths: &FactoryPaths, put: Vec<(String, String)>) -> IdeResult<Base> {
    let (data, word) = (paths.data.clone(), factory.read(|s| s.design_local.word.clone()).await?);
    blocking(move || {
        let mut before = load(&data);
        if before.word != word {
            before = Base { word, ..Base::default() };
        }
        let mut base = before.clone();
        for (path, text) in put {
            let text = String::from_utf8(written(&path, text.as_bytes())?).unwrap_or(text);
            base.waiting.insert(path, text);
        }
        save(&data, &base)?;
        Ok(before)
    })
    .await
}

/// Writes the whole book of a record into another folder.
pub fn write_book(root: &Path, book: &DesignBook, drawings: &Drawings) -> IdeResult<()> {
    let mut state = ide_factory::State::new("", "", "web");
    state.design = book.clone();
    state.design.trouble.clear();
    let mut base = Base::default();
    let mine = Mine::of(&state, &base)?;
    flush(root, &mut base, &mine, drawings).map(drop)
}

/// The page's own styles as they are, or as they are about to be written.
pub(super) fn page_css(root: &Path, page: &ide_factory::DesignPage) -> String {
    if page.shelf == DesignShelf::Built {
        return String::new();
    }
    std::fs::read_to_string(root.join(FOLDER).join(styles_of(&page.id))).unwrap_or_default()
}

/// Files that change how every drawing looks: their names, sizes and times.
pub(super) fn shared_marks(root: &Path) -> String {
    let all = marks(root);
    let shared = all.iter().filter(|(path, _)| is_built_side(path) && !path.starts_with("built/"));
    digest(format!("{:?}", shared.collect::<Vec<_>>()))
}

/// What those files hold, whatever their times: a checkout that writes the same again changes no drawing. The list
/// of screens draws nothing.
pub(super) fn shared_contents(root: &Path) -> String {
    let all = marks(root);
    let shared = all
        .keys()
        .filter(|path| is_built_side(path) && !["built/", "screens/"].iter().any(|folder| path.starts_with(folder)));
    let held = shared.map(|path| (path, std::fs::read(root.join(FOLDER).join(path)).ok().map(digest)));
    digest(format!("{:?}", held.collect::<Vec<_>>()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_are_read_once_nothing_has_changed_for_a_while() {
        let at = Instant::now();
        let after = |ms: u64| at + Duration::from_millis(ms);
        assert_eq!(still_loud(at, at), Some(QUIET));
        assert_eq!(still_loud(at, after(150)), Some(Duration::from_millis(250)));
        assert_eq!(still_loud(at, after(400)), None);
        // It changed again while somebody waited.
        assert_eq!(still_loud(after(390), after(400)), Some(Duration::from_millis(390)));
        assert_eq!(still_loud(after(10), at), Some(QUIET), "a clock that is read late");
    }

    #[test]
    fn who_draws_waits_five_seconds_for_git() {
        let at = Instant::now();
        assert!(!is_over(at, at) && !is_over(at, at + PATIENCE));
        assert!(is_over(at, at + PATIENCE + Duration::from_millis(1)));
    }
}
