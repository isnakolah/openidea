//! Brings a book of format 1 over, once.
//!
//! It was one `book.json` with whole documents in `frames/` and every earlier content in `versions/`.
//! All of it goes to Coming Next: each frame gets one state and each page its own styles. The old files
//! are deleted only when the new ones are written and were read back.
//!
//! One drawing never keeps the others out. What is too large or no drawing at all comes over as it is, so
//! nothing of it is lost: the book shows the rest, and its state and [`mod@crate::check`] say what to do.

use crate::files::{self, BOOK, Read, state_file};
use crate::model::*;
use crate::names::{free, is_id, slug};
use crate::{FOLDER, WHOLE_BOOK, digest, saved};
use base64::Engine as _;
use dom_query::Document;
use ide_core::{IdeError, IdeResult};
use regex::{Captures, Regex};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::sync::LazyLock;

/// The one state a frame of format 1 has.
const STATE: &str = "usual";
/// Pictures inside a document count here and not in the drawing it becomes.
const MOST_OLD_DRAWING: usize = 2 << 20;

#[derive(Deserialize)]
struct Format {
    format: u32,
}

#[derive(Deserialize)]
struct Old {
    book: OldBook,
}

#[derive(Deserialize)]
struct OldBook {
    #[serde(default)]
    entries: Vec<OldEntry>,
    #[serde(default)]
    pages: Vec<OldPage>,
    #[serde(default)]
    frames: Vec<OldFrame>,
    #[serde(default)]
    comments: Vec<OldComment>,
}

#[derive(Deserialize)]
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
    path: Option<String>,
}

