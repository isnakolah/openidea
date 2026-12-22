//! Keeps the design book as files of the project, under `.openidea/design/`.
//!
//! `book.json` holds the entries, pages, choices and comments, `frames/` the drawings and
//! `versions/` every earlier content by its digest. The factory's record leads: the files follow it
//! and start it again on another computer. What the book starts from is read from the project's own
//! files; nothing in them runs, and imported pages can load nothing from outside.

mod gather;

use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::design::{self, MOST_HTML};
use ide_factory::{DesignBook, Factory, FactoryPaths};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

pub const FOLDER: &str = ".openidea/design";
const BOOK: &str = "book.json";
/// Two writers of one folder would lose each other's files.
static WRITING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    format: u32,
    /// Without the drawings and without who is on the canvas now.
    book: DesignBook,
    /// The file and digest of each frame's drawing.
    frames: BTreeMap<String, SavedFrame>,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
struct SavedFrame {
    file: String,
    digest: String,
}

fn io(path: &Path) -> impl FnOnce(std::io::Error) -> IdeError + '_ {
    move |e| IdeError::new(ErrorKind::Io, format!("{}: {e}", path.display()))
}

/// The book's folder. It must really be in the project: a link would write somewhere else.
fn folder(root: &Path, create: bool) -> IdeResult<PathBuf> {
    let mut at = root.to_path_buf();
    for part in FOLDER.split('/').chain([""]) {
        if std::fs::symlink_metadata(&at).is_ok_and(|m| m.file_type().is_symlink()) && at != root {
            return Err(IdeError::invalid(format!(
                "{} is a link. The design book is not written through it",
                at.display()
            )));
        }
        if !part.is_empty() {
            at.push(part);
        }
    }
    if create {
        for sub in ["frames", "versions"] {
            let sub = at.join(sub);
            if std::fs::symlink_metadata(&sub).is_ok_and(|m| m.file_type().is_symlink()) {
                return Err(IdeError::invalid(format!(
                    "{} is a link. The design book is not written through it",
                    sub.display()
                )));
            }
            std::fs::create_dir_all(&sub).map_err(io(&sub))?;
        }
    }
    Ok(at)
}

/// A frame's id as a file name. Members choose ids, so any other one is named by its digest.
fn file_name(id: &str) -> String {
    let plain = !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if plain { format!("{id}.html") } else { format!("{}.html", design::digest(id)) }
}

fn is_digest(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

fn write(path: &Path, bytes: &[u8]) -> IdeResult<()> {
    if std::fs::read(path).is_ok_and(|old| old == bytes) {
        return Ok(());
    }
    ide_vfs::write_atomic(path, bytes).map(|_| ())
}

fn keep_version(dir: &Path, content: &str) -> IdeResult<()> {
    let path = dir.join("versions").join(design::digest(content));
    if path.is_file() { Ok(()) } else { write(&path, content.as_bytes()) }
}

fn saved(dir: &Path) -> IdeResult<Option<Saved>> {
    let path = dir.join(BOOK);
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|e| IdeError::invalid(format!("{} can't be read: {e}", path.display()))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(io(&path)(e)),
    }
}

/// Writes the book's files; returns what the person should know. A drawing changed by hand is kept
/// among the versions before the record's own drawing takes its place.
pub fn write_book(root: &Path, book: &DesignBook) -> IdeResult<Vec<String>> {
    let _writing = WRITING.lock();
    let dir = folder(root, true)?;
    // An unreadable old file is replaced: the record leads, and git keeps the file.
    let before = saved(&dir).ok().flatten().map(|s| s.frames).unwrap_or_default();
    let mut told = Vec::new();
    let mut frames = BTreeMap::new();
    for f in &book.frames {
        let file = file_name(&f.id);
        let path = dir.join("frames").join(&file);
        let digest = design::digest(&f.html);
        if let Ok(there) = std::fs::read_to_string(&path) {
            let there_digest = design::digest(&there);
            if there_digest != digest && before.get(&f.id).is_none_or(|b| b.digest != there_digest) {
                keep_version(&dir, &there)?;
                told.push(format!(
                    "{} was changed outside the factory. That copy is kept as version {there_digest}",
                    f.title
                ));
            }
        }
        keep_version(&dir, &f.html)?;
        write(&path, f.html.as_bytes())?;
        frames.insert(f.id.clone(), SavedFrame { file, digest });
    }
    for e in &book.entries {
        if let Some(value) = &e.value {
            keep_version(&dir, value)?;
        }
    }
    let mut book = book.clone();
    book.present.clear();
    for f in &mut book.frames {
        f.html.clear();
        f.holder = None;
    }
    let text = serde_json::to_string_pretty(&Saved { format: 1, book, frames: frames.clone() })
        .map_err(|e| IdeError::internal(e.to_string()))?;
    write(&dir.join(BOOK), format!("{text}\n").as_bytes())?;
    // Only files this book wrote, and only when they still hold what it wrote.
    for (id, old) in before {
        let path = dir.join("frames").join(file_name(&id));
        if !frames.contains_key(&id)
            && old.file == file_name(&id)
            && std::fs::read_to_string(&path).is_ok_and(|text| design::digest(&text) == old.digest)
        {
            std::fs::remove_file(&path).map_err(io(&path))?;
        }
    }
    Ok(told)
}

