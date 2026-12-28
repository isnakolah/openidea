//! What the design takes in from outside: its own files, and what the project had before it.

use super::{STEP, WHOLE_BOOK, arrange, denied, free_entry, free_page, new_version, note, voice};
use crate::change::Change;
use crate::model::*;
use crate::state::State;
use ide_core::{IdeError, IdeResult};
use ide_design::{Read, digest};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// More pages than this that changed on disk at once are counted, not named.
const NAMED: usize = 3;
/// What the host itself read.
const FACTORY: &str = "Factory";
/// Said of a drawing as a record before format 4 had it. While it is the last thing said of a state,
/// nobody drew there since.
pub(crate) const AS_IT_WAS: &str = "As it was kept before";

/// A drawing that the files have in place of another one, or no longer have.
#[derive(Clone, Debug, PartialEq)]
pub struct Redrawn {
    /// `page/frame/state`
    pub spot: String,
    /// The digest of the drawing before. The host calls [`super::drew`] when it still has its content.
    pub before: String,
}

/// Brings the record in line with the book's files. Only what is in no file stays as it is: who draws and
/// is on the canvas, the history, tasks, versions and files still to be read.
pub fn take_files(change: &mut Change<'_>, read: Read) -> Vec<Redrawn> {
    let old = std::mem::replace(&mut change.state.design, read.book);
    let now = change.now_ms;
    let local = &change.state.design_local;
    let book = &mut change.state.design;
    book.present = old.present;
    book.history = old.history;

    let frames: HashMap<&str, &DesignFrame> = old.frames.iter().map(|f| (f.id.as_str(), f)).collect();
    for f in &mut book.frames {
        f.holder = frames.get(f.id.as_str()).and_then(|f| f.holder.clone());
    }
    let entries: HashMap<&str, &DesignEntry> = old.entries.iter().map(|e| (e.id.as_str(), e)).collect();
    let firsts: HashMap<&str, Option<&String>> =
        book.frames.iter().map(|f| (f.id.as_str(), f.states.first().and_then(|s| s.digest.as_ref()))).collect();
    for e in &mut book.entries {
        let Some(old) = entries.get(e.id.as_str()) else { continue };
        e.versions.clone_from(&old.versions);
        let drawn = e.frame.as_deref().and_then(|f| firsts.get(f).copied().flatten().cloned());
        if let Some(digest) = drawn.or_else(|| e.value.as_ref().map(digest)) {
            new_version(e, digest, now, FACTORY, "Changed on disk");
        }
    }
    let known: BTreeSet<String> = book.entries.iter().map(|e| e.id.clone()).collect();
    book.entries.extend(old.entries.iter().filter(|e| local.adding.contains(&e.id) && !known.contains(&e.id)).cloned());

    let mut redrawn = Vec::new();
    let mut changed: BTreeSet<&str> = BTreeSet::new();
    let there: HashMap<&str, &DesignFrame> = book.frames.iter().map(|f| (f.id.as_str(), f)).collect();
    for f in &old.frames {
        let new = there.get(f.id.as_str());
        for s in &f.states {
            let is = new.and_then(|f| f.states.iter().find(|n| n.id == s.id)).and_then(|s| s.digest.as_ref());
            if let Some(before) = s.digest.as_ref().filter(|before| is != Some(*before)) {
                redrawn.push(Redrawn { spot: format!("{}/{}", f.id, s.id), before: before.clone() });
                changed.insert(&f.page);
            }
        }
    }
    let pages: BTreeSet<&str> = old.pages.iter().map(|p| p.id.as_str()).collect();
    // What both sides changed is one thing that happened, and the host says it.
    let halves: BTreeSet<&str> = book
        .pages
        .iter()
        .filter(|p| !pages.contains(p.id.as_str()))
        .filter_map(|p| Some([p.id.as_str(), p.copy_of.as_deref()?]))
        .flatten()
        .collect();
    let mut titles: Vec<String> = Vec::new();
    for p in book.pages.iter().filter(|p| old.pages.is_empty() || !halves.contains(p.id.as_str())) {
        if changed.contains(p.id.as_str()) || !pages.contains(p.id.as_str()) {
            titles.push(p.title.clone());
        }
    }
    let lines = if old.pages.is_empty() && !titles.is_empty() {
        vec![format!("The design book was read from its files: {}", pages_of(titles.len()))]
    } else if titles.len() > NAMED {
        vec![format!("{} changed on disk", pages_of(titles.len()))]
    } else {
        titles.iter().map(|title| format!("{title} changed on disk")).collect()
    };
    arrange(book);
    for line in lines {
        note(change, line);
    }
    redrawn
}