#[derive(Deserialize)]
struct OldPage {
    id: String,
    title: String,
    choice: Option<OldChoice>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldChoice {
    question: String,
    options: Vec<ChoiceOption>,
    chosen: Option<String>,
    by: Option<String>,
    mix: Option<String>,
    at_ms: Option<f64>,
}

#[derive(Deserialize)]
struct OldFrame {
    id: String,
    page: String,
    title: String,
    note: Option<String>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    option: Option<String>,
    entry: Option<String>,
}

#[derive(Deserialize)]
struct OldComment {
    id: String,
    page: String,
    frame: Option<String>,
    x: f64,
    y: f64,
    state: CommentState,
    messages: Vec<OldMessage>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldMessage {
    author: String,
    text: String,
    at_ms: f64,
}

/// A book of format 1 in the new form, not written yet.
#[derive(Clone, Debug, PartialEq)]
pub struct Brought {
    /// Its states have no digest: the drawings are beside it.
    pub book: DesignBook,
    /// Drawings and pictures by their path in the book. A drawing that has no written form is as it was;
    /// one whose old file is missing is not here.
    pub files: BTreeMap<String, Vec<u8>>,
    /// Files that are there and could not be read: they must stay where they are.
    pub unread: Vec<String>,
}

/// The project's book when it has format 1, else `None`.
pub fn read(root: &Path) -> IdeResult<Option<Brought>> {
    let refused = |path: &str, why: String| IdeError::invalid(format!("{FOLDER}/{path}: {why}"));
    if !files::list(root)?.files.contains_key(BOOK) {
        return Ok(None);
    }
    let folder = root.join(FOLDER);
    let bytes = std::fs::read(folder.join(BOOK)).map_err(files::io(&folder.join(BOOK)))?;
    let Format { format } = saved::parse(&bytes).map_err(|why| refused(BOOK, why))?;
    if format != 1 {
        return Ok(None);
    }
    let old = saved::parse::<Old>(&bytes).map_err(|why| refused(BOOK, why))?.book;
    let mut unread = Vec::new();
    let drawing = |id: &str| {
        let file = format!("frames/{}", old_file(id));
        let path = folder.join(&file);
        if !std::fs::symlink_metadata(&path).is_ok_and(|m| m.is_file()) {
            return None;
        }
        let bytes = std::fs::read(&path);
        if bytes.is_err() {
            unread.push(file);
        }
        bytes.ok()
    };
    let mut brought = bring_over(old, drawing);
    brought.unread = unread;
    Ok(Some(brought))
}

/// A whole document as a drawing of the book. One that is no text, or too large to be looked at, stays as
/// it is.
fn drawing_of(bytes: Vec<u8>, pictures: &mut Pictures) -> Vec<u8> {
    if bytes.len() > MOST_OLD_DRAWING {
        return bytes;
    }
    match String::from_utf8(bytes) {
        Ok(html) => still(&html, pictures).into_bytes(),
        Err(e) => e.into_bytes(),
    }
}

/// The file format 1 kept a frame's drawing in. Any id was allowed, so others go by their digest.
fn old_file(id: &str) -> String {
    let plain = !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if plain { format!("{id}.html") } else { format!("{}.html", digest(id)) }
}

/// Writes the project's format 1 book in the new form; `None` when it has none of format 1. When
/// anything goes wrong the old book is still there.
pub fn bring(root: &Path) -> IdeResult<Option<Read>> {
    let Some(brought) = read(root)? else { return Ok(None) };
    let folder = root.join(FOLDER);
    let before = std::fs::read(folder.join(BOOK)).map_err(files::io(&folder.join(BOOK)))?;
    for (path, bytes) in &brought.files {
        if files::put(root, path, bytes).is_err() {
            files::put_as_it_is(root, path, bytes)?;
        }
    }
    for page in &brought.book.pages {
        for (path, bytes) in files::page_files(&brought.book, &page.id)?.0 {
            files::put(root, &path, &bytes)?;
        }
    }
    let mut shared = files::book_files(&brought.book)?.0;
    let first = shared.remove(BOOK).unwrap_or_default();
    for (path, bytes) in shared {
        files::put(root, &path, &bytes)?;
    }
    // Last, because it says which form the others have.
    files::put(root, BOOK, &first)?;
    match files::read(root).and_then(|read| whole(read, &brought)) {
        Ok(read) => {
            // A drawing that could not be read has nothing in the new book yet.
            let done = if brought.unread.is_empty() { &["frames", "versions"][..] } else { &["versions"][..] };
            for old in done {
                let old = folder.join(old);
                if std::fs::symlink_metadata(&old).is_ok_and(|m| m.is_dir()) {
                    std::fs::remove_dir_all(&old).map_err(files::io(&old))?;
                }
            }
            // What was deleted is no longer among the files.
            files::reread(root, &read, &BTreeSet::new()).map(Some)
        }
        Err(e) => {
            ide_vfs::write_atomic(&folder.join(BOOK), &before)?;
            Err(e)
        }
    }
}

/// The book as read back, when all of it is there.
fn whole(read: Option<Read>, brought: &Brought) -> IdeResult<Read> {
    let read = read.ok_or_else(|| IdeError::internal("The design book was not written"))?;
    let book = &read.book;
    // A file that stays because it could not be read is told by the book itself.
    let stays = |path: &str| brought.unread.iter().any(|file| path == format!("{FOLDER}/{file}"));
    if let Some(t) = book.trouble.iter().find(|t| !stays(&t.path)) {
        return Err(IdeError::internal(format!("The design book could not be brought over. {}: {}", t.path, t.text)));
    }
    let counts = |b: &DesignBook| (b.pages.len(), b.frames.len(), b.entries.len(), b.comments.len());
    let missing = brought.files.keys().find(|path| !read.digests.contains_key(*path));
    if missing.is_some() || counts(book) != counts(&brought.book) {
        let what = missing.map_or("Something is missing", String::as_str);
        return Err(IdeError::internal(format!("The design book could not be brought over: {what}")));
    }
    Ok(read)
}

fn bring_over(old: OldBook, mut drawing: impl FnMut(&str) -> Option<Vec<u8>>) -> Brought {
    let mut book = DesignBook::default();
    let mut files = BTreeMap::new();

    let mut pages: HashMap<String, String> = HashMap::new();
    let add_page = |book: &mut DesignBook, title: &str, choice: Option<DesignChoice>| {
        let id = free(&slug(title, "page"), |id| id == WHOLE_BOOK || book.pages.iter().any(|p| p.id == id));
        book.pages.push(DesignPage {
            id: id.clone(),
            title: title.to_owned(),
            place: (book.pages.len() as f64 + 1.0) * 10.0,
            own_styles: true,
            choice,
            ..DesignPage::default()
        });
        id
    };
    for p in old.pages {
        let choice = p.choice.map(|c| DesignChoice {
            question: c.question,
            options: c.options,
            state: if c.chosen.is_some() { ChoiceState::Chosen } else { ChoiceState::Open },
            chosen: c.chosen,
            by: c.by,
            note: None,
            mix: c.mix,
            at_ms: c.at_ms,
        });
        let id = add_page(&mut book, &p.title, choice);
        pages.insert(p.id, id);
    }

    // Entries and frames name each other, so the entries' new ids come first.
    let mut entries: HashMap<String, String> = HashMap::new();
    let mut taken = BTreeSet::new();
    for e in &old.entries {
        let id = free(&if is_id(&e.id) { e.id.clone() } else { slug(&e.name, "entry") }, |id| taken.contains(id));
        taken.insert(id.clone());
        entries.insert(e.id.clone(), id);
    }

    let mut frames: HashMap<String, String> = HashMap::new();
    for f in old.frames {
        let page = match pages.get(&f.page) {
            Some(page) => page.clone(),
            None => {
                let id = add_page(&mut book, "Frames without a page", None);
                pages.insert(f.page.clone(), id.clone());
                id
            }
        };
        let taken = |id: &str| book.frames.iter().any(|b| b.page == page && b.name() == id);
        let name = free(&slug(&f.title, "frame"), taken);
        if let Some(bytes) = drawing(&f.id) {
            let html = drawing_of(bytes, &mut files);
            files.insert(state_file(DesignShelf::Next, &page, &name, STATE), html);
        }
        let id = format!("{page}/{name}");
        frames.insert(f.id, id.clone());
        book.frames.push(DesignFrame {
            id,
            page,
            title: f.title,
            caption: f.note,
            x: f.x,
            y: f.y,
            width: f.width,
            height: f.height,
            option: f.option,
            entry: f.entry.and_then(|e| entries.get(&e).cloned()),
            states: vec![DesignFrameState { id: STATE.into(), title: "Usual".into(), ..DesignFrameState::default() }],
            ..DesignFrame::default()
        });
    }

    for e in old.entries {
        book.entries.push(DesignEntry {
            id: entries[&e.id].clone(),
            kind: e.kind,
            name: e.name,
            state: e.state,
            value: e.value,
            frame: e.frame.and_then(|f| frames.get(&f).cloned()),
            uses: e.uses.iter().filter_map(|u| entries.get(u).cloned()).collect(),
            width: e.width,
            path: e.path,
            captured: false,
            versions: Vec::new(),
        });
    }

    for c in old.comments {
        // One on the book itself names an entry; one whose page is gone is kept there too.
        let page = pages.get(&c.page).cloned();
        let on = if page.is_some() { &frames } else { &entries };
        let frame = c.frame.and_then(|id| on.get(&id).cloned());
        let (x, y) = if page.is_some() { (c.x, c.y) } else { (0.5, 0.5) };
        let id = free(&format!("c-{}", &digest(&c.id)[..8]), |id| book.comments.iter().any(|b| b.id == id));
        book.comments.push(DesignComment {
            id,
            page: page.unwrap_or_else(|| WHOLE_BOOK.to_owned()),
            frame,
            frame_state: None,
            number: 0,
            x,
            y,
            state: c.state,
            messages: (c.messages.into_iter())
                .map(|m| DesignNote { by: m.author, at_ms: m.at_ms, text: m.text })
                .collect(),
        });
    }
    Brought { book, files, unread: Vec::new() }
}

// ---------------------------------------------------------------------------------------------
// A whole document to one element

static URL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)"#).expect("a fixed pattern"));
static IMPORT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)@import[^;]*(?:;|$)").expect("a fixed pattern"));

