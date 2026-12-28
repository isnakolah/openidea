//! What becomes of a file of the design book that the project and the record both have.
//!
//! Three things are compared: how a file was when both sides agreed ([`Base`]), what is on disk, and what
//! the record would write ([`Mine`]). Nothing here reads or writes a file. Whatever both sides changed is
//! kept twice, the project's under the name it has.

use super::BOOK;
use ide_core::{IdeError, IdeResult};
use ide_design::files::{from_file, number, page_folder};
use ide_design::{FOLDER, Read, WHOLE_BOOK, book_files, digest, free, page_files};
use ide_factory::{
    DesignBook, DesignBuiltBy, DesignComment, DesignEntry, DesignFrame, DesignFrameState, DesignKind, DesignPage,
    DesignShelf, DesignState, State,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// The longest id, less room for the end that says whose it is.
const MOST_ID: usize = 64 - 8;
const ENTRIES: [(&str, DesignKind); 6] = [
    ("entries/colours.json", DesignKind::Colour),
    ("entries/type.json", DesignKind::Type),
    ("entries/spacing.json", DesignKind::Spacing),
    ("entries/components.json", DesignKind::Component),
    ("entries/screens.json", DesignKind::Screen),
    ("entries/assets.json", DesignKind::Asset),
];

/// One file as it was when the project and the record last agreed. They are two digests because a file
/// that was written by hand says the same in another form.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Same {
    pub disk: Option<String>,
    pub mine: Option<String>,
}

/// Who fills Built, whether the book says so itself, and the command.
type Way = (DesignBuiltBy, bool, Option<String>);

fn way_of(book: &DesignBook) -> Way {
    (book.built_by, book.built_said, book.capture.clone())
}

/// `design-files.json`: what was last read and written.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct Base {
    /// The word of the record that agreed. Another record has agreed to nothing yet.
    pub word: String,
    pub files: BTreeMap<String, Same>,
    /// The entries of each file, because one file has many of them.
    pub entries: BTreeMap<String, BTreeMap<String, String>>,
    /// Who filled Built then: `book.json` changes for other reasons too.
    pub way: Option<Way>,
    /// Styles and first drawings that the app made and no file has yet. The record does not have them.
    pub waiting: BTreeMap<String, String>,
}

impl Base {
    pub fn disk(&self, path: &str) -> Option<&str> {
        self.files.get(path)?.disk.as_deref()
    }

    pub fn mine(&self, path: &str) -> Option<&str> {
        self.files.get(path)?.mine.as_deref()
    }

    /// Notes what the files are now that `mine` has taken them in. What still has to be written keeps
    /// another digest than the record's.
    pub fn settle(&mut self, read: &Read, forms: &BTreeMap<String, String>, mine: &Mine) {
        let before = std::mem::take(&mut self.files);
        for (path, disk) in &read.digests {
            let old = before.get(path).filter(|old| old.disk.as_ref() == Some(disk));
            let ours = match mine.digest(path) {
                _ if mine.follows.contains(path) => Some(disk.clone()),
                Some(ours) if ours == disk || forms.get(path).is_some_and(|form| form == ours) => Some(ours.to_owned()),
                None if mine.owns(path) => Some(disk.clone()),
                _ => old.and_then(|old| old.mine.clone()),
            };
            self.files.insert(path.clone(), Same { disk: Some(disk.clone()), mine: ours });
        }
        self.way = Some(way_of(&read.book));
        for (path, kind) in ENTRIES {
            if !mine.is_blocked(path) {
                self.entries.insert(path.into(), entries_of(&read.book, kind));
            }
        }
        self.waiting.retain(|path, text| mine.owns(path) && read.digests.get(path) != Some(&digest(text)));
    }
}

/// Every file the record would write.
#[derive(Clone, Debug, Default)]
pub(super) struct Mine {
    /// The contents of all but drawings and styles.
    pub small: BTreeMap<String, Vec<u8>>,
    pub digests: BTreeMap<String, String>,
    pub entries: BTreeMap<String, BTreeMap<String, String>>,
    pub way: Option<Way>,
    /// Files that belong to something in the record and hold what the disk says.
    follows: BTreeSet<String>,
    /// Folders of pages that can't be read: everything in them is left alone.
    unread: Vec<String>,
    trouble: Vec<String>,
    /// Files of frames that were put back, which have to be written again.
    pub back: BTreeMap<String, String>,
}

