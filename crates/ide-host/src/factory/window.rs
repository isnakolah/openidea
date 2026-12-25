//! Which factory a window belongs to when it shows a worktree the factory made in another
//! repository, and which other repositories Git reaches from a factory's windows.
//!
//! These functions look at files and block.

use super::resources::Places;
use super::{FactoryService, made, main_checkout};
use crate::Host;
use crate::project::Project;
use ide_core::IdeEvent;
use ide_factory::{RepositoryWork, State};
use std::path::{Path, PathBuf};

/// The main checkouts a window of the factory works in, its own project's first; none while the
/// project is the only repository. Tasks under way go on where new work was stopped, so that one is
/// among them. One that is only read is not.
pub(crate) fn repositories(home: &Places, state: &State) -> Vec<PathBuf> {
    let works = |work: RepositoryWork| matches!(work, RepositoryWork::Works | RepositoryWork::Stopped);
    let open = state.repositories.iter().filter(|r| works(r.work));
    let mut roots: Vec<PathBuf> = open.filter_map(|r| home.of(state, Some(&r.id)).ok()).map(|at| at.root).collect();
    if !roots.is_empty() {
        roots.insert(0, home.root.clone());
    }
    roots
}

impl FactoryService {
    /// The project of the factory that runs here and made the worktree at `at` in another repository.
    pub fn home_of_worktree(&self, at: &Path) -> Option<PathBuf> {
        let main = ide_vcs::ref_state::linked_worktree_main(at)?;
        let main = ide_core::canonicalize(&main).unwrap_or(main);
        let live: Vec<(PathBuf, PathBuf)> = {
            let live = self.live.lock();
            let open = live.iter().filter(|(_, running)| !running.is_stopped());
            open.map(|(root, running)| (root.clone(), running.places.data.clone())).collect()
        };
        // A factory's worktrees of its own project belong to it by their repository.
        let others = live.into_iter().filter(|(root, _)| !root.starts_with(&main));
        let mut owners = others.filter(|(_, data)| match made::read(data) {
            Ok(made) => made.has(at),
            Err(e) => {
                tracing::warn!("factory: whose worktree {} is: {}", at.display(), e.message);
                false
            }
        });
        owners.next().map(|(root, _)| root)
    }

    /// The project a window is about: that of the factory whose worktree it shows, else its main
    /// checkout.
    pub(super) fn home(&self, project: &Project) -> PathBuf {
        self.home_of_worktree(&project.root).unwrap_or_else(|| main_checkout(project.agents.project_root()))
    }