type Pictures = BTreeMap<String, Vec<u8>>;

/// The body of a document with its styles, as one element that runs and loads nothing. Format 1 showed
/// it under a policy that blocked the same things, so it looks as before.
fn still(html: &str, pictures: &mut Pictures) -> String {
    let doc = Document::from(html);
    let mut css = String::new();
    for style in doc.select("style").nodes() {
        css.push_str(&closed(&style.text(), pictures));
        css.push('\n');
    }
    doc.select("style, script, link, meta, base, title, iframe, object, embed, noscript, template").remove();
    for node in doc.select("*").nodes() {
        for attribute in node.attrs() {
            let (name, value) = (&*attribute.name.local, &*attribute.value);
            match name {
                "style" => node.set_attr(name, &closed(value, pictures)),
                "href" if value.starts_with('#') => {}
                "src" | "poster" | "background" => match address(value, pictures) {
                    Some(address) => node.set_attr(name, &address),
                    None => node.remove_attr(name),
                },
                "href" | "action" | "formaction" | "ping" | "srcset" | "srcdoc" => node.remove_attr(name),
                _ if name.starts_with("on") => node.remove_attr(name),
                _ => {}
            }
        }
    }
    let body = doc.select("body");
    let mut out = String::from("<div");
    for name in ["class", "id", "style"] {
        if let Some(value) = body.attr(name) {
            out.push_str(&format!(" {name}=\"{}\"", value.replace('&', "&amp;").replace('"', "&quot;")));
        }
    }
    out.push('>');
    if !css.trim().is_empty() {
        out.push_str(&format!("<style>\n{}\n</style>", css.trim()));
    }
    out.push_str(&body.inner_html());
    out.push_str("</div>");
    out
}

