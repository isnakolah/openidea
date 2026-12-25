//! Sessions whose worktree is in another repository than the project's.

use super::*;
use ide_core::CancellationToken;
use std::process::Command;

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git").args(args).current_dir(dir).output().unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

/// A repository `name` in `base` with one commit on `main`.
fn repository(base: &Path, name: &str) -> PathBuf {
    let root = base.join(name);
    std::fs::create_dir(&root).unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    for (key, value) in
        [("user.name", "t"), ("user.email", "t@t"), ("commit.gpgsign", "false"), ("core.autocrlf", "false")]
    {
        git(&root, &["config", key, value]);
    }
    std::fs::write(root.join("a.txt"), format!("{name}\n")).unwrap();
    git(&root, &["add", "a.txt"]);
    git(&root, &["commit", "-q", "-m", "init"]);
    root
}

/// The project `orders`, its neighbour `payments`, and where the worktrees of `payments` go.
struct Repositories {
    orders: PathBuf,
    payments: PathBuf,
    worktrees: PathBuf,
    _tmp: tempfile::TempDir,
}

impl Repositories {
    fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(tmp.path()).unwrap();
        let (orders, payments) = (repository(&base, "orders"), repository(&base, "payments"));
        Self { orders, payments, worktrees: base.join("payments.worktrees"), _tmp: tmp }
    }

    fn manager(&self) -> AgentManager {
        manager(&self.orders, Arc::new(FakeAgent::default()))
    }

    /// An idle session in a worktree of `payments`.
    fn request(&self) -> NewAgentTask {
        NewAgentTask {
            project_root: Some(IpcPath(self.payments.clone())),
            worktrees_dir: Some(IpcPath(self.worktrees.clone())),
            prompt: text("Refund twice"),
            provider: "claude".into(),
            isolation: Isolation::Worktree,
            idle: true,
            ..Default::default()
        }
    }

    /// What the project's own repository has of branches, worktrees and commits.
    fn home(&self) -> [String; 2] {
        [git(&self.orders, &["for-each-ref"]), git(&self.orders, &["worktree", "list", "--porcelain"])]
    }
}

struct Seats;

impl FactorySeats for Seats {
    fn tools(&self) -> Vec<ide_mcp::Tool> {
        Vec::new()
    }

    fn call(
        &self,
        _session: &str,
        _seat: &AgentTaskFactory,
        name: &str,
        _args: Value,
        _cancel: CancellationToken,
    ) -> Result<String, String> {
        Err(format!("no tool {name}"))
    }