impl Mine {
    pub fn of(state: &State, base: &Base) -> IdeResult<Self> {
        let mut book = state.design.clone();
        // Their own files are still to be read.
        book.entries.retain(|e| !state.design_local.adding.contains(&e.id));
        let mut out = Self { back: state.design_local.firsts.clone(), way: Some(way_of(&book)), ..Self::default() };
        for t in std::mem::take(&mut book.trouble) {
            if let Some(path) = t.path.strip_prefix(FOLDER) {
                out.trouble.push(path.trim_start_matches('/').to_owned());
            }
        }
        let mut unread = BTreeSet::new();
        for p in &mut book.pages {
            if p.problem.take().is_some() {
                unread.insert(p.id.clone());
            }
        }
        out.small = book_files(&book)?.0;
        for page in &book.pages {
            let folder = page_folder(page.shelf, &page.id);
            let is_unread = unread.contains(&page.id);
            let mut files = page_files(&book, &page.id)?.0;
            if is_unread || page.shelf == DesignShelf::Built {
                files.retain(|path, _| is_comment(path));
            }
            out.small.extend(files);
            if is_unread {
                out.unread.push(format!("{folder}/"));
            } else if page.shelf == DesignShelf::Next {
                out.beside(styles_of(&page.id), base);
                for f in book.frames.iter().filter(|f| f.page == page.id) {
                    for s in &f.states {
                        let path = drawing_of(&page.id, f.name(), &s.id);
                        match &s.digest {
                            Some(digest) => _ = out.digests.insert(path, digest.clone()),
                            None => out.beside(path, base),
                        }
                        out.beside(from_file(&page.id, f.name(), &s.id), base);
                    }
                }
            }
        }
        out.digests.extend(out.small.iter().map(|(path, bytes)| (path.clone(), digest(bytes))));
        out.entries = ENTRIES.iter().map(|(path, kind)| ((*path).to_owned(), entries_of(&book, *kind))).collect();
        Ok(out)
    }

    /// A file that only the disk has whole: it is as it was, unless a new one waits.
    fn beside(&mut self, path: String, base: &Base) {
        if let Some(text) = base.waiting.get(&path) {
            self.digests.insert(path, digest(text));
            return;
        }
        if let Some(digest) = base.mine(&path).or_else(|| self.back.get(&path).map(String::as_str)) {
            let digest = digest.to_owned();
            self.digests.insert(path.clone(), digest);
        }
        self.follows.insert(path);
    }

    pub fn digest(&self, path: &str) -> Option<&str> {
        self.digests.get(path).map(String::as_str)
    }

    pub fn owns(&self, path: &str) -> bool {
        self.digests.contains_key(path)
            || self.follows.contains(path)
            || self.unread.iter().any(|folder| path.starts_with(folder.as_str()))
    }

