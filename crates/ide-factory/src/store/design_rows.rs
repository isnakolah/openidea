//! The design book in records before format 4: whole drawings in its rows, one task's number on its page.
//!
//! Reading one makes the book of today of it, the same one every time: the reader that changes nothing and
//! the step to format 4 answer alike. Its ids are the ones [`ide_design::old`] gives the files of that time,
//! so the two are one book when they meet. The step stores what is answered by [`raise`].

use super::parse;
use crate::design::{AS_IT_WAS, WHOLE_BOOK, second, word_from};
use crate::model::*;
use crate::state::{DesignLocal, State};
use ide_core::IdeResult;
use ide_design::{digest, free, is_id, slug, tidy};
use serde::Deserialize;
use std::collections::{BTreeSet, HashMap};
use std::path::Path;

/// Rows by their kind, each with its id.
pub(super) type Rows = HashMap<String, Vec<(String, String)>>;

const STATE: &str = "usual";

/// The rows as they were. Fields that say nothing beside the others are left out: counters, an entry's
/// open comments, a frame's revision.
#[derive(Default)]
pub(super) struct Old {
    book: OldBook,
    entries: Vec<OldEntry>,
    pages: Vec<OldPage>,
    frames: Vec<OldFrame>,
    comments: Vec<OldComment>,
    /// For the word of the factory: the same record gives the same one.
    seed: String,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct OldBook {
    present: Vec<DesignPresence>,
    /// The newest on top.
    history: Vec<BriefLine>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldEntry {
    id: String,
    kind: DesignKind,
    name: String,
    state: DesignState,
    value: Option<String>,
    frame: Option<String>,
    #[serde(default)]
    uses: Vec<String>,
    width: Option<u32>,
    /// `0`: the host has not read its file yet.
    version: u32,
    #[serde(default)]
    versions: Vec<DesignVersion>,
    path: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldPage {
    id: String,
    title: String,
    task: Option<u32>,
    choice: Option<DesignChoice>,
    #[serde(default)]
    built: Option<OldBuilt>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldBuilt {
    candidate: String,
    picture: Option<String>,
    checked: Option<String>,
    differences: Vec<String>,
    by: String,
    at_ms: f64,
    accepted: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldFrame {
    id: String,
    page: String,
    title: String,
    #[serde(default)]
    note: Option<String>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    html: String,
    holder: Option<String>,
    option: Option<String>,
    entry: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldComment {
    id: String,
    page: String,
    frame: Option<String>,
    number: u32,
    x: f64,
    y: f64,
    state: CommentState,
    messages: Vec<OldNote>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldNote {
    author: String,
    at_ms: f64,
    text: String,
}

/// Takes the old rows out of `rows`, and the book's own fields out of the project's, which can be read as
/// today's afterwards.
pub(super) fn take(path: &Path, rows: &mut Rows, project: &mut String) -> IdeResult<Old> {
    let mut old = Old { seed: blake3::hash(project.as_bytes()).to_hex().to_string(), ..Old::default() };
    macro_rules! read {
        ($kind:expr, $field:ident) => {
            for (id, text) in rows.remove($kind).unwrap_or_default() {
                old.$field.push(parse(path, &format!("{} {id}", $kind), &text)?);
            }
        };
    }
    read!("designEntry", entries);
    read!("designPage", pages);
    read!("designFrame", frames);
    read!("designComment", comments);
    let mut fields: serde_json::Map<String, serde_json::Value> = parse(path, "project", project)?;
    if let Some(book) = fields.remove("design") {
        old.book = parse(path, "design", &book.to_string())?;
    }
    fields.insert("design".into(), parse(path, "design", &super::json(&DesignBook::default())?)?);
    *project = super::json(&fields)?;
    Ok(old)
}

/// The form a drawing has in the book's files. One that can't have it keeps its own: it is told as a
/// problem of its file, and nothing of it is lost.
fn drawing(html: &str) -> String {
    let bare = html.trim_start_matches('\u{feff}');
    tidy(bare).or_else(|_| tidy(&format!("<div>{bare}</div>"))).unwrap_or_else(|_| html.to_owned())
}

fn free_page(book: &DesignBook, title: &str) -> String {
    free(&slug(title, "page"), |id| id == WHOLE_BOOK || book.pages.iter().any(|p| p.id == id))
}

/// Puts the old book into `state` as one of today, and answers the drawings its record names.
pub(super) fn raise(state: &mut State, old: Old) -> Vec<String> {
    let mut drawings = Vec::new();
    let mut book = DesignBook::default();
    let mut local = DesignLocal::default();

    let mut pages: HashMap<String, String> = HashMap::new();
    for (i, p) in old.pages.into_iter().enumerate() {
        let id = free_page(&book, &p.title);
        pages.insert(p.id, id.clone());
        let mut page = DesignPage {
            id: id.clone(),
            title: p.title,
            place: (i + 1) as f64 * 10.0,
            // A drawing from before brings its whole look.
            own_styles: true,
            choice: p.choice.map(|c| DesignChoice { at_ms: c.at_ms.map(second), ..c }),
            ..DesignPage::default()
        };
        if let Some(task) = p.task {
            if local.word.is_empty() {
                local.word = word_from(old.seed.as_bytes());
            }
            let title = state.tasks.get(&task).map_or_else(|| page.title.clone(), |t| t.card.title.clone());
            page.task = Some(DesignTask { number: None, title, factory: local.word.clone() });
            local.tasks.insert(id.clone(), task);
        }
        if let Some(b) = p.built {
            let built = DesignBuilt {
                candidate: b.candidate,
                picture: b.picture,
                checked: b.checked,
                differences: b.differences,
                frames: Vec::new(),
                by: b.by,
                at_ms: b.at_ms,
                accepted: b.accepted,
            };
            local.built.insert(id, built);
        }
        book.pages.push(page);
    }

    // A frame whose page is gone can't be shown, but its drawing can't be made again either.
    let mut frames: HashMap<String, String> = HashMap::new();
    // What a drawing's digest is in the form of the files.
    let mut tidied: HashMap<String, String> = HashMap::new();
    for f in old.frames {
        let page = match pages.get(&f.page) {
            Some(page) => page.clone(),
            None => {
                let page = lost_page(&mut book);
                pages.insert(f.page.clone(), page.clone());
                page
            }
        };
        let on_page = |name: &str| book.frames.iter().any(|b| b.page == page && b.name() == name);
        let name = free(&slug(&f.title, "frame"), on_page);
        let id = format!("{page}/{name}");
        frames.insert(f.id, id.clone());
        let now = drawing(&f.html);
        let named = digest(&now);
        let before = digest(&f.html);
        tidied.insert(before.clone(), named.clone());
        let note = AS_IT_WAS.to_owned();
        let was = DesignVersion { digest: before, at_ms: state.alive_ms, by: "Factory".into(), note };
        local.versions.insert(format!("{id}/{STATE}"), vec![was]);
        drawings.push(f.html);
        let shown = DesignFrameState {
            id: STATE.into(),
            title: "Usual".into(),
            digest: Some(named),
            bytes: u32::try_from(now.len()).unwrap_or(u32::MAX),
            ..DesignFrameState::default()
        };
        drawings.push(now);
        book.frames.push(DesignFrame {
            id,
            page,
            title: f.title,
            caption: f.note.filter(|n| !n.is_empty()),
            x: f.x,
            y: f.y,
            width: f.width,
            height: f.height,
            option: f.option,
            entry: f.entry,
            states: vec![shown],
            holder: f.holder,
            ..DesignFrame::default()
        });
    }

    let mut entries: HashMap<String, String> = HashMap::new();
    let mut taken = BTreeSet::new();
    for e in &old.entries {
        let wanted = if is_id(&e.id) { e.id.clone() } else { slug(&e.name, "entry") };
        let id = free(&wanted, |id| taken.contains(id));
        taken.insert(id.clone());
        entries.insert(e.id.clone(), id);
    }
    // An entry goes on from the drawing its frame has now, or it would look changed.
    let as_now = |v: DesignVersion| DesignVersion { digest: tidied.get(&v.digest).cloned().unwrap_or(v.digest), ..v };
    for e in old.entries {
        let id = entries[&e.id].clone();
        if e.version == 0 && e.versions.is_empty() && e.path.is_some() {
            local.adding.insert(id.clone());
        }
        drawings.extend(e.value.clone());
        book.entries.push(DesignEntry {
            id,
            kind: e.kind,
            name: e.name,
            state: e.state,
            value: e.value,
            frame: e.frame.and_then(|f| frames.get(&f).cloned()),
            uses: e.uses.into_iter().filter_map(|used| entries.get(&used).cloned()).collect(),
            width: e.width,
            path: e.path,
            captured: false,
            versions: e.versions.into_iter().map(&as_now).collect(),
        });
    }
    for f in &mut book.frames {
        f.entry = f.entry.take().and_then(|e| entries.get(&e).cloned());
    }

    for c in old.comments {
        let id = free(&format!("c-{}", &digest(&c.id)[..8]), |id| book.comments.iter().any(|b| b.id == id));
        // On the whole book it names an entry, elsewhere a frame. One whose page is gone is kept there too.
        let page = pages.get(&c.page).cloned();
        let on = if page.is_some() { &frames } else { &entries };
        let (x, y) = if page.is_some() { (c.x, c.y) } else { (0.5, 0.5) };
        let messages = c.messages.into_iter();
        book.comments.push(DesignComment {
            id,
            page: page.unwrap_or_else(|| WHOLE_BOOK.to_owned()),
            frame: c.frame.and_then(|id| on.get(&id).cloned()),
            frame_state: None,
            number: c.number,
            x,
            y,
            state: c.state,
            messages: messages.map(|m| DesignNote { by: m.author, at_ms: second(m.at_ms), text: m.text }).collect(),
        });
    }

    let present = old.book.present.into_iter().filter_map(|p| {
        let whole = p.page == WHOLE_BOOK;
        let page = if whole { p.page } else { pages.get(&p.page)?.clone() };
        let on = if whole { &entries } else { &frames };
        Some(DesignPresence { page, frame: p.frame.and_then(|f| on.get(&f).cloned()), ..p })
    });
    book.present = present.collect();
    let lines = old.book.history.into_iter().rev();
    book.history = lines.map(|l| DesignLine { at_ms: l.at_ms.unwrap_or_default(), text: l.text }).collect();
    (state.design, state.design_local) = (book, local);
    drawings
}

/// A page for the frames of one that is not there.
fn lost_page(book: &mut DesignBook) -> String {
    let title = "Frames without a page";
    let id = free_page(book, title);
    let place = (book.pages.len() + 1) as f64 * 10.0;
    let page = DesignPage { id: id.clone(), title: title.into(), place, own_styles: true, ..DesignPage::default() };
    book.pages.push(page);
    id
}