/// Styles that load nothing from outside.
fn closed(css: &str, pictures: &mut Pictures) -> String {
    let css = IMPORT.replace_all(css, "");
    let own = |c: &Captures<'_>| {
        let value = c.iter().skip(1).flatten().next().map_or("", |m| m.as_str().trim());
        if value.starts_with('#') {
            return format!("url({value})");
        }
        address(value, pictures).map_or_else(|| "none".to_owned(), |address| format!("url(\"{address}\")"))
    };
    URL.replace_all(&css, own).into_owned()
}

/// What stands for an address: a picture inside the document becomes one of the book, everything
/// else goes.
fn address(value: &str, pictures: &mut Pictures) -> Option<String> {
    let data = value.trim().strip_prefix("data:image/")?;
    let (kind, content) = data.split_once(',')?;
    let Some(kind) = kind.strip_suffix(";base64") else { return Some(value.trim().replace('"', "'")) };
    let ending = match kind.split(';').next().unwrap_or_default() {
        "png" => "png",
        "jpeg" | "jpg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        "svg+xml" => "svg",
        _ => return None,
    };
    let content: String = content.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = base64::engine::general_purpose::STANDARD.decode(content).ok()?;
    let path = format!("pictures/{}.{ending}", digest(&bytes));
    pictures.insert(path.clone(), bytes);
    Some(format!("book:{path}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_document_becomes_one_element() {
        let mut pictures = Pictures::new();
        let html = "<!doctype html><meta charset=\"utf-8\"><style>@import url(https://example.com/a.css);body{margin:0;background:url(https://example.com/b.png)}</style><body class=\"dark\"><script>x()</script><main onclick=\"x()\">Orders<img src=\"data:image/png;base64,aGk=\"><img src=\"https://example.com/c.png\"><a href=\"https://example.com\">more</a></main>";
        let out = still(html, &mut pictures);
        assert!(out.starts_with("<div class=\"dark\"><style>\nbody{margin:0;background:none}"), "{out}");
        assert!(out.contains("<main>Orders") && out.contains("<a>more</a>") && out.ends_with("</div>"), "{out}");
        assert!(!out.contains("example.com") && !out.contains("script") && !out.contains("x()"), "{out}");
        let (path, bytes) = pictures.iter().next().unwrap();
        assert_eq!((pictures.len(), bytes.as_slice()), (1, b"hi".as_slice()));
        assert!(out.contains(&format!("src=\"book:{path}\"")), "{out}");
    }
}