fn pages_of(n: usize) -> String {
    if n == 1 { "1 page".into() } else { format!("{n} pages") }
}

/// [`take_files`] for the first time, when both the record and the files have a book. The files lead. What
/// only the record had is kept beside it, on pages of Coming Next titled "… (from this computer)", whose
/// ids are answered: no file has them yet. A page that was there can have gained its task and comments, so
/// the host writes the whole book after it. A drawing of a record before format 4 that the files have as
/// well is among their earlier ones already ([`AS_IT_WAS`]).
pub fn join_files(change: &mut Change<'_>, read: Read) -> Vec<String> {
    let mine = change.state.design.clone();
    take_files(change, read);
    let local = &mut change.state.design_local;
    let book = &mut change.state.design;
    for g in &mut book.groups {
        let Some(mine) = mine.groups.iter().find(|m| m.id == g.id) else { continue };
        g.story = g.story.take().or_else(|| mine.story.clone());
        let more: Vec<DesignRow> =
            mine.parts.iter().filter(|p| !g.parts.iter().any(|there| there.id == p.id)).cloned().collect();
        g.parts.extend(more);
    }
    let groups: BTreeSet<String> = book.groups.iter().map(|g| g.id.clone()).collect();
    book.groups.extend(mine.groups.iter().filter(|g| !groups.contains(&g.id)).cloned());

    let mut made = Vec::new();
    // What a page and a frame of the record are called now.
    let mut pages: BTreeMap<String, String> = BTreeMap::new();
    let mut frames: BTreeMap<String, String> = BTreeMap::new();
    for page in mine.pages.iter().filter(|p| p.shelf == DesignShelf::Next) {
        let theirs = book.pages.iter_mut().find(|p| p.id == page.id && p.shelf == DesignShelf::Next);
        let there = theirs.is_some();
        // Files of a time before the task was named in them. Another one that they name counts.
        if let Some(theirs) = theirs.filter(|p| p.task.is_none()) {
            theirs.task.clone_from(&page.task);
        }
        let untouched = |f: &DesignFrame, s: &DesignFrameState| {
            let last = local.versions.get(&format!("{}/{}", f.id, s.id)).and_then(|v| v.last());
            s.digest.is_none() || last.is_some_and(|v| v.note == AS_IT_WAS)
        };
        let same = |f: &DesignFrame| {
            let theirs = book.frames.iter().find(|t| t.id == f.id);
            theirs.is_some_and(|t| {
                let has = |s: &DesignFrameState| {
                    t.states.iter().any(|n| n.id == s.id && (n.digest == s.digest || untouched(f, s)))
                };
                f.states.iter().all(has)
            })
        };
        let extra: Vec<&DesignFrame> =
            mine.frames.iter().filter(|f| f.page == page.id && !(there && same(f))).collect();
        if there && extra.is_empty() {
            continue;
        }
        let id = free_page(book, &if there { format!("{}-mine", page.id) } else { page.id.clone() });
        for f in &extra {
            let name = format!("{id}/{}", f.name());
            frames.insert(f.id.clone(), name.clone());
            book.frames.push(DesignFrame { id: name, page: id.clone(), holder: None, ..(*f).clone() });
        }
        let last = book.pages.iter().filter(|p| p.shelf == DesignShelf::Next && p.group == page.group);
        let place = last.map(|p| p.place).fold(0.0, f64::max) + STEP;
        book.pages.push(DesignPage {
            id: id.clone(),
            title: format!("{} (from this computer)", page.title),
            place,
            copy_of: None,
            // The task and the choice stay with the page that has the name.
            task: page.task.clone().filter(|_| !there),
            choice: page.choice.clone().filter(|_| !there),
            ..page.clone()
        });
        if !there {
            pages.insert(page.id.clone(), id.clone());
        }
        made.push(id);
    }

    for e in &mine.entries {
        if book.entries.iter().all(|t| t.id != e.id) {
            let frame = e.frame.as_ref().map(|f| frames.get(f).unwrap_or(f).clone());
            let frame = frame.filter(|id| book.frames.iter().any(|f| f.id == *id));
            book.entries.push(DesignEntry { frame, ..e.clone() });
        }
    }
    let entries: BTreeSet<&String> = book.entries.iter().map(|e| &e.id).collect();
    for f in &mut book.frames {
        f.entry = f.entry.take().filter(|e| entries.contains(e));
    }
    for c in &mine.comments {
        join_comment(book, c, &pages, &frames);
    }
    arrange(book);
    let ids: BTreeSet<String> = book.comments.iter().map(|c| c.page.clone()).collect();
    ids.iter().for_each(|page| super::count(book, page));

    // What this computer knows goes by the new names.
    for (old, new) in pages.iter().filter(|(old, new)| old != new) {
        if let Some(task) = local.tasks.remove(old) {
            local.tasks.insert(new.clone(), task);
        }
        if let Some(built) = local.built.remove(old) {
            local.built.insert(new.clone(), built);
        }
        for design in local.stories.iter_mut().flat_map(|s| &mut s.designs).filter(|d| d.page == *old) {
            design.page.clone_from(new);
        }
    }
    for (old, new) in frames.iter().filter(|(old, new)| old != new) {
        let of_it = |spot: &&String| spot.rsplit_once('/').is_some_and(|(frame, _)| frame == old);
        let spots: Vec<String> = local.versions.keys().filter(of_it).cloned().collect();
        for spot in spots {
            let versions = local.versions[&spot].clone();
            local.versions.insert(format!("{new}{}", &spot[old.len()..]), versions);
        }
    }
    for id in &made {
        let title = change.state.design.pages.iter().find(|p| p.id == *id).map(|p| p.title.clone());
        note(change, format!("Kept {}", title.unwrap_or_default()));
    }
    made
}

