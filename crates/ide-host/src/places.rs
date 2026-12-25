//! The worktrees of the project's repositories that its windows show: each is watched, and its
//! changes are listed with those of the project, for as long as a window shows it. The worktrees of
//! the other repositories the project's factory works in are shown the same way.

use crate::Host;
use crate::ops::run::worktree_of;
use crate::project::{Project, agent_worktrees_dir, forget_blames, record_external_changes, vcs_path_changed};
use ide_core::{IdeError, IdeEvent, IdeResult};
use ide_vcs::{MetadataWatch, Repo, Repos};
use ide_vfs::Watcher;
use parking_lot::{Mutex, RwLock};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The worktree each window shows. A window that shows the project has none.
#[derive(Default)]
pub(crate) struct ShownPlaces {
    shown: Mutex<BTreeMap<String, Arc<ShownPlace>>>,
    /// Held while a window changes its place, so that a worktree is watched once.
    changing: Mutex<()>,
    /// The main checkouts of the other repositories the factory works in
    /// ([`Project::set_factory_repositories`]).
    factory: RwLock<Vec<PathBuf>>,
}

struct ShownPlace {
    repo: Arc<Repo>,
    /// The main checkout, where it is a repository of the factory and none of the project.
    elsewhere: Option<PathBuf>,
    /// `None` when the project's own watcher sees its files, or they can't be watched.
    _files: Option<Watcher>,
    _metadata: Option<MetadataWatch>,
}

impl ShownPlaces {
    fn all(&self) -> Vec<Arc<ShownPlace>> {
        let factory = self.factory.read().clone();
        let mut out: Vec<Arc<ShownPlace>> = Vec::new();
        for place in self.shown.lock().values() {
            // The factory may have left its repository since.
            let is_open = place.elsewhere.as_ref().is_none_or(|main| factory.contains(main));
            if is_open && !out.iter().any(|p| p.repo.root() == place.repo.root()) {
                out.push(place.clone());
            }
        }
        out
    }