    /// Whether the file could not be read. Nothing is written over it.
    pub fn is_blocked(&self, path: &str) -> bool {
        let covers = |t: &String| {
            t.is_empty() || path.strip_prefix(t.as_str()).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        self.trouble.iter().any(covers)
    }

    /// The files that are to be written or removed.
    pub fn pending(&self, base: &Base) -> Vec<String> {
        let all: BTreeSet<&String> = self.digests.keys().chain(base.files.keys()).collect();
        let changed = all.into_iter().filter(|path| self.digest(path) != base.mine(path));
        let ours = changed.filter(|path| self.digest(path).is_some() || !self.owns(path));
        ours.filter(|path| !self.is_blocked(path)).cloned().collect()
    }
}

/// The drawing of a state on Coming Next.
pub(super) fn drawing_of(page: &str, frame: &str, state: &str) -> String {
    format!("next/{page}/{frame}.{state}.html")
}

pub(super) fn styles_of(page: &str) -> String {
    format!("next/{page}/page.css")
}

fn json_of(page: &str) -> String {
    format!("next/{page}/page.json")
}

/// Comments stand beside a page on both shelves. Everyone writes them, also on what the capture made.
pub(crate) fn is_comment(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    matches!(parts[..], ["comments", _] | ["built" | "next", _, "comments", _])
}

fn entry_digest(e: &DesignEntry) -> String {
    digest(serde_json::to_vec(&DesignEntry { versions: Vec::new(), ..e.clone() }).unwrap_or_default())
}

fn entries_of(book: &DesignBook, kind: DesignKind) -> BTreeMap<String, String> {
    book.entries.iter().filter(|e| e.kind == kind).map(|e| (e.id.clone(), entry_digest(e))).collect()
}

fn mine_id(id: &str, taken: impl Fn(&str) -> bool) -> String {
    let short: String = id.chars().take(MOST_ID).collect();
    free(&format!("{}-mine", short.trim_end_matches('-')), taken)
}

fn from_the_app(title: &str) -> String {
    format!("{title} (from the app)")
}

fn state_of<'a>(frames: &'a [DesignFrame], frame: &str, state: &str) -> Option<&'a DesignFrameState> {
    frames.iter().find(|f| f.id == frame)?.states.iter().find(|s| s.id == state)
}

/// Gives `to` the drawing of `of`.
fn show(to: &mut DesignFrameState, of: &DesignFrameState) {
    (to.digest, to.bytes, to.problem, to.moved_on) = (of.digest.clone(), of.bytes, of.problem.clone(), of.moved_on);
}

/// Puts a state back that the other side no longer has, with its frame when that is gone too.
fn put_back(list: &mut Vec<DesignFrame>, frame: &DesignFrame, state: &DesignFrameState) {
    match list.iter_mut().find(|f| f.id == frame.id) {
        Some(f) => f.states.push(state.clone()),
        None => list.push(DesignFrame { states: vec![state.clone()], ..frame.clone() }),
    }
}

/// What the files say with what the app changed in the record, and what the person should hear.
/// `forms` has the digest of each changed file as the app would write it; `content` finds a kept text.
pub(super) fn merge(
    state: &State,
    base: &mut Base,
    read: &Read,
    forms: &BTreeMap<String, String>,
    content: &dyn Fn(&str) -> Option<String>,
) -> IdeResult<(DesignBook, Vec<String>)> {
    let mine = Mine::of(state, base)?;
    let out = read.book.clone();
    let (lines, moved) = (Vec::new(), BTreeMap::new());
    let mut work = Merge { state, mine, base, read, forms, content, out, lines, moved };
    work.groups();
    work.entries();
    work.pages()?;
    work.left();
    work.comments();
    Ok((work.out, work.lines))
}

struct Merge<'a> {
    state: &'a State,
    mine: Mine,
    base: &'a mut Base,
    read: &'a Read,
    forms: &'a BTreeMap<String, String>,
    content: &'a dyn Fn(&str) -> Option<String>,
    out: DesignBook,
    lines: Vec<String>,
    /// The copy that was made of a page.
    moved: BTreeMap<String, String>,
}