/// Puts a comment only the record had where its frame is now, and what was said in one both have together.
fn join_comment(
    book: &mut DesignBook,
    mine: &DesignComment,
    pages: &BTreeMap<String, String>,
    frames: &BTreeMap<String, String>,
) {
    if let Some(theirs) = book.comments.iter_mut().find(|c| c.id == mine.id) {
        for m in &mine.messages {
            if !theirs.messages.contains(m) {
                theirs.messages.push(m.clone());
            }
        }
        theirs.messages.sort_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
        return;
    }
    if mine.page == WHOLE_BOOK {
        let frame = mine.frame.clone().filter(|id| book.entries.iter().any(|e| e.id == *id));
        book.comments.push(DesignComment { frame, ..mine.clone() });
        return;
    }
    let frame = mine.frame.as_ref().map(|f| frames.get(f).unwrap_or(f).clone());
    let on = frame.as_ref().and_then(|id| book.frames.iter().find(|f| f.id == *id));
    let state = mine.frame_state.clone().filter(|s| on.is_some_and(|f| f.states.iter().any(|t| t.id == *s)));
    let page = match on {
        Some(frame) => frame.page.clone(),
        None => pages.get(&mine.page).unwrap_or(&mine.page).clone(),
    };
    let frame = on.map(|f| f.id.clone());
    book.comments.push(DesignComment { page, frame, frame_state: state, ..mine.clone() });
}

// ---------------------------------------------------------------------------------------------
// The project's own files