    fn permit(&self, _session: &str, _seat: &AgentTaskFactory, _call: &FactoryCall) -> Result<(), String> {
        Ok(())
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_is_made_continued_and_removed_in_another_repository() {
    let repos = Repositories::new();
    let home = repos.home();
    let mgr = repos.manager();
    let task = mgr.create(repos.request()).await.unwrap();
    assert!(task.cwd.0.starts_with(&repos.worktrees), "{}", task.cwd.0.display());
    assert_eq!(task.project_root, Some(IpcPath(repos.payments.clone())));
    assert_eq!(mgr.worktrees_dir_of(&task), repos.worktrees);
    assert_eq!(std::fs::read_to_string(task.cwd.0.join("a.txt")).unwrap(), "payments\n");
    mgr.shutdown();
    drop(mgr);

    // After a restart it is still that repository's, and a turn starts in its folder.
    let mgr = repos.manager();
    let _down = ShutDown(&mgr);
    let known = mgr.task_snapshot(&task.id).unwrap();
    assert_eq!(known.worktrees_dir, Some(IpcPath(repos.worktrees.clone())));
    mgr.prompt(&task.id, text("again"), false).await.unwrap();
    wait_for(&mgr, &task.id, AgentStatus::Ready).await;
    assert_eq!(mgr.task_snapshot(&task.id).unwrap().error, None);

    std::fs::write(task.cwd.0.join("b.txt"), "two\n").unwrap();
    assert!(!mgr.remove_task_worktree(&task.id, true).await.unwrap(), "its commit is not on main");
    assert!(!task.cwd.0.exists());
    let options = mgr.resume_options(&task.id).await.unwrap();
    assert_eq!((options.main_root, options.old_folder_free), (IpcPath(repos.payments.clone()), true));
    mgr.resume_task_in(&task.id, ResumePlace::OldWorktree, false).await.unwrap();
    assert_eq!(std::fs::read_to_string(task.cwd.0.join("b.txt")).unwrap(), "two\n");

    mgr.delete(&task.id, true, false).await.unwrap();
    assert!(!task.cwd.0.exists());
    assert!(repos.payments.join("a.txt").exists());
    assert_eq!(git(&repos.payments, &["worktree", "list", "--porcelain"]).matches("worktree ").count(), 1);
    assert_eq!(repos.home(), home, "nothing happened in the project's repository");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_member_takes_a_worktree_the_factory_made_in_another_repository() {
    let repos = Repositories::new();
    let at = repos.worktrees.join("factory-orders-7");
    let folder = at.to_string_lossy().into_owned();
    git(&repos.payments, &["worktree", "add", "-q", "-b", "factory/orders-7", &folder]);
    let mgr = Arc::new(repos.manager());
    let _down = ShutDown(&mgr);
    mgr.attach_factory(Arc::new(Seats));
    let seat = AgentTaskFactory {
        project: "orders".into(),
        member: "Builder-1".into(),
        role: "builder".into(),
        task: Some(7),
        candidate: None,
        rules: None,
    };
    let member = || NewAgentTask { worktree_path: Some(IpcPath(at.clone())), ..repos.request() };
    let made = mgr.create_member(member(), "Builder".into(), seat.clone(), String::new()).await.unwrap();
    assert_eq!((made.cwd.0.as_path(), made.branch.as_deref()), (at.as_path(), Some("factory/orders-7")));

    // The project's own manager lists it.
    let listed = mgr.factory_members();
    assert_eq!(listed.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), [made.id.as_str()]);
    assert_eq!(mgr.worktrees_dir_of(&listed[0]), repos.worktrees);

    // A second session in the folder keeps it when the first one goes.
    let second = mgr.create_member(member(), "Reviewer".into(), seat, String::new()).await.unwrap();
    mgr.delete(&made.id, true, false).await.unwrap();
    assert!(at.join("a.txt").exists());
    mgr.delete(&second.id, true, false).await.unwrap();
    assert!(!at.exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_folder_that_is_not_the_repositorys_own_is_refused() {
    let repos = Repositories::new();
    let mgr = repos.manager();
    let _down = ShutDown(&mgr);
    let own = mgr.worktrees_dir().to_path_buf();
    let beside = repos.orders.with_file_name("orders.worktrees");
    let plain = repos.orders.with_file_name("notes");
    std::fs::create_dir(&plain).unwrap();
    let at = |path: &Path| Some(IpcPath(path.to_path_buf()));
    let refused = [
        ("no repository", None, at(&repos.worktrees)),
        ("the project's worktrees", at(&repos.payments), at(&own)),
        ("another repository's worktrees", at(&repos.payments), at(&beside)),
        ("a folder in its worktrees", at(&repos.payments), at(&repos.worktrees.join("deeper"))),
        ("the repository itself", at(&repos.payments), at(&repos.payments)),
        ("not a repository", at(&plain), at(&plain.with_file_name("notes.worktrees"))),
    ];
    for (what, project_root, worktrees_dir) in refused {
        let request = NewAgentTask { project_root, worktrees_dir, ..repos.request() };
        let error = mgr.create(request).await.err().unwrap_or_else(|| panic!("{what} was accepted"));
        assert_eq!(error.kind, ide_core::error::ErrorKind::InvalidInput, "{what}: {}", error.message);
    }

    // A worktree of the project is not one of `payments`, and the other way round.
    let ours = own.join("ours");
    git(&repos.orders, &["worktree", "add", "-q", "-b", "ours", &ours.to_string_lossy()]);
    let request = NewAgentTask { worktree_path: at(&ours), ..repos.request() };
    assert!(mgr.create(request).await.is_err());
    let theirs = repos.worktrees.join("theirs");
    git(&repos.payments, &["worktree", "add", "-q", "-b", "theirs", &theirs.to_string_lossy()]);
    let request = NewAgentTask { worktree_path: at(&theirs), worktrees_dir: None, ..repos.request() };
    assert!(mgr.create(request).await.is_err());
    assert!(ours.join("a.txt").exists() && theirs.join("a.txt").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_repository_that_is_not_trusted_is_refused() {
    let repos = Repositories::new();
    let mgr = repos.manager();
    let _down = ShutDown(&mgr);
    let trusted = repos.orders.clone();
    mgr.set_repo_trust_hook(Arc::new(move |root: &Path| *root == *trusted));
    for isolation in [Isolation::Worktree, Isolation::Local] {
        let error = mgr.create(NewAgentTask { isolation, ..repos.request() }).await.unwrap_err();
        assert!(error.message.contains("not trusted"), "{}", error.message);
    }
    assert!(!repos.worktrees.exists(), "nothing was made");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_projects_own_folder_is_stored_as_before() {
    let repos = Repositories::new();
    let mgr = repos.manager();
    let _down = ShutDown(&mgr);
    let own = mgr.worktrees_dir().to_path_buf();
    let request = NewAgentTask {
        project_root: Some(IpcPath(repos.orders.clone())),
        worktrees_dir: Some(IpcPath(own.clone())),
        ..repos.request()
    };
    let task = mgr.create(request).await.unwrap();
    assert!(task.cwd.0.starts_with(&own));
    assert_eq!(task.worktrees_dir, None);
    // What an older version stored has no such field either.
    let stored = serde_json::to_value(&task).unwrap();
    assert!(stored.get("worktreesDir").is_none());
    let read: AgentTask = serde_json::from_value(stored).unwrap();
    assert_eq!(mgr.worktrees_dir_of(&read), own);
}

#[test]
fn a_request_from_the_window_can_not_name_the_folder() {
    let request = NewAgentTask {
        project_root: Some(IpcPath("/work/payments".into())),
        worktrees_dir: Some(IpcPath("/work/payments.worktrees".into())),
        ..Default::default()
    };
    let mut sent = serde_json::to_value(&request).unwrap();
    assert!(sent.get("worktreesDir").is_none());
    for key in ["worktreesDir", "worktrees_dir"] {
        sent[key] = json!("/work/payments.worktrees");
    }
    let read: NewAgentTask = serde_json::from_value(sent).unwrap();
    assert_eq!(read.project_root, request.project_root);
    assert_eq!(read.worktrees_dir, None);
}
