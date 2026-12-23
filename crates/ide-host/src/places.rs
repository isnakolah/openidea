//! The worktrees of the project's repositories that its windows show: each is watched, and its
//! changes are listed with those of the project, for as long as a window shows it.

use crate::ops::run::worktree_of;
use crate::project::{Project, forget_blames, record_external_changes, vcs_path_changed};
use ide_core::{IdeError, IdeEvent, IdeResult};
use ide_vcs::{MetadataWatch, Repo, Repos};
use ide_vfs::Watcher;
use parking_lot::Mutex;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The worktree each window shows. A window that shows the project has none.
#[derive(Default)]
pub(crate) struct ShownPlaces {
    shown: Mutex<BTreeMap<String, Arc<ShownPlace>>>,
    /// Held while a window changes its place, so that a worktree is watched once.
    changing: Mutex<()>,
}

struct ShownPlace {
    repo: Arc<Repo>,
    /// `None` when the project's own watcher sees its files, or they can't be watched.
    _files: Option<Watcher>,
    _metadata: Option<MetadataWatch>,
}

impl ShownPlaces {
    fn repos(&self) -> Vec<Arc<Repo>> {
        let mut out: Vec<Arc<Repo>> = Vec::new();
        for place in self.shown.lock().values() {
            if !out.iter().any(|r| r.root() == place.repo.root()) {
                out.push(place.repo.clone());
            }
        }
        out
    }

    fn at(&self, root: &Path) -> Option<Arc<ShownPlace>> {
        self.shown.lock().values().find(|p| p.repo.root() == root).cloned()
    }

    /// `window` shows no worktree any more. The last one to leave stops the watching, on a thread of
    /// its own: a watcher waits for its last batch when it ends.
    pub(crate) fn leave(&self, window: &str) {
        let left = self.shown.lock().remove(window);
        if let Some(left) = left {
            std::thread::spawn(move || drop(left));
        }
    }
}

impl Project {
    /// [`Self::repos`] and the worktrees its windows show. What a window asks about by path goes by
    /// these; agents and plugins keep to the project's own.
    pub fn known_repos(&self) -> Repos {
        let repos = self.repos();
        let shown = self.places.repos();
        if shown.is_empty() || repos.is_empty() {
            return repos;
        }
        for repo in &shown {
            self.allow(repo);
        }
        repos.with(shown)
    }

    /// The repository at `at` when it is the top of a worktree of one of the project's repositories,
    /// shown or not. Nothing else outside the project is ever opened here.
    pub(crate) fn worktree_at(&self, at: &Path) -> IdeResult<Option<Arc<Repo>>> {
        let repos = self.repos();
        let Ok(at) = ide_core::canonicalize(at) else { return Ok(None) };
        if !repos.all().iter().any(|r| worktree_of(r.root(), &at).is_some_and(|top| top == at)) {
            return Ok(None);
        }
        let repo = match self.places.at(&at).filter(|p| p.repo.check_valid().is_ok()) {
            Some(place) => place.repo.clone(),
            None => match Repo::discover(&at)?.filter(|r| same(r.root(), &at)) {
                Some(repo) => Arc::new(repo),
                None => return Ok(None),
            },
        };
        self.allow(&repo);
        Ok(Some(repo))
    }

    /// `window` shows the folder `asked`: a worktree, or the folder in it that stands for the project.
    /// `None` is the project itself. Answers with the top of the worktree.
    pub(crate) fn show_place(&self, window: &str, asked: Option<&Path>) -> IdeResult<Option<PathBuf>> {
        let _changing = self.places.changing.lock();
        let Some(asked) = asked else {
            self.places.leave(window);
            return Ok(None);
        };
        let place = match self.place_at(asked) {
            Ok(place) => place,
            Err(e) => {
                self.places.leave(window);
                return Err(e);
            }
        };
        let root = place.repo.root().to_path_buf();
        let before = self.places.shown.lock().insert(window.to_owned(), place);
        drop(before);
        // Closed meanwhile: nobody would take it away again.
        if !self.views.contains(window) {
            self.places.leave(window);
        }
        Ok(Some(root))
    }

    fn place_at(&self, asked: &Path) -> IdeResult<Arc<ShownPlace>> {
        let folder = ide_core::canonicalize(asked)
            .map_err(|_| IdeError::not_found(format!("The folder {} does not exist", asked.display())))?;
        let refused = || IdeError::invalid(format!("{} is not a worktree of this project", asked.display()));
        let repos = self.repos();
        let of_project = worktree_of(&self.root, &folder).is_some_and(|place| place == folder);
        let top = repos
            .all()
            .iter()
            .filter_map(|r| worktree_of(r.root(), &folder))
            .find(|top| *top == folder || (of_project && folder.starts_with(top)))
            .ok_or_else(refused)?;
        // A worktree that is mapped as a repository of the project keeps that one.
        let repo = match repos.at_root(&top) {
            Some(own) => own.clone(),
            None => self.worktree_at(&top)?.ok_or_else(refused)?,
        };
        if let Some(watched) = self.places.at(repo.root()).filter(|p| Arc::ptr_eq(&p.repo, &repo)) {
            return Ok(watched);
        }
        Ok(Arc::new(self.watch_place(repo)))
    }

    fn watch_place(&self, repo: Arc<Repo>) -> ShownPlace {
        let top = repo.root().to_path_buf();
        // Any file below it answers whether another watcher reports this folder already.
        let seen = self.is_covered_by_watchers(&top.join("file"));
        let files = if seen { None } else { self.watch_files(&repo) };
        // Its `HEAD` and index are in the main checkout's `.git`.
        let (sink, watched, root) = (self.sink.clone(), repo.clone(), top.clone());
        let metadata = MetadataWatch::new(move |paths| {
            let changed: Vec<PathBuf> = paths.into_iter().filter(|p| vcs_path_changed(p)).collect();
            if !changed.is_empty() {
                forget_blames(std::slice::from_ref(&watched), &changed);
                sink.emit(IdeEvent::VcsChanged { root: root.clone().into() });
            }
        })
        .inspect(|watch| watch.set_repos(std::slice::from_ref(&repo), &top))
        .inspect_err(|e| tracing::warn!("{}", e.message))
        .ok();
        ShownPlace { repo, _files: files, _metadata: metadata }
    }

    fn watch_files(&self, repo: &Arc<Repo>) -> Option<Watcher> {
        let top = repo.root().to_path_buf();
        let (documents, history, repo) = (self.documents.clone(), self.history.clone(), repo.clone());
        Watcher::start(
            &top,
            self.exclude_globs_in(&top),
            self.sink.clone(),
            Box::new(move |batch| {
                let changed: Vec<PathBuf> = batch.created.iter().chain(&batch.modified).cloned().collect();
                documents.on_disk_changed(&changed);
                if let Some(scope) = &batch.rescan {
                    documents.on_events_dropped(|path| scope.covers_file(path));
                }
                record_external_changes(&history, &changed, &batch.removed);
                forget_blames(std::slice::from_ref(&repo), &[&changed[..], &batch.removed, &batch.ignored].concat());
            }),
        )
        .inspect_err(|e| tracing::warn!("watching the worktree {}: {e}", top.display()))
        .ok()
    }

    /// Git runs in a worktree as it does in the project's own repositories.
    fn allow(&self, repo: &Repo) {
        repo.set_execution_allowed(self.is_trusted());
        repo.set_git_executable(self.git_executable().as_deref());
    }
}

fn same(a: &Path, b: &Path) -> bool {
    a == b || ide_core::canonicalize(a).is_ok_and(|a| a == b)
}