/// What the host read from the project's files.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Gathered {
    pub entries: Vec<GatheredEntry>,
    /// What was left out and why.
    pub skipped: Vec<String>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct GatheredEntry {
    pub kind: DesignKind,
    pub name: String,
    pub value: Option<String>,
    /// Drawn on the page "Found in the project".
    pub drawing: Option<GatheredDrawing>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub path: String,
    /// Set when it answers an added file.
    pub entry: Option<String>,
}
/// A drawing the host has put in [`crate::Factory::drawings`].
#[derive(Clone, Debug, PartialEq)]
pub struct GatheredDrawing {
    pub digest: String,
    pub bytes: u32,
}

/// The page that shows what the project had on day one.
pub const FIRST_PAGE: &str = "found-in-the-project";
const FIRST_TITLE: &str = "Found in the project";

/// Names files to take into the book. The host reads them and fills the entries in, so a file
/// that can't be read says so on its entry.
pub(super) fn add(change: &mut Change<'_>, paths: Vec<String>) -> IdeResult<()> {
    if paths.is_empty() {
        return Err(IdeError::invalid("No files were given"));
    }
    let mut added = 0;
    for path in paths {
        let path = path.trim().replace('\\', "/");
        if path.is_empty() || change.state.design.entries.iter().any(|e| e.path.as_deref() == Some(&path)) {
            continue;
        }
        let kind =
            kind_of(&path).ok_or_else(|| IdeError::invalid(format!("{path} is not a design file that can be read")))?;
        let name = name_of(&path);
        let id = free_entry(&change.state.design, &name);
        change.state.design_local.adding.insert(id.clone());
        change.state.design.entries.push(DesignEntry {
            id,
            kind,
            name,
            state: DesignState::Proposed,
            value: None,
            frame: None,
            uses: Vec::new(),
            width: None,
            path: Some(path),
            captured: false,
            versions: Vec::new(),
        });
        added += 1;
    }
    if added > 0 {
        let files = if added == 1 { "1 file".to_owned() } else { format!("{added} files") };
        note(change, format!("{} added {files}", voice(&change.author())));
    }
    Ok(())
}

/// Entries whose file the host still has to read, with its path. They are in none of the book's files yet.
pub fn unread(state: &State) -> Vec<(String, String)> {
    let adding = &state.design_local.adding;
    let waits = state.design.entries.iter().filter(|e| adding.contains(&e.id));
    waits.filter_map(|e| Some((e.id.clone(), e.path.clone()?))).collect()
}

/// Takes an added entry out again whose file could not be read.
pub fn not_read(change: &mut Change<'_>, entry: &str, why: String) {
    if change.state.design_local.adding.remove(entry) {
        change.state.design.entries.retain(|e| e.id != entry);
        note(change, why);
    }
}

/// What a file is taken as; `None` for one the book can't show.
pub fn kind_of(path: &str) -> Option<DesignKind> {
    let ext = path.rsplit_once('.')?.1.to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => Some(DesignKind::Screen),
        "png" | "jpg" | "jpeg" | "webp" | "gif" => Some(DesignKind::Screen),
        "svg" => Some(DesignKind::Asset),
        // Exported tokens.
        "css" | "json" => Some(DesignKind::Colour),
        _ => None,
    }
}

