//! What the Design page shows: the book with its stamp, and one drawing at a time as a whole document.

use super::approvals::{self, Approvals};
use super::sync::{Desk, all_marks, desk, page_css, shared_contents, shared_marks};
use super::{DesignDifferences, DesignDrawing, DesignDrawingOf, DesignRead, gather};
use crate::ops::blocking;
use ide_core::{IdeError, IdeResult};
use ide_design::files::{drawing_file, from_file};
use ide_design::foundations::{is_foundation, lines};
use ide_design::{Shared, Spot, compose, digest, drawing_path};
use ide_factory::design as engine;
use ide_factory::{
    DesignBook, DesignFrame, DesignFrameState, DesignPage, DesignShelf, DesignVersion, Drawings, Factory, FactoryPaths,
    State,
};
use std::path::Path;
use std::sync::Arc;

/// Documents that are kept put together.
const KEPT: usize = 64;
const NOT_KEPT: &str = "This drawing is not kept on this computer.";
const MISSING: &str = "The drawing's file is missing.";

#[derive(Default)]
pub(super) struct Cache {
    /// The record's revision and the state of the styles it was made of.
    book: Option<((u32, String), DesignRead)>,
    shared: Option<(String, Arc<Shared>)>,
    /// The state of the shared files, and the digest of what they hold.
    contents: Option<(String, String)>,
    /// The newest last.
    documents: Vec<(String, String)>,
    /// The book of a project without a factory, and the state of the files it was read from.
    files: Option<(String, Arc<State>)>,
}

/// Where the book to show comes from.
pub enum Source {
    Factory(Factory),
    /// The files alone, while the project has no factory or it is turned off. Nothing is written for it.
    Files {
        mark: String,
        state: Arc<State>,
        drawings: Drawings,
        /// What was approved and has no story yet.
        kept: Approvals,
    },
}

impl From<&Factory> for Source {
    fn from(factory: &Factory) -> Self {
        Self::Factory(factory.clone())
    }
}

impl Source {
    /// The book of the project's files; `None` when there is none.
    pub async fn files(paths: &FactoryPaths) -> IdeResult<Option<Self>> {
        let (desk, root, drawings) = (desk(paths), paths.root.clone(), Drawings::new(&paths.data));
        let data = paths.data.clone();
        blocking(move || {
            let mark = all_marks(&root);
            let approvals = approvals::load(&data).unwrap_or_else(|e| {
                tracing::warn!("factory: {}", e.message);
                Approvals::default()
            });
            let source = |state| {
                let mark = digest(format!("{mark}{approvals:?}"));
                Self::Files { mark, state, drawings, kept: approvals }
            };
            let kept = desk.cache.lock().files.as_ref().filter(|(of, _)| *of == mark).map(|(_, state)| state.clone());
            if let Some(state) = kept {
                return Ok(Some(source(state)));
            }
            let Some(read) = ide_design::read(&root)? else { return Ok(None) };
            let mut state = State::new("", "", "web");
            state.design = read.book;
            let state = Arc::new(state);
            desk.cache.lock().files = Some((mark.clone(), state.clone()));
            Ok(Some(source(state)))
        })
        .await
    }

    async fn read<R: Send>(&self, f: impl FnOnce(&State) -> R + Send) -> IdeResult<R> {
        match self {
            Self::Factory(factory) => factory.read(f).await,
            Self::Files { state, .. } => Ok(f(state)),
        }
    }

    fn drawings(&self) -> Drawings {
        match self {
            Self::Factory(factory) => factory.drawings().clone(),
            Self::Files { drawings, .. } => drawings.clone(),
        }
    }

    /// What the record's revision does not tell.
    fn mark(&self) -> &str {
        match self {
            Self::Factory(_) => "",
            Self::Files { mark, .. } => mark,
        }
    }
}

/// The digest of what the page's own styles are now.
fn css_mark(root: &Path, page: &DesignPage) -> String {
    digest(page_css(root, page))
}