/// The book as its files hold it, `None` when there is none.
pub fn read_book(root: &Path) -> IdeResult<Option<DesignBook>> {
    let dir = folder(root, false)?;
    let Some(Saved { format, mut book, .. }) = saved(&dir)? else { return Ok(None) };
    if format != 1 {
        return Err(IdeError::unavailable("The design book was written by a newer OpenIDEA"));
    }
    book.present.clear();
    for f in &mut book.frames {
        let path = dir.join("frames").join(file_name(&f.id));
        let size = std::fs::symlink_metadata(&path).map_err(io(&path))?;
        if !size.is_file() || size.len() > MOST_HTML as u64 {
            return Err(IdeError::invalid(format!("{} is not a drawing of this book", path.display())));
        }
        f.html = std::fs::read_to_string(&path).map_err(io(&path))?;
        f.holder = None;
    }
    Ok(Some(book))
}

/// The content an entry's version had; `None` when it was not kept.
pub fn version(root: &Path, digest: &str) -> IdeResult<Option<String>> {
    if !is_digest(digest) {
        return Err(IdeError::invalid("That is not a version of a design"));
    }
    let path = folder(root, false)?.join("versions").join(digest);
    match std::fs::symlink_metadata(&path) {
        Ok(m) if m.is_file() && m.len() <= MOST_HTML as u64 => {
            let text = std::fs::read_to_string(&path).map_err(io(&path))?;
            Ok((design::digest(&text) == digest).then_some(text))
        }
        _ => Ok(None),
    }
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> IdeResult<T> + Send + 'static) -> IdeResult<T> {
    tokio::task::spawn_blocking(f).await.map_err(|e| IdeError::internal(e.to_string()))?
}

/// Starts the book of an active factory when it is empty: from its files, or from what the project has.
pub async fn start(factory: &Factory, paths: &FactoryPaths, cancel: CancellationToken) -> IdeResult<()> {
    let empty = |b: &DesignBook| b.entries.is_empty() && b.frames.is_empty() && b.pages.is_empty();
    if !factory.read(|s| empty(&s.design)).await? {
        return sync(factory, paths).await;
    }
    let root = paths.root.clone();
    enum From {
        Files(Box<DesignBook>),
        Project(design::Gathered),
    }
    let from = blocking(move || {
        Ok(match read_book(&root)? {
            Some(book) => From::Files(Box::new(book)),
            None => From::Project(gather::project(&root, &cancel)?),
        })
    })
    .await?;
    factory
        .record(|c| {
            // Someone may have drawn meanwhile.
            if !empty(&c.state.design) {
                return Ok(());
            }
            match from {
                From::Files(book) => {
                    c.state.design = *book;
                    Ok(())
                }
                From::Project(gathered) => design::take_in(c, gathered),
            }
        })
        .await?;
    sync(factory, paths).await
}

/// Reads files added to the book, then brings its files up to date. Call after a change of the book.
pub async fn sync(factory: &Factory, paths: &FactoryPaths) -> IdeResult<()> {
    let wanted = factory.read(|s| design::unread(&s.design)).await?;
    if !wanted.is_empty() {
        let root = paths.root.clone();
        let (gathered, failed) = blocking(move || Ok(gather::added(&root, &wanted))).await?;
        factory
            .record(|c| {
                for (id, why) in failed {
                    c.state.design.entries.retain(|e| e.id != id || e.version > 0);
                    design::note(c, why, None);
                }
                design::take_in(c, gathered)
            })
            .await?;
    }
    let book = factory.read(|s| s.design.clone()).await?;
    let root = paths.root.clone();
    let told = blocking(move || write_book(&root, &book)).await?;
    if !told.is_empty() {
        factory
            .record(|c| {
                for line in told {
                    design::note(c, line, None);
                }
                Ok(())
            })
            .await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
