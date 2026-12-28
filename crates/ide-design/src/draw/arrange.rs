//! Titles, groups, rows and removals: what changes on a page without a drawing changing.

use super::{new_page, next_page, page_at, screen_name, state_at};
use crate::files::{self, from_file, page_folder, state_file};
use crate::model::*;
use crate::names::{Spot, free, slug};
use ide_core::{IdeError, IdeResult};
use serde::Deserialize;
use std::path::Path;

/// What `design_page` and `openidea-design page` take. Without `page` it makes a new one.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct PageInput {
    pub page: Option<String>,
    pub title: Option<String>,
    /// The id or title of a group; one that is not there is made. Empty: none.
    pub group: Option<String>,
    /// Who wants the page's group and why, in one sentence. Empty: none.
    pub story: Option<String>,
    /// The id or title of a part of its group; one that is not there is made. Empty: none.
    pub part: Option<String>,
    pub row: Option<RowInput>,
    pub caption: Option<CaptionInput>,
    pub rename_state: Option<StateInput>,
    /// `page`, `page/frame` or `page/frame/state`
    pub remove: Option<String>,
    pub becomes: Option<BecomesInput>,
    pub entry: Option<EntryInput>,
}

/// A titled row and the frames that stand in it. Without frames the row goes.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RowInput {
    pub title: String,
    #[serde(default)]
    pub frames: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptionInput {
    pub frame: String,
    /// Empty: none.
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StateInput {
    /// `frame/state`, or the whole spot.
    pub state: String,
    pub title: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BecomesInput {
    pub frame: String,
    /// `page/frame` on Built. Empty: what it was copied from.
    pub screen: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EntryInput {
    pub frame: String,
    pub name: String,
    /// `component` or `screen`; a component when it is left out.
    #[serde(default)]
    pub kind: Option<String>,
}

/// The book with the page arranged, and the files that go.
#[derive(Clone, Debug, PartialEq)]
pub struct Arranged {
    pub book: DesignBook,
    /// `None`: the page was removed.
    pub page: Option<String>,
    pub remove: Vec<String>,
    /// What was done, as it is answered.
    pub said: String,
}

impl Arranged {
    /// Writes it to the files of the project's book.
    pub fn apply(&self, root: &Path) -> IdeResult<()> {
        if let Some(page) = &self.page {
            super::write_small(root, &files::page_files(&self.book, page)?)?;
        }
        super::write_small(root, &files::book_files(&self.book)?)?;
        for path in &self.remove {
            files::remove(root, path)?;
        }
        Ok(())
    }
}

/// Plans what `asked` says; nothing is written.
pub fn arrange(root: &Path, book: &DesignBook, asked: &PageInput) -> IdeResult<Arranged> {
    let mut work = Work { root, book: book.clone(), remove: Vec::new(), said: Vec::new() };
    if let Some(what) = &asked.remove {
        let others = PageInput { remove: None, page: None, ..asked.clone() };
        if others != PageInput::default() {
            return Err(IdeError::invalid("Remove on its own, then change what stays"));
        }
        let page = work.remove(asked.page.as_deref(), what)?;
        return Ok(work.done(page));
    }
    let title = asked.title.as_deref().map(str::trim);
    if title == Some("") {
        return Err(IdeError::invalid("The page needs a title"));
    }
    let id = match (&asked.page, title) {
        (Some(page), _) => next_page(&work.book, page)?.id.clone(),
        (None, Some(title)) => {
            let page = new_page(&work.book, title, None, false)?;
            let id = page.id.clone();
            work.said.push(format!("Made the page {id}, \"{title}\"."));
            work.book.pages.push(page);
            id
        }
        (None, None) => return Err(IdeError::invalid("Say which page, or the title of a new one")),
    };
    if let Some(title) = title.filter(|_| asked.page.is_some()) {
        work.page(&id)?.title = title.to_owned();
        work.said.push(format!("{id} is called \"{title}\"."));
    }
    if let Some(group) = &asked.group {
        work.group(&id, group.trim())?;
    }
    if let Some(story) = &asked.story {
        work.story(&id, story)?;
    }
    if let Some(part) = &asked.part {
        work.part(&id, part.trim())?;
    }
    if let Some(row) = &asked.row {
        work.row(&id, row)?;
    }
    if let Some(caption) = &asked.caption {
        let text = caption.text.trim();
        let frame = work.frame(&id, &caption.frame)?;
        frame.caption = Some(text.to_owned()).filter(|t| !t.is_empty());
        let said = format!("The caption of {} {}.", frame.id, if text.is_empty() { "is gone" } else { "is set" });
        work.said.push(said);
    }
    if let Some(rename) = &asked.rename_state {
        work.rename_state(&id, rename)?;
    }
    if let Some(becomes) = &asked.becomes {
        let screen = becomes.screen.trim();
        let screen = if screen.is_empty() { None } else { Some(screen_name(screen)?) };
        let frame = work.frame(&id, &becomes.frame)?;
        frame.becomes = screen;
        let said = format!("{} becomes {}.", frame.id, frame.screen());
        work.said.push(said);
    }
    if let Some(entry) = &asked.entry {
        work.entry(&id, entry)?;
    }
    if work.said.is_empty() {
        return Err(IdeError::invalid("Say what to change on the page"));
    }
    Ok(work.done(Some(id)))
}

struct Work<'a> {
    root: &'a Path,
    book: DesignBook,
    remove: Vec<String>,
    said: Vec<String>,
}

impl Work<'_> {
    fn done(self, page: Option<String>) -> Arranged {
        Arranged { book: self.book, page, remove: self.remove, said: self.said.join(" ") }
    }

    fn page(&mut self, id: &str) -> IdeResult<&mut DesignPage> {
        let page = self.book.pages.iter_mut().find(|p| p.id == id);
        page.ok_or_else(|| IdeError::not_found(format!("The design book has no page {id}")))
    }

    /// A frame of the page, named with or without the page.
    fn frame(&mut self, page: &str, name: &str) -> IdeResult<&mut DesignFrame> {
        let spot = spot_on(page, name)?;
        state_at(&self.book, &Spot { state: None, ..spot.clone() })?;
        let id = spot.frame_id();
        let frame = self.book.frames.iter_mut().find(|f| f.id == id);
        frame.ok_or_else(|| IdeError::not_found(format!("The design book has no frame {id}")))
    }

    fn group(&mut self, page: &str, name: &str) -> IdeResult<()> {
        let group = if name.is_empty() {
            None
        } else {
            let known = self.book.groups.iter().find(|g| g.id == name || g.title.eq_ignore_ascii_case(name));
            Some(match known {
                Some(group) => group.id.clone(),
                None => {
                    let id = free(&slug(name, "group"), |id| self.book.groups.iter().any(|g| g.id == id));
                    self.book.groups.push(DesignGroup {
                        id: id.clone(),
                        title: name.to_owned(),
                        ..DesignGroup::default()
                    });
                    id
                }
            })
        };
        let others =
            self.book.pages.iter().filter(|p| p.shelf == DesignShelf::Next && p.group == group && p.id != page);
        let place = others.map(|p| p.place).fold(0.0, f64::max) + 10.0;
        let at = self.page(page)?;
        if at.group != group {
            at.group = group;
            at.place = place;
            at.part = None;
        }
        let said = if name.is_empty() { format!("{page} is in no group.") } else { format!("{page} is in {name}.") };
        self.said.push(said);
        Ok(())
    }

    fn group_of(&mut self, page: &str) -> IdeResult<&mut DesignGroup> {
        let group = self.page(page)?.group.clone();
        let known = self.book.groups.iter_mut().find(|g| Some(&g.id) == group.as_ref());
        known.ok_or_else(|| IdeError::invalid(format!("{page} is in no group. Give it one with `group`")))
    }

    fn story(&mut self, page: &str, text: &str) -> IdeResult<()> {
        let group = self.group_of(page)?;
        group.story = one_line(text);
        let is = if group.story.is_some() { "is set" } else { "is gone" };
        let said = format!("The story of {} {is}.", group.title);
        self.said.push(said);
        Ok(())
    }

    fn part(&mut self, page: &str, name: &str) -> IdeResult<()> {
        if name.is_empty() {
            self.page(page)?.part = None;
            self.said.push(format!("{page} is in no part."));
            return Ok(());
        }
        let parts = &mut self.group_of(page)?.parts;
        let known = parts.iter().find(|p| p.id == name || p.title.eq_ignore_ascii_case(name)).map(|p| p.id.clone());
        let id = known.unwrap_or_else(|| {
            let id = free(&slug(name, "part"), |id| parts.iter().any(|p| p.id == id));
            parts.push(DesignRow { id: id.clone(), title: name.to_owned() });
            id
        });
        self.page(page)?.part = Some(id);
        self.said.push(format!("{page} is in the part \"{name}\"."));
        Ok(())
    }

    fn row(&mut self, page: &str, asked: &RowInput) -> IdeResult<()> {
        let title = asked.title.trim();
        if title.is_empty() {
            return Err(IdeError::invalid("The row needs a title"));
        }
        let rows = &self.page(page)?.rows;
        let known = rows.iter().find(|r| r.id == title || r.title.eq_ignore_ascii_case(title)).map(|r| r.id.clone());
        if asked.frames.is_empty() {
            let id = known.ok_or_else(|| IdeError::not_found(format!("{page} has no row \"{title}\"")))?;
            self.page(page)?.rows.retain(|r| r.id != id);
            for frame in self.book.frames.iter_mut().filter(|f| f.page == page && f.row.as_ref() == Some(&id)) {
                frame.row = None;
            }
            self.said.push(format!("The row \"{title}\" is gone. Its frames stay."));
            return Ok(());
        }
        let id = match known {
            Some(id) => id,
            None => {
                let id = free(&slug(title, "row"), |id| rows.iter().any(|r| r.id == id));
                self.page(page)?.rows.push(DesignRow { id: id.clone(), title: title.to_owned() });
                id
            }
        };
        for name in &asked.frames {
            self.frame(page, name)?.row = Some(id.clone());
        }
        self.said.push(format!("{} in the row \"{title}\".", asked.frames.join(", ")));
        Ok(())
    }

    fn rename_state(&mut self, page: &str, asked: &StateInput) -> IdeResult<()> {
        let title = asked.title.trim();
        if title.is_empty() {
            return Err(IdeError::invalid("The state needs a title"));
        }
        let spot = spot_on(page, &asked.state)?;
        let Some(state) = spot.state.clone() else {
            return Err(IdeError::invalid("Name the state: page/frame/state"));
        };
        state_at(&self.book, &spot)?;
        let frame = self.frame(page, &spot.frame_id())?;
        for s in frame.states.iter_mut().filter(|s| s.id == state) {
            s.title = title.to_owned();
        }
        self.said.push(format!("{spot} is called \"{title}\"."));
        Ok(())
    }

    fn entry(&mut self, page: &str, asked: &EntryInput) -> IdeResult<()> {
        let name = asked.name.trim();
        if name.is_empty() {
            return Err(IdeError::invalid("The entry needs a name"));
        }
        let kind = match asked.kind.as_deref().unwrap_or("component") {
            "component" => DesignKind::Component,
            "screen" => DesignKind::Screen,
            other => return Err(IdeError::invalid(format!("A frame draws a component or a screen, not \"{other}\""))),
        };
        let id = free(&slug(name, "entry"), |id| self.book.entries.iter().any(|e| e.id == id));
        let frame = self.frame(page, &asked.frame)?;
        frame.entry = Some(id.clone());
        let frame = frame.id.clone();
        self.said.push(format!("{frame} is the entry \"{name}\", proposed."));
        self.book.entries.push(DesignEntry {
            id,
            kind,
            name: name.to_owned(),
            state: DesignState::Proposed,
            value: None,
            frame: Some(frame),
            uses: Vec::new(),
            width: None,
            path: None,
            captured: false,
            versions: Vec::new(),
        });
        Ok(())
    }

    /// Answers the page that is still there.
    fn remove(&mut self, on: Option<&str>, what: &str) -> IdeResult<Option<String>> {
        let what = what.trim().trim_matches('/');
        if !what.contains('/') && (on.is_none() || on == Some(what)) {
            self.remove_page(what)?;
            return Ok(None);
        }
        let spot = match on {
            Some(page) => spot_on(page, what)?,
            None => what.parse()?,
        };
        next_page(&self.book, &spot.page)?;
        let (_, frame, _) = state_at(&self.book, &spot)?;
        let (id, name) = (frame.id.clone(), frame.name().to_owned());
        // The last state takes the frame with it.
        let state = spot.state.clone().filter(|_| frame.states.len() > 1);
        let gone: Vec<String> =
            frame.states.iter().map(|s| s.id.clone()).filter(|s| state.as_ref().is_none_or(|one| one == s)).collect();
        for s in &gone {
            self.remove.push(state_file(DesignShelf::Next, &spot.page, &name, s));
            self.remove.push(from_file(&spot.page, &name, s));
        }
        if state.is_some() {
            self.frame(&spot.page, &id)?.states.retain(|s| !gone.contains(&s.id));
        } else {
            self.book.frames.retain(|f| f.id != id);
            let comments = self.book.comments.iter().filter(|c| c.frame.as_ref() == Some(&id));
            let folder = page_folder(DesignShelf::Next, &spot.page);
            self.remove.extend(comments.map(|c| format!("{folder}/comments/{}.json", c.id)));
            self.book.comments.retain(|c| c.frame.as_ref() != Some(&id));
            self.unlink_entries(std::slice::from_ref(&id));
        }
        self.said.push(format!("Removed {}.", if state.is_some() { spot.to_string() } else { id }));
        Ok(Some(spot.page))
    }

    fn remove_page(&mut self, id: &str) -> IdeResult<()> {
        let page = next_page(&self.book, id)?;
        let left = DesignLeft {
            page: page.id.clone(),
            title: page.title.clone(),
            why: LeftWhy::Dropped,
            became: Vec::new(),
            task: page.task.as_ref().map(|t| t.title.clone()),
            on: today(),
        };
        // Every file of its folder that the book knows. One somebody put there stays.
        let folder = format!("{}/", page_folder(DesignShelf::Next, id));
        let known = self.known_files(id);
        let there = files::list(self.root)?.files;
        self.remove.extend(there.into_keys().filter(|path| path.starts_with(&folder) && known.contains(path)));
        let frames: Vec<String> = self.book.frames.iter().filter(|f| f.page == id).map(|f| f.id.clone()).collect();
        self.unlink_entries(&frames);
        self.said.push(format!("Removed {id}, \"{}\". Git keeps what was committed.", left.title));
        self.book.pages.retain(|p| p.id != id);
        self.book.frames.retain(|f| f.page != id);
        self.book.comments.retain(|c| c.page != id);
        self.book.left.insert(0, left);
        Ok(())
    }

    fn known_files(&self, page: &str) -> Vec<String> {
        let folder = page_folder(DesignShelf::Next, page);
        let mut out = vec![format!("{folder}/page.json"), format!("{folder}/page.css")];
        for f in self.book.frames.iter().filter(|f| f.page == page) {
            for s in &f.states {
                out.push(state_file(DesignShelf::Next, page, f.name(), &s.id));
                out.push(from_file(page, f.name(), &s.id));
            }
        }
        let comments = self.book.comments.iter().filter(|c| c.page == page);
        out.extend(comments.map(|c| format!("{folder}/comments/{}.json", c.id)));
        out
    }

    /// An entry a removed frame drew stays, without a drawing.
    fn unlink_entries(&mut self, frames: &[String]) {
        for entry in &mut self.book.entries {
            if entry.frame.as_ref().is_some_and(|f| frames.contains(f)) {
                entry.frame = None;
            }
        }
    }
}

/// A sentence without line breaks; `None` when nothing is said.
pub fn one_line(text: &str) -> Option<String> {
    Some(text.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|t| !t.is_empty())
}

/// `bar`, `bar/usual` or the whole name of something on this page.
fn spot_on(page: &str, name: &str) -> IdeResult<Spot> {
    let name = name.trim();
    let spot: Spot =
        if name.starts_with(&format!("{page}/")) { name.parse()? } else { format!("{page}/{name}").parse()? };
    Ok(spot)
}

fn today() -> String {
    jiff::Timestamp::now().to_zoned(jiff::tz::TimeZone::UTC).date().to_string()
}

/// The page of this id or title, for one who only looks.
pub(super) fn any_page<'a>(book: &'a DesignBook, name: &str) -> IdeResult<&'a DesignPage> {
    let by_title = || book.pages.iter().find(|p| p.title.eq_ignore_ascii_case(name.trim()));
    match page_at(book, name.trim()) {
        Err(e) if e.kind == ide_core::error::ErrorKind::NotFound => by_title().ok_or(e),
        found => found,
    }
}