/// The digest of what the shared files hold, read again only when a file of them changed.
fn contents(desk: &Desk, root: &Path) -> String {
    let mark = shared_marks(root);
    if let Some((of, contents)) = &desk.cache.lock().contents
        && *of == mark
    {
        return contents.clone();
    }
    let read = shared_contents(root);
    desk.cache.lock().contents = Some((mark, read.clone()));
    read
}

/// The styles of the product, read again only when a file of them changed.
pub(super) fn shared(desk: &Desk, root: &Path) -> IdeResult<(String, Arc<Shared>)> {
    let mark = shared_marks(root);
    if let Some((of, shared)) = &desk.cache.lock().shared
        && *of == mark
    {
        return Ok((mark, shared.clone()));
    }
    let read = Arc::new(Shared::read(root)?);
    desk.cache.lock().shared = Some((mark.clone(), read.clone()));
    Ok((mark, read))
}

/// The book as it is shown. A state's digest also changes with the styles it is drawn with, so that the
/// page asks for the drawing again.
pub(super) async fn read(source: &Source, paths: &FactoryPaths, known: Option<&str>) -> IdeResult<DesignRead> {
    let desk = desk(paths);
    let (revision, pages, tokens) = source
        .read(|s| {
            let next = s.design.pages.iter().filter(|p| p.shelf == DesignShelf::Next);
            let tokens = s.design.entries.iter().filter(|e| is_foundation(e.kind)).cloned();
            (s.revision, next.cloned().collect::<Vec<_>>(), tokens.collect::<Vec<_>>())
        })
        .await?;
    let (root, at) = (paths.root.clone(), desk.clone());
    let (shared, styles, lines) = blocking(move || {
        let styles = pages.into_iter().map(|page| (css_mark(&root, &page), page.id));
        let styles = styles.map(|(mark, id)| (id, mark)).collect::<std::collections::BTreeMap<_, _>>();
        Ok((contents(&at, &root), styles, lines(&root, &tokens)))
    })
    .await?;
    let key = (revision, digest(format!("{}{shared}{styles:?}{lines:?}", source.mark())));
    let kept = desk.cache.lock().book.as_ref().filter(|(of, _)| *of == key).map(|(_, read)| read.clone());
    let read = match kept {
        Some(read) => read,
        None => {
            let mut book = source.read(engine::shown).await?;
            if let Source::Files { kept, .. } = source {
                engine::shown_kept(&mut book, kept);
            }
            book.token_lines = lines;
            for f in &mut book.frames {
                let own = styles.get(&f.page).map_or("", String::as_str);
                for is in f.states.iter_mut().filter_map(|s| s.digest.as_mut()) {
                    *is = digest(format!("{is} {own} {shared}"));
                }
            }
            let bytes = serde_json::to_vec(&book).map_err(|e| IdeError::internal(e.to_string()))?;
            let read = DesignRead { stamp: digest(bytes), book: Some(book) };
            desk.cache.lock().book = Some((key, read.clone()));
            read
        }
    };
    if known == Some(read.stamp.as_str()) { Ok(DesignRead { book: None, ..read }) } else { Ok(read) }
}

/// A state with all that is needed to draw it.
#[derive(Clone)]
struct Place {
    page: DesignPage,
    frame: DesignFrame,
    state: DesignFrameState,
}

fn place(book: &DesignBook, spot: &Spot) -> IdeResult<Place> {
    let nothing = || IdeError::not_found(format!("The design book has no drawing {spot}"));
    let page = book.pages.iter().find(|p| p.id == spot.page).ok_or_else(nothing)?;
    let id = spot.frame_id();
    let frame = book.frames.iter().find(|f| f.id == id).ok_or_else(nothing)?;
    let state = match &spot.state {
        Some(state) => frame.states.iter().find(|s| s.id == *state),
        None => frame.states.first(),
    };
    let state = state.ok_or_else(nothing)?.clone();
    let frame = DesignFrame { states: Vec::new(), ..frame.clone() };
    Ok(Place { page: page.clone(), frame, state })
}