    fn at(&self, root: &Path) -> Option<Arc<ShownPlace>> {
        self.all().into_iter().find(|p| p.repo.root() == root)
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

/// The top of the checkout `dir` is in, and the repository's main checkout. `dir` need not exist.
fn checkout_of(dir: &Path) -> Option<(PathBuf, PathBuf)> {
    let there = dir.ancestors().find_map(|d| ide_core::canonicalize(d).ok())?;
    let top = there.ancestors().find(|d| d.join(".git").exists())?.to_path_buf();
    let main = ide_vcs::ref_state::linked_worktree_main(&top).unwrap_or_else(|| top.clone());
    Some((top, main))
}

impl Project {
    /// The other repositories the project's factory works in, by their main checkouts. Git answers in
    /// them and in the worktrees beside them; they are none of the project's own ([`Self::repos`]),
    /// are written down nowhere, and agents, plugins and MCP do not hear of them. Blocks.
    pub fn set_factory_repositories(&self, roots: Vec<PathBuf>) {
        let own = checkout_of(&self.root).map(|(_, main)| main);
        let mut roots: Vec<PathBuf> = roots.iter().filter_map(|root| ide_core::canonicalize(root).ok()).collect();
        roots.retain(|root| Some(root) != own.as_ref());
        roots.sort();
        roots.dedup();
        {
            let mut known = self.places.factory.write();
            if *known == roots {
                return;
            }
            *known = roots;
        }
        // Which files language servers may see goes by these.
        self.lsp.reconfigure_soon();
        // A place that was refused is asked for again.
        self.vcs_changed();
    }

    /// The top of the checkout `at` is in and its main checkout, when that is a repository of the
    /// factory: the main checkout itself, or a worktree in the folder beside it.
    fn factory_checkout(&self, at: &Path) -> Option<(PathBuf, PathBuf)> {
        if self.places.factory.read().is_empty() || !self.git_enabled() {
            return None;
        }
        let (top, main) = checkout_of(at)?;
        if !self.places.factory.read().contains(&main) {
            return None;
        }
        let beside = agent_worktrees_dir(&main, PathBuf::new);
        let is_beside = || ide_core::canonicalize(&beside).is_ok_and(|beside| top != beside && top.starts_with(beside));
        (top == main || is_beside()).then_some((top, main))
    }

    /// The main checkout of the factory's repository that `root` is a checkout of.
    pub(crate) fn factory_repository_of(&self, root: &Path) -> Option<PathBuf> {
        self.factory_checkout(root).map(|(_, main)| main)
    }

    /// The factory's repository `path` is in, shown or not; never one of the project.
    pub(crate) fn factory_repo_of(&self, path: &Path) -> IdeResult<Option<Arc<Repo>>> {
        match self.factory_checkout(path) {
            Some((top, _)) => self.worktree_at(&top),
            None => Ok(None),
        }
    }

    /// The main checkouts named in [`Self::set_factory_repositories`].
    pub(crate) fn factory_repositories(&self) -> Vec<PathBuf> {
        self.places.factory.read().clone()
    }

    /// The top of the factory's checkout that `at` is, shown or not, whether or not it is trusted.
    pub(crate) fn factory_place(&self, at: &Path) -> Option<PathBuf> {
        let at = ide_core::canonicalize(at).ok()?;
        self.factory_checkout(&at).map(|(top, _)| top).filter(|top| *top == at)
    }

    /// [`Self::factory_place`] for the person's run or build, which starts that repository's code.
    pub(crate) fn factory_place_to_run(&self, at: &Path) -> IdeResult<Option<PathBuf>> {
        let place = self.factory_place(at);
        if let Some(place) = &place {
            self.check_factory_trust(place)?;
        }
        Ok(place)
    }

    /// Refuses what starts code in a repository of the factory that the person does not trust, in
    /// any checkout of it and in the repositories nested there. Asked even while Git is off.
    pub(crate) fn check_factory_trust(&self, path: &Path) -> IdeResult<()> {
        let factory = self.factory_repositories();
        if factory.is_empty() {
            return Ok(());
        }
        let own = checkout_of(&self.root).map(|(_, main)| main);
        let mut dir = self.root.join(path);
        while let Some((top, main)) = checkout_of(&dir) {
            if Some(&main) == own.as_ref() {
                return Ok(());
            }
            if factory.contains(&main) {
                if self.trusts_checkout(&top, &main) {
                    return Ok(());
                }
                let name = main.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                return Err(IdeError::unavailable(format!(
                    "{name} is not trusted, so nothing in it is run. Trust its folder first: {}",
                    main.display()
                )));
            }
            match top.parent() {
                Some(above) => dir = above.to_path_buf(),
                None => break,
            }
        }
        Ok(())
    }

    /// Whether what the person starts may run: the one rule of every command that takes a folder or a
    /// file. Without another repository in the factory nothing is asked. Blocks.
    pub fn check_start(&self, start: &Start) -> IdeResult<()> {
        let factory = self.factory_repositories();
        if factory.is_empty() {
            return Ok(());
        }
        let dir = self.root.join(&start.dir);
        self.check_factory_trust(&dir)?;
        if self.is_unnamed_worktree(&dir, &factory) {
            return Err(IdeError::invalid(format!("{} is not a worktree of this project", dir.display())));
        }
        for path in start.names.iter().flat_map(|name| paths_in(name)) {
            self.check_factory_trust(&dir.join(path))?;
        }
        Ok(())
    }

    /// `dir` is in the folder of worktrees beside a repository that is neither one of the project nor
    /// named by its factory.
    fn is_unnamed_worktree(&self, dir: &Path, factory: &[PathBuf]) -> bool {
        let Some((top, main)) = checkout_of(dir).filter(|(top, main)| top != main) else { return false };
        let is_beside = ide_core::canonicalize(agent_worktrees_dir(&main, PathBuf::new))
            .is_ok_and(|beside| top != beside && top.starts_with(beside));
        if !is_beside || factory.contains(&main) {
            return false;
        }
        let mut own: Vec<PathBuf> = self.content_roots();
        own.push(self.root.clone());
        own.extend(self.repos().roots());
        !own.iter().any(|root| checkout_of(root).is_some_and(|(_, own)| own == main))
    }

    fn trusts_checkout(&self, top: &Path, main: &Path) -> bool {
        self.trusts(main) && self.trusts(top)
    }

    /// [`Self::repos`] and the worktrees its windows show. What a window asks about by path goes by
    /// these; agents and plugins keep to the project's own.
    pub fn known_repos(&self) -> Repos {
        let repos = self.repos();
        let shown = self.places.all();
        if shown.is_empty() || repos.is_empty() {
            return repos;
        }
        for place in &shown {
            self.allow(&place.repo, place.elsewhere.as_deref());
        }
        repos.with(shown.iter().map(|place| place.repo.clone()).collect())
    }

    /// The repository at `at` when it is the top of a worktree of one of the project's repositories,
    /// or of a checkout of one the factory works in, shown or not. Nothing else outside the project is
    /// ever opened here.
    pub(crate) fn worktree_at(&self, at: &Path) -> IdeResult<Option<Arc<Repo>>> {
        let repos = self.repos();
        let Ok(at) = ide_core::canonicalize(at) else { return Ok(None) };
        let mut elsewhere = None;
        if !repos.all().iter().any(|r| worktree_of(r.root(), &at).is_some_and(|top| top == at)) {
            let Some((_, main)) = self.factory_checkout(&at).filter(|(top, _)| *top == at) else { return Ok(None) };
            elsewhere = Some(main);
        }
        let repo = match self.places.at(&at).filter(|p| p.repo.check_valid().is_ok()) {
            Some(place) => place.repo.clone(),
            None => match Repo::discover(&at)?.filter(|r| same(r.root(), &at)) {
                Some(repo) => Arc::new(repo),
                None => return Ok(None),
            },
        };
        self.allow(&repo, elsewhere.as_deref());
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
            .or_else(|| self.factory_checkout(&folder).map(|(top, _)| top).filter(|top| *top == folder))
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
        let of_project = self.repos().all().iter().any(|r| r.root() == top || worktree_of(r.root(), &top).is_some());
        let elsewhere = if of_project { None } else { self.factory_repository_of(&top) };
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
        ShownPlace { repo, elsewhere, _files: files, _metadata: metadata }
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

    /// Git runs in a worktree as it does in the project's own repositories. In a repository
    /// `elsewhere` what it brings along runs only where the person trusts that one too.
    fn allow(&self, repo: &Repo, elsewhere: Option<&Path>) {
        let trusted = elsewhere.is_none_or(|main| self.trusts_checkout(repo.root(), main));
        repo.set_execution_allowed(self.is_trusted() && trusted);
        repo.set_git_executable(self.git_executable().as_deref());
    }
}

/// What a command is about to start: its folder, and what else it names that may lie in a repository
/// (a program, arguments, files).
#[derive(Clone, Debug, Default)]
pub struct Start {
    dir: PathBuf,
    names: Vec<String>,
}

impl Start {
    /// Code that belongs to the file or folder at `path`.
    pub fn at(path: impl Into<PathBuf>) -> Self {
        Self { dir: path.into(), names: Vec::new() }
    }

    /// `program` started in `dir`; `None`: the project's folder.
    pub fn program(program: &Path, dir: Option<&Path>) -> Self {
        Self::at(dir.map(Path::to_path_buf).unwrap_or_default()).naming([program.to_string_lossy().into_owned()])
    }

    pub fn run(config: &ide_run::RunConfig) -> Self {
        let extras = &config.extras;
        let files = [&extras.module, &extras.stop_command].into_iter().flatten();
        Self::at(config.cwd.as_deref().map(Path::to_path_buf).unwrap_or_default())
            .naming(std::iter::once(&config.command).chain(&config.args).chain(files).cloned())
            .naming(extras.params.values().cloned())
    }

    pub fn debug(config: &ide_dap::LaunchConfig) -> Self {
        let mut extra = Vec::new();
        if let Some(value) = config.extra_json.as_deref().and_then(|raw| serde_json::from_str(raw).ok()) {
            strings_in(&value, &mut extra);
        }
        Self::at(config.cwd.as_deref().map(Path::to_path_buf).unwrap_or_default())
            .naming(config.program.iter().chain(&config.args).cloned())
            .naming(extra)
    }

    pub fn naming(mut self, names: impl IntoIterator<Item = String>) -> Self {
        self.names.extend(names);
        self
    }
}

fn strings_in(value: &serde_json::Value, out: &mut Vec<String>) {
    match value {
        serde_json::Value::String(text) => out.push(text.clone()),
        serde_json::Value::Array(items) => items.iter().for_each(|item| strings_in(item, out)),
        serde_json::Value::Object(fields) => fields.values().for_each(|field| strings_in(field, out)),
        _ => {}
    }
}

/// The paths an argument may name: itself, the value of a `--name=value`, the entries of a class path.
/// What only looks like a path is in no repository and does no harm.
fn paths_in(name: &str) -> Vec<PathBuf> {
    let value = name.split_once('=').map(|(_, value)| value);
    [Some(name), value]
        .into_iter()
        .flatten()
        .filter(|text| text.contains(['/', '\\']) && !text.contains('\n'))
        .flat_map(|text| std::env::split_paths(text).collect::<Vec<_>>())
        .filter(|path| !path.as_os_str().is_empty())
        .collect()
}

impl Host {
    /// [`Project::check_start`] for a command of `window`. A window without a project has no factory.
    pub async fn check_start(&self, window: &str, start: Start) -> IdeResult<()> {
        match self.project(window) {
            Ok(project) if !project.factory_repositories().is_empty() => {
                self.blocking(move || project.check_start(&start)).await
            }
            _ => Ok(()),
        }
    }
}

fn same(a: &Path, b: &Path) -> bool {
    a == b || ide_core::canonicalize(a).is_ok_and(|a| a == b)
}