    /// The factory of the project at `root` has ended: turned off, or its start undone. Its windows
    /// reach the other repositories no more. One on a worktree it made in another repository is an
    /// ordinary window of that repository from here on, and is told to read again, since nobody finds
    /// it by its owner now. Only what the window knows of the factory changes, no file or buffer.
    pub(super) fn left(&self, host: &Host, root: &Path) {
        for project in host.projects().iter().filter(|p| !p.light) {
            let home = self.home(project);
            let elsewhere = home != root;
            // Its windows were told of its project with the other repositories. A project that is a
            // repository of two factories stays with the one that runs.
            let was_ours = || project.factory_repositories().iter().any(|r| r == root);
            if self.running(&home).is_some() || (elsewhere && !was_ours()) {
                continue;
            }
            project.set_factory_repositories(Vec::new());
            if elsewhere {
                project.sink.emit(IdeEvent::FactoryChanged { revision: 0, tasks: Vec::new(), network: false });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::review::tests::payments;
    use super::super::versions::tests::{git_in, project};
    use super::super::{made, testing};
    use super::*;
    use crate::HostConfig;
    use made::MadeBranch;
    use parking_lot::Mutex;
    use std::sync::Arc;

    #[test]
    fn a_window_reaches_where_the_team_works_and_not_what_it_only_reads() {
        let (home, there) = (project(), project());
        let places = Places {
            root: home.root.clone(),
            data: home.dir.path().join("data"),
            worktrees: home.worktrees.clone(),
            tag: String::new(),
        };
        let mut state = home.state.clone();
        assert!(repositories(&places, &state).is_empty());
        state.repositories.push(payments(there.root.to_str()));
        for (work, reached) in [
            (RepositoryWork::Works, true),
            (RepositoryWork::Stopped, true),
            (RepositoryWork::ReadOnly, false),
            (RepositoryWork::Asked, false),
            (RepositoryWork::Preparing, false),
        ] {
            state.repositories[0].work = work;
            let wanted = if reached { vec![home.root.clone(), there.root.clone()] } else { vec![] };
            assert_eq!(repositories(&places, &state), wanted);
        }
        state.repositories[0].work = RepositoryWork::Works;
        state.repositories[0].root = Some(ide_core::IpcPath(there.dir.path().join("gone")));
        assert!(repositories(&places, &state).is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_window_on_a_worktree_elsewhere_belongs_to_the_factory_that_made_it() {
        let (home, there) = (project(), project());
        let base = home.dir.path().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let host = Host::new(HostConfig::for_test(&base)).shared();
        let running = testing::running(&host, &home.root).await;
        let tree = |name: &str| {
            let at = there.worktrees.join(name);
            git_in(&there.root, &["worktree", "add", "-q", "-b", name, at.to_str().unwrap()]);
            ide_core::canonicalize(&at).unwrap()
        };
        let (ours, persons) = (tree("factory-shop-1"), tree("spring"));
        let noted = MadeBranch {
            task: 1,
            name: "factory-shop-1".into(),
            start: "a1".into(),
            path: ours.clone(),
            ready: true,
            repository: Some("payments".into()),
        };
        made::branch(&running.places.data, noted).unwrap();

        assert_eq!(host.factory.home_of_worktree(&ours), Some(home.root.clone()));
        assert_eq!(host.factory.home_of_worktree(&persons), None);
        assert_eq!(host.factory.home_of_worktree(&there.root), None);
        let window = host.open_project("there", &ours).unwrap();
        assert_eq!(host.factory.home(&window), home.root);
        let own = host.open_project("own", &persons).unwrap();
        assert_eq!(host.factory.home(&own), there.root);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_window_elsewhere_is_an_ordinary_one_once_the_factory_has_ended() {
        let (home, there) = (project(), project());
        let base = home.dir.path().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let told: Arc<Mutex<Vec<String>>> = Arc::default();
        let heard = told.clone();
        let host = Host::new(HostConfig {
            sink_for: Box::new(move |window| {
                let (heard, window) = (heard.clone(), window.to_string());
                Arc::new(move |event: IdeEvent| {
                    if matches!(event, IdeEvent::FactoryChanged { .. }) {
                        heard.lock().push(window.clone());
                    }
                })
            }),
            ..HostConfig::for_test(&base)
        })
        .shared();
        let running = testing::running(&host, &home.root).await;
        let tree = |name: &str| {
            let at = there.worktrees.join(name);
            git_in(&there.root, &["worktree", "add", "-q", "-b", name, at.to_str().unwrap()]);
            ide_core::canonicalize(&at).unwrap()
        };
        let (ours, persons) = (tree("factory-shop-1"), tree("spring"));
        let noted = MadeBranch {
            task: 1,
            name: "factory-shop-1".into(),
            start: "a1".into(),
            path: ours.clone(),
            ready: true,
            repository: Some("payments".into()),
        };
        made::branch(&running.places.data, noted).unwrap();
        let main = host.open_project("main", &home.root).unwrap();
        let window = host.open_project("there", &ours).unwrap();
        host.open_project("own", &persons).unwrap();
        let both = vec![home.root.clone(), there.root.clone()];
        main.set_factory_repositories(both.clone());
        window.set_factory_repositories(both);
        let file = ours.join("a.txt");
        let doc = window.documents.open(&file).unwrap().id;
        window.documents.replace_all(doc, "not saved yet\n").unwrap();

        // While it runs nothing is taken from its windows.
        host.factory.left(&host, &home.root);
        assert_eq!(window.factory_repositories(), std::slice::from_ref(&home.root));

        // As turning off and undoing the start do.
        running.shut().await;
        host.factory.forget(&home.root);
        told.lock().clear();
        host.factory.left(&host, &home.root);
        assert_eq!(*told.lock(), ["there"]);
        assert_eq!(host.factory.home(&window), there.root);
        assert!(window.factory_repositories().is_empty() && main.factory_repositories().is_empty());

        assert!(Arc::ptr_eq(&host.project("there").unwrap(), &window), "it stays open");
        assert!(window.documents.is_dirty(doc).unwrap());
        assert_eq!(window.documents.text_of(&file).as_deref(), Some("not saved yet\n"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one\n");
        // Told once.
        host.factory.left(&host, &home.root);
        assert_eq!(*told.lock(), ["there"]);
    }
}