impl Place {
    fn size(&self) -> (f64, f64) {
        (self.state.width.unwrap_or(self.frame.width), self.state.height.unwrap_or(self.frame.height))
    }

    /// The drawing the record names: its file, or the kept copy while the file is not written yet.
    fn html(&self, root: &Path, drawings: &Drawings) -> Result<String, String> {
        let Some(is) = &self.state.digest else {
            return Err(self.state.problem.clone().unwrap_or_else(|| MISSING.to_owned()));
        };
        let book = DesignBook {
            pages: vec![self.page.clone()],
            frames: vec![DesignFrame { states: vec![self.state.clone()], ..self.frame.clone() }],
            ..DesignBook::default()
        };
        let (page, frame) = (self.page.id.clone(), self.frame.name().to_owned());
        let spot = Spot { page, frame, state: Some(self.state.id.clone()) };
        let file = drawing_path(&book, &spot).and_then(|path| drawing_file(root, &path));
        match file {
            Ok(Some(text)) if digest(&text) == *is => Ok(text),
            other => drawings.get(is).or(other.ok().flatten()).ok_or_else(|| MISSING.to_owned()),
        }
    }

    fn first(&self, root: &Path) -> IdeResult<Option<String>> {
        drawing_file(root, &from_file(&self.page.id, self.frame.name(), &self.state.id))
    }
}

fn nothing(problem: impl Into<String>) -> DesignDrawing {
    DesignDrawing { document: None, problem: Some(problem.into()) }
}

/// Puts a drawing together, or takes it as it was put together before.
fn document(desk: &Desk, root: &Path, page: &DesignPage, html: &str, size: (f64, f64)) -> IdeResult<DesignDrawing> {
    let (mark, shared) = shared(desk, root)?;
    let key = format!("{} {} {mark} {} {size:?}", digest(html), css_mark(root, page), page.own_styles);
    {
        let mut cache = desk.cache.lock();
        let documents = &mut cache.documents;
        if let Some(at) = documents.iter().position(|(of, _)| *of == key) {
            let known = documents.remove(at);
            let document = known.1.clone();
            documents.push(known);
            return Ok(DesignDrawing { document: Some(document), problem: None });
        }
    }
    let made = compose(root, &shared, page, html, size).or_else(|e| {
        // An earlier version kept whole documents.
        let whole = html.trim_start().get(..9).is_some_and(|start| start.eq_ignore_ascii_case("<!doctype"));
        if !whole {
            return Err(e);
        }
        compose(root, &shared, &DesignPage { own_styles: true, ..page.clone() }, &gather::fragment(html)?, size)
    });
    let document = match made {
        Ok(document) => document,
        Err(e) => return Ok(nothing(e.message)),
    };
    let mut cache = desk.cache.lock();
    let documents = &mut cache.documents;
    documents.push((key, document.clone()));
    let more = documents.len().saturating_sub(KEPT);
    documents.drain(..more);
    Ok(DesignDrawing { document: Some(document), problem: None })
}

/// What was asked for, once the record has said where it is.
enum Wanted {
    Now(Place),
    From(Place),
    Kept(DesignPage, (f64, f64), String),
    Whole(String),
}

