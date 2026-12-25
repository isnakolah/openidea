//! A window that shows a worktree of the project: its repository answers, its changes are listed and
//! watched for as long as it is shown, and no other folder gets in that way.
use crate::common;

use ide_core::error::ErrorKind;
use ide_core::{IdeEvent, SharedSink};
use ide_host::{Host, HostConfig, ops::vcs};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

fn git(root: &Path, args: &[&str]) -> String {
    let output = Command::new("git").current_dir(root).args(args).output().unwrap();
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8(output.stdout).unwrap().trim().to_owned()
}

fn repository(root: &Path) {
    std::fs::create_dir_all(root.join("api")).unwrap();
    git(root, &["init", "-q", "-b", "main"]);
    for (key, value) in [
        ("user.name", "Ida Holm"),
        ("user.email", "ida@example.test"),
        ("commit.gpgsign", "false"),
        ("core.autocrlf", "false"),
    ] {
        git(root, &["config", key, value]);
    }
    std::fs::write(root.join("menu.txt"), "soup\n").unwrap();
    std::fs::write(root.join("api/order.txt"), "one\n").unwrap();
    git(root, &["add", "."]);
    git(root, &["commit", "-q", "-m", "The menu"]);
}

struct World {
    host: Host,
    base: PathBuf,
    root: PathBuf,
    /// The worktree of CRT-733.
    place: PathBuf,
    events: Arc<Mutex<Vec<IdeEvent>>>,
    _temp: tempfile::TempDir,
}