/// "booking-form.html" → "Booking form".
pub fn name_of(path: &str) -> String {
    let file = path.rsplit('/').next().unwrap_or(path);
    let stem = file.rsplit_once('.').map_or(file, |(s, _)| s);
    let mut out = String::new();
    let mut before = ' ';
    for c in stem.chars() {
        if matches!(c, '-' | '_' | '.' | ' ') {
            out.push(' ');
        } else if c.is_uppercase() && before.is_lowercase() {
            out.push(' ');
            out.extend(c.to_lowercase());
        } else {
            out.push(c);
        }
        before = c;
    }
    let flat = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = flat.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

/// Puts what was read into the book. Reading the same files again changes nothing; a changed
/// file becomes a new version, and what a member drew itself is left alone.
pub fn take_in(change: &mut Change<'_>, gathered: Gathered) -> IdeResult<()> {
    let mut new = 0;
    for g in gathered.entries {
        let content = match &g.drawing {
            Some(drawing) => drawing.digest.clone(),
            None => digest(g.value.as_deref().unwrap_or(&g.path)),
        };
        let id = g.entry.clone().unwrap_or_else(|| {
            format!("read-{}", &blake3::hash(format!("{:?}\0{}\0{}", g.kind, g.path, g.name).as_bytes()).to_hex()[..12])
        });
        change.state.design_local.adding.remove(&id);
        let book = &mut change.state.design;
        let at = match book.entries.iter().position(|e| e.id == id) {
            Some(at) => at,
            None => {
                new += 1;
                book.entries.push(DesignEntry {
                    id: id.clone(),
                    kind: g.kind,
                    name: g.name.clone(),
                    state: DesignState::InUse,
                    value: None,
                    frame: None,
                    uses: Vec::new(),
                    width: None,
                    path: Some(g.path.clone()),
                    captured: false,
                    versions: Vec::new(),
                });
                book.entries.len() - 1
            }
        };
        let entry = &book.entries[at];
        let known = entry.versions.iter().any(|v| v.digest == content);
        let drawn_here = entry.versions.last().is_some_and(|v| v.by != FACTORY);
        if known || drawn_here || entry.captured {
            continue;
        }
        let mut frame_id = entry.frame.clone();
        let mut before = None;
        if let Some(drawing) = &g.drawing {
            match frame_id.as_deref().and_then(|f| book.frames.iter_mut().find(|x| x.id == f)) {
                Some(frame) => {
                    if let Some(state) = frame.states.first_mut() {
                        before = Some((format!("{}/{}", frame.id, state.id), state.digest.clone()));
                        (state.digest, state.bytes, state.problem) =
                            (Some(drawing.digest.clone()), drawing.bytes, None);
                    }
                }
                None => {
                    first_page(book)?;
                    frame_id = Some(found(book, &id, &g, drawing));
                }
            }
        }
        let entry = &mut book.entries[at];
        entry.kind = g.kind;
        entry.frame = frame_id;
        entry.value = g.value.or(entry.value.take());
        entry.width = g.width.or(entry.width);
        new_version(entry, content, change.now_ms, FACTORY, &format!("Read from {}", g.path));
        if let Some((spot, before)) = before {
            super::drew(change, &spot, before.as_deref());
        }
    }
    if new > 0 {
        let what = if new == 1 { "1 design".to_owned() } else { format!("{new} designs") };
        note(change, format!("The project's own files gave {what}"));
    }
    for line in gathered.skipped {
        note(change, line);
    }
    arrange(&mut change.state.design);
    Ok(())
}

fn first_page(book: &mut DesignBook) -> IdeResult<()> {
    match book.pages.iter().find(|p| p.id == FIRST_PAGE) {
        Some(page) if page.shelf == DesignShelf::Built => Err(denied(super::ONLY_THE_CAPTURE)),
        Some(_) => super::readable_page(book, FIRST_PAGE).map(drop),
        None => {
            let place = super::last_place(book, None);
            // What was found brings its own look.
            book.pages.push(DesignPage {
                id: FIRST_PAGE.into(),
                title: FIRST_TITLE.into(),
                place,
                own_styles: true,
                ..DesignPage::default()
            });
            Ok(())
        }
    }
}

/// Puts a drawing on the page of what was found, to the right of what is there.
fn found(book: &mut DesignBook, entry: &str, g: &GatheredEntry, drawing: &GatheredDrawing) -> String {
    let there = book.frames.iter().filter(|f| f.page == FIRST_PAGE);
    let x = there.map(|f| f.x + f.width + 40.0).fold(0.0, f64::max);
    let id = format!("{FIRST_PAGE}/{entry}");
    book.frames.push(DesignFrame {
        id: id.clone(),
        page: FIRST_PAGE.into(),
        title: g.name.clone(),
        x,
        width: f64::from(g.width.unwrap_or(375)),
        height: f64::from(g.height.unwrap_or(600)),
        entry: Some(entry.into()),
        states: vec![DesignFrameState {
            id: "usual".into(),
            title: "Usual".into(),
            digest: Some(drawing.digest.clone()),
            bytes: drawing.bytes,
            ..DesignFrameState::default()
        }],
        ..DesignFrame::default()
    });
    id
}