fn wanted(s: &State, of: &DesignDrawingOf) -> IdeResult<Wanted> {
    let not_kept = || IdeError::not_found(NOT_KEPT);
    match of {
        DesignDrawingOf::State { spot } => place(&s.design, &spot.parse()?).map(Wanted::Now),
        DesignDrawingOf::From { spot } => place(&s.design, &spot.parse()?).map(Wanted::From),
        DesignDrawingOf::Version { spot, digest } => {
            let at = place(&s.design, &spot.parse()?)?;
            let spot = format!("{}/{}", at.frame.id, at.state.id);
            // Only what the record names of this state; any other digest is somebody's guess.
            if !engine::versions(s, &spot).iter().any(|v| v.digest == *digest) {
                return Err(not_kept());
            }
            Ok(Wanted::Kept(at.page.clone(), at.size(), digest.clone()))
        }
        DesignDrawingOf::Entry { digest } => {
            let named = |e: &&ide_factory::DesignEntry| e.versions.iter().any(|v| v.digest == *digest);
            let entry = s.design.entries.iter().find(named).ok_or_else(not_kept)?;
            let spot: Spot = entry.frame.as_ref().ok_or_else(not_kept)?.parse()?;
            let at = place(&s.design, &spot)?;
            Ok(Wanted::Kept(at.page.clone(), at.size(), digest.clone()))
        }
        DesignDrawingOf::Document { digest } => {
            let mut built = s.design_local.built.values().flat_map(|b| &b.frames);
            let is_named = built.any(|f| f.document.as_ref() == Some(digest));
            is_named.then(|| Wanted::Whole(digest.clone())).ok_or_else(not_kept)
        }
    }
}

pub(super) async fn drawing(source: &Source, paths: &FactoryPaths, of: DesignDrawingOf) -> IdeResult<DesignDrawing> {
    let wanted = match source.read(|s| wanted(s, &of)).await? {
        Ok(wanted) => wanted,
        Err(e) => return Ok(nothing(e.message)),
    };
    let (desk, root, drawings) = (desk(paths), paths.root.clone(), source.drawings());
    blocking(move || match wanted {
        Wanted::Now(at) => match at.html(&root, &drawings) {
            Ok(html) => document(&desk, &root, &at.page, &html, at.size()),
            Err(problem) => Ok(nothing(problem)),
        },
        Wanted::From(at) => match at.first(&root) {
            // It is drawn as it was built: with the product's styles alone.
            Ok(Some(html)) => {
                document(&desk, &root, &DesignPage { shelf: DesignShelf::Built, ..at.page.clone() }, &html, at.size())
            }
            Ok(None) => Ok(nothing("It was not copied from a built screen.")),
            Err(e) => Ok(nothing(e.message)),
        },
        Wanted::Kept(page, size, digest) => match drawings.get(&digest) {
            Some(html) => document(&desk, &root, &page, &html, size),
            None => Ok(nothing(NOT_KEPT)),
        },
        Wanted::Whole(digest) => Ok(match drawings.get(&digest) {
            Some(document) => DesignDrawing { document: Some(document), problem: None },
            None => nothing(NOT_KEPT),
        }),
    })
    .await
}

/// Earlier drawings of a state, the newest first, without the one it has now.
pub(super) async fn versions(source: &Source, spot: &str) -> IdeResult<Vec<DesignVersion>> {
    let spot: Spot = spot.parse()?;
    source
        .read(|s| {
            let at = place(&s.design, &spot)?;
            let mut all = engine::versions(s, &format!("{}/{}", at.frame.id, at.state.id));
            all.retain(|v| Some(&v.digest) != at.state.digest.as_ref());
            Ok(all)
        })
        .await?
}

/// What differs between a state and the built screen it was copied from.
pub(super) async fn difference(source: &Source, paths: &FactoryPaths, spot: &str) -> IdeResult<DesignDifferences> {
    let spot: Spot = spot.parse()?;
    let at = source.read(|s| place(&s.design, &spot)).await??;
    let (desk, root, drawings) = (desk(paths), paths.root.clone(), source.drawings());
    blocking(move || {
        let mut out = DesignDifferences { moved_on: at.state.moved_on, ..DesignDifferences::default() };
        let Some(first) = at.first(&root)?.filter(|_| at.state.from.is_some()) else { return Ok(out) };
        let now = at.html(&root, &drawings).map_err(IdeError::invalid)?;
        let (_, shared) = shared(&desk, &root)?;
        let found = ide_design::compare(&first, &now, &page_css(&root, &at.page), &shared.sheets)?;
        out.from.clone_from(&at.state.from);
        (out.differences, out.css) = (found.differences, found.css);
        (out.tokens, out.sources) = (found.tokens, found.sources);
        Ok(out)
    })
    .await
}