impl World {
    /// The window opens `folder` of the repository "orders", which has one worktree beside it.
    async fn new(folder: &str) -> Self {
        let temp = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(temp.path()).unwrap();
        let root = base.join("orders");
        repository(&root);
        let place = base.join("orders.worktrees").join("CRT-733");
        git(&root, &["worktree", "add", "-q", "-b", "fix/CRT-733", place.to_str().unwrap()]);
        let events: Arc<Mutex<Vec<IdeEvent>>> = Arc::default();
        let into = events.clone();
        let sink: SharedSink = Arc::new(move |event: IdeEvent| into.lock().unwrap().push(event));
        let host = Host::new(HostConfig { sink_for: Box::new(move |_| sink.clone()), ..common::host_config(&base) });
        let opened = if folder.is_empty() { root.clone() } else { root.join(folder) };
        host.trust.decide(&opened, true, false).unwrap();
        let project = host.open_project("main", &opened).unwrap();
        for _ in 0..500 {
            if !project.repos().is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert_eq!(project.repos().roots(), std::slice::from_ref(&root));
        Self { host, base, root, place, events, _temp: temp }
    }

    async fn show(&self, root: Option<&Path>) -> ide_core::IdeResult<Option<PathBuf>> {
        let shown = vcs::vcs_show_place(&self.host, "main", root.map(Path::to_path_buf)).await?;
        Ok(shown.map(|root| root.0))
    }

    async fn roots(&self) -> Vec<(PathBuf, bool)> {
        let roots = vcs::vcs_roots(&self.host, "main").await.unwrap();
        roots.into_iter().map(|r| (r.root.0, r.place)).collect()
    }

    /// The changes in the worktree, as the window asks for them.
    async fn changed(&self) -> Vec<PathBuf> {
        let status = vcs::vcs_status_paths(&self.host, "main", vec![self.place.clone()]).await.unwrap();
        status.into_iter().map(|f| f.path.0).collect()
    }

    /// Whether an event `is` for comes within `wait`, after `act`.
    async fn hears(&self, wait: Duration, act: impl FnOnce(), is: impl Fn(&IdeEvent) -> bool) -> bool {
        self.events.lock().unwrap().clear();
        act();
        let until = tokio::time::Instant::now() + wait;
        while tokio::time::Instant::now() < until {
            if self.events.lock().unwrap().iter().any(&is) {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        false
    }
}

impl Drop for World {
    fn drop(&mut self) {
        self.host.close_project("main");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn git_works_in_a_worktree_of_the_project_and_nowhere_else() {
    let w = World::new("").await;
    let project = w.host.project("main").unwrap();
    let branch = |at: &Path| project.with_repo_at(Some(at), |r| Ok(r.head()?.0));
    assert_eq!(branch(&w.place).unwrap().as_deref(), Some("fix/CRT-733"));

    let beside = w.base.join("kitchen");
    std::fs::create_dir_all(&beside).unwrap();
    let other = w.base.join("menus");
    repository(&other);
    let others = w.base.join("menus.worktrees").join("spring");
    git(&other, &["worktree", "add", "-q", "-b", "spring", others.to_str().unwrap()]);
    for refused in [&beside, &other, &others, &w.place.join("api"), &w.base.join("gone")] {
        let error = branch(refused).unwrap_err();
        assert!(error.message.ends_with("is not a git repository of the project"), "{}", error.message);
        assert!(w.show(Some(refused)).await.is_err(), "{}", refused.display());
    }
    let error = w.show(Some(&others)).await.unwrap_err();
    assert_eq!(error.kind, ErrorKind::InvalidInput);
    assert_eq!(error.message, format!("{} is not a worktree of this project", others.display()));
    assert_eq!(w.roots().await, [(w.root.clone(), false)]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_changes_of_a_worktree_are_listed_while_it_is_shown() {
    let w = World::new("").await;
    let file = w.place.join("menu.txt");
    std::fs::write(&file, "stew\n").unwrap();
    assert_eq!(w.changed().await, Vec::<PathBuf>::new());

    assert_eq!(w.show(Some(&w.place)).await.unwrap(), Some(w.place.clone()));
    assert_eq!(w.roots().await, [(w.root.clone(), false), (w.place.clone(), true)]);
    assert_eq!(w.changed().await, std::slice::from_ref(&file));
    // What a file's path alone decides goes to its repository, and to no other.
    vcs::vcs_stage(&w.host, "main", vec![file.clone()]).await.unwrap();
    assert_eq!(git(&w.place, &["diff", "--cached", "--name-only"]), "menu.txt");
    assert_eq!(git(&w.root, &["status", "--porcelain"]), "");
    // The project's own list, and what agents and plugins work with, stays the project's.
    assert!(vcs::vcs_status(&w.host, "main").await.unwrap().is_empty());
    assert_eq!(w.host.project("main").unwrap().repos().roots(), std::slice::from_ref(&w.root));

    assert_eq!(w.show(None).await.unwrap(), None);
    assert_eq!(w.roots().await, [(w.root.clone(), false)]);
    assert_eq!(w.changed().await, Vec::<PathBuf>::new());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "stew\n");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_project_in_a_folder_of_its_repository_shows_the_same_folder_of_a_worktree() {
    let w = World::new("api").await;
    assert_eq!(w.show(Some(&w.place.join("api"))).await.unwrap(), Some(w.place.clone()));
    assert_eq!(w.show(Some(&w.place)).await.unwrap(), Some(w.place.clone()));
    let missing = w.place.join("web");
    assert!(w.show(Some(&missing)).await.is_err());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_worktree_is_watched_while_it_is_shown() {
    let w = World::new("").await;
    let place = w.place.clone();
    let of_file = |event: &IdeEvent| match event {
        IdeEvent::FsChanged { created, modified, .. } => {
            created.iter().chain(modified).any(|p| p.0.starts_with(&place))
        }
        _ => false,
    };
    let of_git = |event: &IdeEvent| matches!(event, IdeEvent::VcsChanged { root } if root.0 == place);
    let write = |text: &'static str| {
        let file = w.place.join("menu.txt");
        move || std::fs::write(file, text).unwrap()
    };
    let commit = || {
        git(&w.place, &["commit", "-q", "--allow-empty", "-m", "Refuse orders after closing"]);
    };
    let long = Duration::from_secs(15);
    let short = Duration::from_secs(2);

    assert!(!w.hears(short, write("stew\n"), of_file).await, "nobody shows it");
    w.show(Some(&w.place)).await.unwrap();
    assert!(w.hears(long, write("fish\n"), of_file).await);
    assert!(w.hears(long, commit, of_git).await);

    w.show(None).await.unwrap();
    // What was on its way when it ended.
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(!w.hears(short, write("bread\n"), of_file).await, "it is not shown any more");
    assert!(!w.hears(short, commit, of_git).await);
}

/// The repository "payments" beside the project, with a worktree of the factory's.
fn payments(w: &World) -> (PathBuf, PathBuf) {
    let root = w.base.join("payments");
    repository(&root);
    let task = w.base.join("payments.worktrees").join("CRT-840");
    git(&root, &["worktree", "add", "-q", "-b", "fix/CRT-733", task.to_str().unwrap()]);
    (root, task)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_repository_the_factory_works_in_is_reached_and_nothing_beside_it() {
    let w = World::new("").await;
    let (root, task) = payments(&w);
    // Only read: nobody told the window of it.
    let menus = w.base.join("menus");
    repository(&menus);
    let elsewhere = w.base.join("mine");
    git(&root, &["worktree", "add", "-q", "-b", "mine", elsewhere.to_str().unwrap()]);
    let project = w.host.project("main").unwrap();
    let branch = |at: &Path| project.with_repo_at(Some(at), |r| Ok(r.head()?.0));
    assert!(branch(&root).is_err() && branch(&task).is_err());
    assert!(w.show(Some(&task)).await.is_err());

    project.set_factory_repositories(vec![w.root.clone(), root.clone()]);
    assert_eq!(branch(&root).unwrap().as_deref(), Some("main"));
    // The project has a worktree with a branch of the same name.
    assert_eq!(branch(&task).unwrap().as_deref(), Some("fix/CRT-733"));
    let trees = vcs::vcs_worktrees(&w.host, "main", Some(root.clone())).await.unwrap();
    assert!(trees.iter().any(|t| AsRef::<Path>::as_ref(&t.path) == task));
    for refused in [&menus, &elsewhere, &task.join("api"), &w.base] {
        assert!(branch(refused).is_err(), "{}", refused.display());
        assert!(w.show(Some(refused)).await.is_err(), "{}", refused.display());
    }

    // It is none of the project's, and is written down nowhere.
    assert_eq!(project.repos().roots(), std::slice::from_ref(&w.root));
    assert_eq!(w.roots().await, [(w.root.clone(), false)]);
    assert!(!w.root.join(".openidea/workspace.json").exists());

    project.set_factory_repositories(Vec::new());
    assert!(branch(&task).is_err());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_changes_of_a_task_elsewhere_are_listed_while_it_is_shown() {
    let w = World::new("").await;
    let (root, task) = payments(&w);
    let project = w.host.project("main").unwrap();
    project.set_factory_repositories(vec![root.clone()]);
    let file = task.join("menu.txt");
    std::fs::write(&file, "stew\n").unwrap();
    assert_eq!(w.show(Some(&task)).await.unwrap(), Some(task.clone()));
    let roots = vcs::vcs_roots(&w.host, "main").await.unwrap();
    let shown = roots.iter().find(|r| r.root.0 == task).expect("it is listed");
    assert!(shown.place);
    assert_eq!(shown.branch_root.0, root, "it is a worktree of its own repository");
    let status = vcs::vcs_status_paths(&w.host, "main", vec![task.clone()]).await.unwrap();
    assert_eq!(status.iter().map(|f| f.path.0.clone()).collect::<Vec<_>>(), std::slice::from_ref(&file));
    vcs::vcs_stage(&w.host, "main", vec![file]).await.unwrap();
    assert_eq!(git(&task, &["diff", "--cached", "--name-only"]), "menu.txt");
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
    assert_eq!(git(&w.root, &["status", "--porcelain"]), "");

    // The factory left it: the window does not go on there.
    project.set_factory_repositories(Vec::new());
    assert_eq!(w.roots().await, [(w.root.clone(), false)]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_repository_that_is_not_trusted_runs_nothing_of_its_own() {
    let w = World::new("").await;
    let (root, task) = payments(&w);
    let project = w.host.project("main").unwrap();
    project.set_factory_repositories(vec![root.clone()]);
    // Git LFS is a program Git starts for a repository, so it asks first whether anything may run.
    let refused = |at: &Path| {
        let asked = project.with_repo_at(Some(at), |r| r.lfs_status(&ide_core::CancellationToken::new()));
        asked.is_err_and(|e| e.message == "Git LFS requires a trusted project")
    };
    assert!(!refused(&w.root), "the project itself is trusted");
    assert!(refused(&root) && refused(&task));
    w.show(Some(&task)).await.unwrap();
    assert!(refused(&task));
    w.host.trust.decide(&root, true, false).unwrap();
    assert!(!refused(&root) && !refused(&task));
}