impl Merge<'_> {
    fn here(&self, path: &str) -> bool {
        self.mine.digest(path) != self.base.mine(path)
    }

    fn on_disk(&self, path: &str) -> Option<&str> {
        self.read.digests.get(path).map(String::as_str)
    }

    fn there(&self, path: &str) -> bool {
        self.on_disk(path) != self.base.disk(path)
    }

    fn is_alike(&self, path: &str) -> bool {
        match (self.mine.digest(path), self.on_disk(path)) {
            (None, None) => true,
            (Some(mine), Some(disk)) => mine == disk || self.forms.get(path).is_some_and(|form| form == mine),
            _ => false,
        }
    }

    /// Both changed it, each in its own way.
    fn is_split(&self, path: &str) -> bool {
        self.here(path) && self.there(path) && !self.is_alike(path)
    }

    fn any_in(&self, folder: &str, changed: impl Fn(&str) -> bool) -> bool {
        let all = self.read.digests.keys().chain(self.base.files.keys()).chain(self.mine.digests.keys());
        all.filter(|path| path.starts_with(folder)).any(|path| changed(path))
    }

    fn has_page(&self, id: &str) -> bool {
        self.out.pages.iter().any(|p| p.id == id)
    }

    /// The text of a file as this side knows it.
    fn text(&self, path: &str) -> Option<String> {
        self.base.waiting.get(path).cloned().or_else(|| (self.content)(self.base.mine(path)?))
    }

    /// Lets a file that went from the disk be written again.
    fn write_again(&mut self, path: String) {
        if self.on_disk(&path).is_none()
            && let Some(text) = self.text(&path)
        {
            self.base.waiting.insert(path, text);
        }
    }

    /// The fields of a file nobody here knows, from the side whose file it is.
    fn take_unknown(&mut self, path: &str) {
        let of_it = format!("{path}#");
        self.out.unknown.retain(|place, _| !place.starts_with(&of_it));
        let ours = self.state.design.unknown.iter().filter(|(place, _)| place.starts_with(&of_it));
        self.out.unknown.extend(ours.map(|(place, fields)| (place.clone(), fields.clone())));
    }

    fn groups(&mut self) {
        if !self.here(BOOK) {
            return;
        }
        let ours = &self.state.design.groups;
        if !self.there(BOOK) {
            let book = &self.state.design;
            (self.out.built_by, self.out.built_said) = (book.built_by, book.built_said);
            self.out.capture.clone_from(&book.capture);
            self.out.samples.clone_from(&book.samples);
            self.out.foundations_read = book.foundations_read;
            self.out.foundations_left.clone_from(&book.foundations_left);
            self.out.groups.clone_from(ours);
        } else if !self.is_alike(BOOK) {
            let new: Vec<_> = ours.iter().filter(|g| self.out.groups.iter().all(|t| t.id != g.id)).cloned().collect();
            self.out.groups.extend(new);
            // The files lead here too. What only one side has of a group stays.
            for g in &mut self.out.groups {
                let Some(mine) = ours.iter().find(|m| m.id == g.id) else { continue };
                g.story = g.story.take().or_else(|| mine.story.clone());
                let more = mine.parts.iter().filter(|p| g.parts.iter().all(|t| t.id != p.id)).cloned();
                let more: Vec<_> = more.collect();
                g.parts.extend(more);
            }
            // Who fills Built is one choice, and the files lead when they made it. A capture changes the file
            // without choosing. What is accepted as made up adds up.
            let (mine, file) = (Some(way_of(&self.state.design)), Some(way_of(&self.out)));
            if mine != self.base.way
                && (file == self.base.way || (self.state.design.built_said && !self.out.built_said))
            {
                (self.out.built_by, self.out.built_said) = (self.state.design.built_by, self.state.design.built_said);
                self.out.capture.clone_from(&self.state.design.capture);
            }
            for sample in &self.state.design.samples {
                if !self.out.samples.iter().any(|s| s.eq_ignore_ascii_case(sample)) {
                    self.out.samples.push(sample.clone());
                }
            }
        }
    }

    fn entries(&mut self) {
        for (path, kind) in ENTRIES {
            let adding = &self.state.design_local.adding;
            let ours = self.state.design.entries.iter().filter(|e| e.kind == kind && !adding.contains(&e.id));
            let ours: Vec<DesignEntry> = ours.cloned().collect();
            let in_path = format!("{FOLDER}/{path}");
            if self.out.trouble.iter().any(|t| t.path == in_path) {
                // It holds more than is known here, so what is known stays until it can be read again.
                self.out.entries.extend(ours);
                continue;
            }
            if !self.here(path) || self.is_alike(path) {
                continue;
            }
            if !self.there(path) {
                self.out.entries.retain(|e| e.kind != kind);
                self.out.entries.extend(ours);
                self.take_unknown(path);
                continue;
            }
            let before = self.base.entries.get(path).cloned().unwrap_or_default();
            for e in &ours {
                let now = entry_digest(e);
                if before.get(&e.id) == Some(&now) {
                    continue;
                }
                match self.out.entries.iter().position(|t| t.id == e.id) {
                    None => self.out.entries.push(e.clone()),
                    Some(at) if before.get(&e.id) == Some(&entry_digest(&self.out.entries[at])) => {
                        self.out.entries[at] = e.clone();
                    }
                    Some(at) if entry_digest(&self.out.entries[at]) == now => {}
                    Some(_) => {
                        let id = mine_id(&e.id, |id| self.out.entries.iter().any(|t| t.id == id));
                        self.lines.push(format!("{} was changed here and on disk. Both are kept.", e.name));
                        self.out.entries.push(DesignEntry {
                            id,
                            name: from_the_app(&e.name),
                            state: DesignState::Proposed,
                            captured: false,
                            ..e.clone()
                        });
                    }
                }
            }
            // Taken out here, and not touched there.
            let gone: BTreeSet<&String> = before.keys().filter(|id| ours.iter().all(|e| e.id != **id)).collect();
            let same = |e: &DesignEntry| before.get(&e.id) == Some(&entry_digest(e));
            self.out.entries.retain(|e| e.kind != kind || !gone.contains(&e.id) || !same(e));
        }
    }

    fn pages(&mut self) -> IdeResult<()> {
        let next = |p: &&DesignPage| p.shelf == DesignShelf::Next;
        let ours: Vec<DesignPage> = self.state.design.pages.iter().filter(next).cloned().collect();
        let theirs: Vec<(String, String)> =
            self.read.book.pages.iter().filter(next).map(|p| (p.id.clone(), p.title.clone())).collect();
        for (id, title) in &theirs {
            if ours.iter().any(|p| p.id == *id) || self.base.mine(&json_of(id)).is_none() {
                continue;
            }
            // A file that is none of the book's stays where it is, and keeps no page.
            let is_ours = |path: &str| [".json", ".css", ".html"].iter().any(|end| path.ends_with(end));
            if self.any_in(&format!("next/{id}/"), |path| is_ours(path) && self.there(path)) {
                self.lines.push(format!("“{title}” was removed here and changed on disk. It is kept."));
            } else {
                self.out.pages.retain(|p| p.id != *id);
                self.out.frames.retain(|f| f.page != *id);
                self.out.comments.retain(|c| c.page != *id);
            }
        }
        for page in &ours {
            if page.problem.is_some() {
                continue;
            }
            if theirs.iter().any(|(id, _)| *id == page.id) {
                self.both(page)?;
                continue;
            }
            if self.base.mine(&json_of(&page.id)).is_some() {
                if !self.any_in(&format!("next/{}/", page.id), |path| self.here(path)) {
                    continue;
                }
                self.lines.push(format!("“{}” was removed on disk and changed here. It is kept.", page.title));
            }
            if self.has_page(&page.id) {
                // The capture has a screen of that name.
                self.copy(page, None);
            } else {
                self.keep(page);
            }
        }
        Ok(())
    }

    fn frames_here(&self, page: &str) -> Vec<DesignFrame> {
        self.state.design.frames.iter().filter(|f| f.page == page).cloned().collect()
    }

    /// Takes a page as the record has it.
    fn keep(&mut self, page: &DesignPage) {
        let frames = self.frames_here(&page.id);
        self.write_again(styles_of(&page.id));
        for f in &frames {
            f.states.iter().for_each(|s| self.write_again(from_file(&page.id, f.name(), &s.id)));
        }
        self.out.pages.push(page.clone());
        self.out.frames.extend(frames);
        self.take_unknown(&json_of(&page.id));
    }

    /// Puts what the record has of a page beside the one on disk.
    fn copy(&mut self, page: &DesignPage, of: Option<&str>) {
        let taken = |id: &str| id == WHOLE_BOOK || self.has_page(id) || self.out.left.iter().any(|l| l.page == id);
        let taken = |id: &str| taken(id) || self.state.design.pages.iter().any(|p| p.id == id);
        let id = mine_id(&page.id, taken);
        let mut frames = self.frames_here(&page.id);
        for f in &mut frames {
            let name = f.name().to_owned();
            for s in f.states.iter_mut().filter(|s| s.from.is_some()) {
                match self.text(&from_file(&page.id, &name, &s.id)) {
                    Some(text) => {
                        self.base.waiting.insert(from_file(&id, &name, &s.id), text);
                    }
                    None => s.from = None,
                }
            }
            (f.id, f.page, f.holder, f.entry) = (format!("{id}/{name}"), id.clone(), None, None);
        }
        if let Some(css) = self.text(&styles_of(&page.id)) {
            self.base.waiting.insert(styles_of(&id), css);
        }
        // The other side has the name, and its files.
        let folder = format!("next/{}/", page.id);
        self.base.waiting.retain(|path, _| !path.starts_with(&folder));
        self.out.frames.extend(frames);
        self.out.pages.push(DesignPage {
            id: id.clone(),
            title: from_the_app(&page.title),
            place: page.place + 1.0,
            task: None,
            copy_of: of.map(str::to_owned),
            ..page.clone()
        });
        self.moved.insert(page.id.clone(), id);
    }

    fn both(&mut self, page: &DesignPage) -> IdeResult<()> {
        let (json, folder) = (json_of(&page.id), format!("next/{}/", page.id));
        let missing = || IdeError::internal("a page of the design book is gone");
        let at = self.out.pages.iter().position(|p| p.id == page.id).ok_or_else(missing)?;
        let is_unread = self.out.pages[at].problem.is_some();
        let changed_here = || self.any_in(&folder, |path| !is_comment(path) && self.here(path));
        if self.is_split(&json) || self.is_split(&styles_of(&page.id)) || is_unread && changed_here() {
            self.lines.push(format!("“{}” was changed here and on disk. Both are kept.", page.title));
            self.copy(page, Some(&page.id));
            let there = &mut self.out.pages[at];
            // The task goes by the page's name.
            if !is_unread && there.task.is_none() {
                there.task.clone_from(&page.task);
            }
        } else if !is_unread {
            let of_mine = self.here(&json) && !self.there(&json);
            let frames = self.frames(page, of_mine);
            if of_mine {
                self.out.pages[at] = page.clone();
                self.take_unknown(&json);
            }
            self.out.frames.retain(|f| f.page != page.id);
            self.out.frames.extend(frames);
        }
        Ok(())
    }

    /// The frames of a page, each state with the drawing it has now. `of_mine`: only the record changed what
    /// frames and states there are.
    fn frames(&mut self, page: &DesignPage, of_mine: bool) -> Vec<DesignFrame> {
        let ours = self.frames_here(&page.id);
        let theirs: Vec<DesignFrame> = self.out.frames.iter().filter(|f| f.page == page.id).cloned().collect();
        let mut list = if of_mine { ours.clone() } else { theirs.clone() };
        for f in &mut list {
            let name = f.name().to_owned();
            let both = ours.iter().chain(&theirs).filter(|o| o.id == f.id).flat_map(|o| &o.states);
            let mut taken: BTreeSet<String> = both.map(|s| s.id.clone()).collect();
            for mut s in std::mem::take(&mut f.states) {
                let path = drawing_of(&page.id, &name, &s.id);
                let (our, their) = (state_of(&ours, &f.id, &s.id), state_of(&theirs, &f.id, &s.id));
                let drawn = self.here(&path) && our.is_some_and(|o| o.digest.is_some());
                let is_there = self.on_disk(&path).is_some();
                let is_split = drawn && is_there && self.is_split(&path);
                match (our, their) {
                    (_, Some(their)) if !drawn || is_split => {
                        show(&mut s, their);
                        // The file never was there: why is only known here.
                        if let Some(our) = our.filter(|o| !is_there && o.digest.is_none() && o.problem.is_some()) {
                            (s.bytes, s.problem) = (our.bytes, our.problem.clone());
                        }
                    }
                    (Some(our), _) => show(&mut s, our),
                    (None, _) => {}
                }
                let beside = our.filter(|_| is_split).map(|our| {
                    let id = mine_id(&our.id, |id| taken.contains(id));
                    taken.insert(id.clone());
                    let mut beside = DesignFrameState { id, title: from_the_app(&our.title), ..our.clone() };
                    let first = our.from.as_ref().and_then(|_| self.text(&from_file(&page.id, &name, &our.id)));
                    match first {
                        Some(first) => {
                            self.base.waiting.insert(from_file(&page.id, &name, &beside.id), first);
                        }
                        None => beside.from = None,
                    }
                    self.lines
                        .push(format!("“{}”, {}, was changed here and on disk. Both are kept.", f.title, our.title));
                    beside
                });
                f.states.push(s);
                f.states.extend(beside);
            }
        }
        // Redrawn on one side while the other took it away.
        for f in if of_mine { &theirs } else { &ours } {
            for s in &f.states {
                let path = drawing_of(&page.id, f.name(), &s.id);
                let is_new = if of_mine {
                    self.base.mine(&path).is_some() && self.there(&path) && s.digest.is_some()
                } else {
                    self.here(&path) && s.digest.is_some()
                };
                if is_new && state_of(&list, &f.id, &s.id).is_none() {
                    self.write_again(from_file(&page.id, f.name(), &s.id));
                    self.lines.push(format!("“{}”, {}, was drawn again and removed. It is kept.", f.title, s.title));
                    put_back(&mut list, f, s);
                }
            }
        }
        let first = format!("next/{}/from/", page.id);
        let theirs: Vec<String> = self.base.waiting.keys().filter(|p| p.starts_with(&first)).cloned().collect();
        for path in &theirs {
            if self.there(path) && self.on_disk(path).is_some() {
                self.base.waiting.remove(path);
            }
        }
        list
    }

    fn left(&mut self) {
        for l in &self.state.design.left {
            let is_new = self.here(&format!("left/{}.json", l.page));
            if is_new && !self.has_page(&l.page) && self.out.left.iter().all(|t| t.page != l.page) {
                self.out.left.push(l.clone());
            }
        }
        self.out.left.sort_by(|a, b| b.on.cmp(&a.on).then_with(|| a.page.cmp(&b.page)));
    }

    fn comments(&mut self) {
        for c in &self.state.design.comments {
            let shelf = self.state.design.pages.iter().find(|p| p.id == c.page).map(|p| p.shelf);
            let path = match shelf {
                Some(shelf) => format!("{}/comments/{}.json", page_folder(shelf, &c.page), c.id),
                None => format!("comments/{}.json", c.id),
            };
            if !self.here(&path) {
                continue;
            }
            let is_split = self.is_split(&path);
            if let Some(there) = self.out.comments.iter_mut().find(|t| t.id == c.id) {
                if is_split {
                    join(there, c);
                } else {
                    there.clone_from(c);
                }
                continue;
            }
            let mut c = c.clone();
            if self.on_disk(&path).is_some() {
                // The file is there and can't be read.
                c.id = mine_id(&c.id, |id| self.out.comments.iter().any(|t| t.id == id));
            }
            if self.settle(&mut c) {
                self.out.comments.push(c);
            }
        }
        let mut pages: BTreeMap<String, Vec<DesignComment>> = BTreeMap::new();
        for c in std::mem::take(&mut self.out.comments) {
            pages.entry(c.page.clone()).or_default().push(c);
        }
        for mut comments in pages.into_values() {
            number(&mut comments);
            self.out.comments.extend(comments);
        }
    }

    /// Finds the place of a comment only the record has. `false`: what it was about is gone.
    fn settle(&self, c: &mut DesignComment) -> bool {
        if c.page == WHOLE_BOOK {
            return true;
        }
        let has = |id: &str| self.out.frames.iter().any(|f| f.id == id);
        if self.has_page(&c.page) && c.frame.as_deref().is_none_or(has) {
            return true;
        }
        if let Some(copy) = self.moved.get(&c.page) {
            let there = c.frame.as_ref().and_then(|f| f.split_once('/')).map(|(_, name)| format!("{copy}/{name}"));
            if there.as_deref().is_some_and(has) {
                (c.page, c.frame) = (copy.clone(), there);
                return true;
            }
        }
        (c.frame, c.frame_state) = (None, None);
        self.has_page(&c.page)
    }
}

/// What both sides said, by time.
fn join(there: &mut DesignComment, here: &DesignComment) {
    for m in &here.messages {
        if !there.messages.contains(m) {
            there.messages.push(m.clone());
        }
    }
    there.messages.sort_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
}
