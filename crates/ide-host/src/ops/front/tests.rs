use super::*;
use crate::HostConfig;
use crate::factory::testing;
use ide_factory::{DecisionKind, DecisionState, TaskRecord};
use std::process::Command;

struct Place {
    _dir: tempfile::TempDir,
    root: PathBuf,
    host: Arc<Host>,
}

/// A host with nothing open and an empty folder.
fn place() -> Place {
    let dir = tempfile::tempdir().unwrap();
    let base = ide_core::canonicalize(dir.path()).unwrap();
    let (root, own) = (base.join("orders"), base.join("host"));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::create_dir_all(&own).unwrap();
    Place { root, host: Host::new(HostConfig::for_test(&own)).shared(), _dir: dir }
}

impl Place {
    fn git(&self, args: &[&str]) {
        let out = Command::new("git").current_dir(&self.root).args(args).output().unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    fn repository(&self) {
        self.git(&["init", "-q", "-b", "main"]);
        for (key, value) in [
            ("core.autocrlf", "false"),
            ("commit.gpgsign", "false"),
            ("user.name", "Noor Bakr"),
            ("user.email", "noor@example.test"),
        ] {
            self.git(&["config", key, value]);
        }
    }

    fn write(&self, file: &str, text: &str) {
        let at = self.root.join(file);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }

    fn commit(&self, message: &str) {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "-m", message]);
    }

    async fn front(&self, open: &[&str]) -> ProjectFront {
        let open = open.iter().map(|f| self.root.join(f)).collect();
        project_front(&self.host, self.root.clone(), RequestId(1), open).await.unwrap()
    }
}

fn question(id: &str, asked_ms: f64) -> Decision {
    let option =
        |id: &str, label: &str| DecisionOption { id: id.into(), label: label.into(), detail: None, recommended: false };
    Decision {
        id: id.into(),
        kind: DecisionKind::Choice,
        task: None,
        question: "Keep the order when the card is declined?".into(),
        recommendation: None,
        why: None,
        impact: Vec::new(),
        options: vec![option("yes", "Yes, for 10 Minutes"), option("no", "No"), option("changes", "Ask for Changes")],
        proof: Vec::new(),
        diff: None,
        blocks: Vec::new(),
        by: "Factory".into(),
        asked_ms,
        state: DecisionState::Waiting,
        answer: None,
        answered_ms: None,
        revision: 1,
        repository: None,
        fault: None,
    }
}

#[tokio::test]
async fn a_folder_that_is_gone_or_not_here_is_the_only_failure() {
    let p = place();
    let read = async |path: PathBuf| project_front(&p.host, path, RequestId(1), Vec::new()).await.unwrap_err().kind;
    assert_eq!(read(p.root.join("gone")).await, ErrorKind::NotFound);
    assert_eq!(read(PathBuf::from("ssh://atlas/orders")).await, ErrorKind::InvalidInput);
}

#[tokio::test]
async fn a_folder_without_repository_or_factory_is_empty_and_has_no_problem() {
    let p = place();
    p.write("a.txt", "a\n");
    let empty = ProjectFront {
        files: Vec::new(),
        is_repository: false,
        changes: None,
        commits: Vec::new(),
        factory: None,
        problems: Vec::new(),
    };
    assert_eq!(p.front(&[]).await, empty);
    assert!(!p.host.data_dir.join("factory").exists(), "looking left a folder behind");
}

#[tokio::test]
async fn the_files_of_the_session_come_back_when_they_are_still_there() {
    let p = place();
    for n in 1..=7 {
        p.write(&format!("src/{n}.ts"), "");
    }
    let named = [
        "src/3.ts",
        "src/gone.ts",
        "src/3.ts",
        "../host",
        "src",
        "src/1.ts",
        "src/2.ts",
        "src/4.ts",
        "src/5.ts",
        "src/6.ts",
    ];
    let front = p.front(&named).await;
    let files: Vec<&str> = front.files.iter().map(|f| f.rel_path.as_str()).collect();
    assert_eq!(files, ["src/3.ts", "src/1.ts", "src/2.ts", "src/4.ts", "src/5.ts"]);
    assert_eq!(front.files[0].path.0, p.root.join("src/3.ts"));
}

#[tokio::test]
async fn a_repository_before_its_first_commit() {
    let p = place();
    p.repository();
    p.write("a.txt", "a\n");
    let front = p.front(&[]).await;
    assert!(front.is_repository && front.commits.is_empty() && front.problems.is_empty(), "{front:?}");
    let changes = front.changes.unwrap();
    assert_eq!((changes.total, changes.files[0].rel_path.as_str()), (1, "a.txt"));
}

#[tokio::test]
async fn changes_are_counted_and_the_first_are_named() {
    let p = place();
    p.repository();
    p.write("a.txt", "a\n");
    p.write("b.txt", "b\n");
    p.commit("ORD-733: Refuse late orders\n\nThe shop is closed.");
    assert_eq!(p.front(&[]).await.changes, Some(FrontChanges { total: 0, files: Vec::new() }));

    p.write("a.txt", "changed\n");
    std::fs::remove_file(p.root.join("b.txt")).unwrap();
    let index = std::fs::read(p.root.join(".git/index")).unwrap();
    let front = p.front(&[]).await;
    let changes = front.changes.unwrap();
    let told: Vec<_> = changes.files.iter().map(|f| (f.rel_path.as_str(), f.status.unwrap())).collect();
    assert_eq!(told, [("a.txt", ChangeKind::Modified), ("b.txt", ChangeKind::Deleted)]);
    assert_eq!(std::fs::read(p.root.join(".git/index")).unwrap(), index, "looking changes nothing");
    let [commit] = front.commits.as_slice() else { panic!("{:?}", front.commits) };
    assert_eq!((commit.subject.as_str(), commit.author.as_str()), ("ORD-733: Refuse late orders", "Noor Bakr"));
    assert!(commit.hash.starts_with(&commit.short_hash) && commit.time_ms > 0.0);

    for n in 0..300 {
        p.write(&format!("many/{n}.txt"), "");
    }
    p.git(&["add", "-A"]);
    let changes = p.front(&[]).await.changes.unwrap();
    assert_eq!((changes.total, changes.files.len()), (302, FILES));
}

#[tokio::test]
async fn a_project_inside_a_repository_has_the_changes_of_its_folder() {
    let p = place();
    p.repository();
    p.write("web/a.ts", "a\n");
    p.write("api/b.ts", "b\n");
    p.commit("Start");
    p.write("web/a.ts", "changed\n");
    p.write("api/b.ts", "changed\n");
    let web = p.root.join("web");
    let front = project_front(&p.host, web.clone(), RequestId(1), Vec::new()).await.unwrap();
    let changes = front.changes.unwrap();
    assert_eq!((changes.total, changes.files[0].rel_path.as_str()), (1, "a.ts"));
    assert_eq!(changes.files[0].path.0, web.join("a.ts"));
}

#[tokio::test]
async fn what_moved_on_is_cancelled() {
    let p = place();
    p.host.cancel_request(RequestId(7));
    let front = project_front(&p.host, p.root.clone(), RequestId(7), Vec::new()).await;
    assert_eq!(front.unwrap_err().kind, ErrorKind::Cancelled);
}

#[tokio::test]
async fn work_that_takes_too_long_is_told_to_stop() {
    let p = place();
    let (told, heard) = std::sync::mpsc::channel();
    let slow = move |cancel: &CancellationToken| {
        while !cancel.is_cancelled() {
            std::thread::sleep(Duration::from_millis(5));
        }
        told.send(()).unwrap();
        Ok(())
    };
    let end = within(&p.root, Duration::from_millis(30), &CancellationToken::new(), slow).await;
    assert_eq!(end.unwrap_err().kind, ErrorKind::TimedOut);
    heard.recv_timeout(Duration::from_secs(10)).unwrap();
}

#[test]
fn a_folder_that_never_answers_gets_no_more_threads() {
    let folder = Path::new("/a/share/that/hangs");
    let seats: Vec<Seat> = (0..AT_ONCE).map(|_| Seat::take(folder).unwrap()).collect();
    assert_eq!(Seat::take(folder).err().unwrap().kind, ErrorKind::TimedOut);
    drop(seats);
    assert!(Seat::take(folder).is_ok());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_factory_nobody_has_open_shows_its_oldest_question() {
    let p = place();
    let file = testing::stored(&p.host, &p.root, |s| {
        s.decisions.push(question("later", 20.0));
        s.decisions.push(question("first", 10.0));
    })
    .await;
    let record = std::fs::read(&file).unwrap();
    let front = p.front(&[]).await;
    assert!(front.problems.is_empty(), "{:?}", front.problems);
    let factory = front.factory.unwrap();
    let asked = factory.question.unwrap();
    assert_eq!((asked.id.as_str(), asked.revision, asked.options.len()), ("first", 1, 3));
    assert_eq!(asked.in_window, ["changes"]);
    assert!(factory.needs_you >= 2);
    assert_eq!(std::fs::read(&file).unwrap(), record, "looking changes nothing");
    assert!(p.host.factory.running(&p.root).is_none(), "looking does not start it");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_record_that_cannot_be_read_leaves_the_other_parts() {
    let p = place();
    p.repository();
    p.write("a.txt", "a\n");
    let file = testing::stored(&p.host, &p.root, |_| {}).await;
    std::fs::write(&file, "no database at all, but long enough to be looked at as one".repeat(40)).unwrap();
    let front = p.front(&[]).await;
    assert_eq!(front.problems, [FrontProblem { part: FrontPart::Factory, reason: FrontReason::Unreadable }]);
    assert!(front.factory.is_none() && front.changes.is_some_and(|c| c.total > 0));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_question_is_answered_without_a_window() {
    let p = place();
    p.repository();
    p.write("a.txt", "a\n");
    p.commit("Start");
    testing::stored(&p.host, &p.root, |s| s.decisions.push(question("card", 10.0))).await;
    let act = async |revision: u32, option: &str| {
        let act = ProjectFactoryAct::Decide { decision: "card".into(), revision, option: option.into() };
        project_factory_act(&p.host, p.root.clone(), act).await
    };
    assert_eq!(act(1, "yes").await.unwrap_err().kind, ErrorKind::PermissionDenied, "it is not trusted");
    assert!(p.host.factory.running(&p.root).is_none());

    p.host.trust.decide(&p.root, true, false).unwrap();
    assert_eq!(act(4, "yes").await.unwrap_err().kind, ErrorKind::OutOfSync, "another revision was read");
    assert_eq!(act(1, "changes").await.unwrap_err().kind, ErrorKind::InvalidInput, "that takes words");
    let after = act(1, "yes").await.unwrap();
    assert!(after.question.is_none_or(|q| q.id != "card"));
    assert_eq!(act(2, "no").await.unwrap_err().kind, ErrorKind::InvalidInput, "it has its answer");

    let running = p.host.factory.running(&p.root).expect("the factory of this host");
    let answered = |s: &State| s.decisions.iter().find(|d| d.id == "card").and_then(|d| d.answer.clone());
    assert_eq!(running.factory.read(answered).await.unwrap().as_deref(), Some("yes"));
    p.host.factory.stop();
}

#[test]
fn the_work_is_named_as_on_the_board() {
    let mut s = State::new("p", "Orders", "web");
    let mut add = |id: u32, state: TaskState, change: &dyn Fn(&mut TaskRecord)| {
        let mut task = TaskRecord::new(id, "Refuse late orders", f64::from(id));
        task.card.state = state;
        change(&mut task);
        s.tasks.insert(id, task);
    };
    add(1, TaskState::Planned, &|_| {});
    add(2, TaskState::Testing, &|_| {});
    add(3, TaskState::Building, &|t| t.card.ticket = Some("ORD-733".into()));
    add(4, TaskState::Done, &|t| t.done_ms = Some(50.0));
    add(5, TaskState::Done, &|t| t.done_ms = Some(5.0));
    let front = factory_front(&s);
    let work: Vec<_> = front.work.iter().map(|t| (t.name.as_str(), t.state)).collect();
    assert_eq!(work, [("ORD-733", TaskState::Building), ("#2", TaskState::Testing)]);
    assert_eq!(front.done_since, None);
    s.seen_ms = 10.0;
    assert_eq!(factory_front(&s).done_since, Some(1));
}

#[test]
fn a_proposed_diff_is_read_before_it_is_answered() {
    let mut d = question("merge-3", 1.0);
    assert!(needs_window(&d, "open") && !needs_window(&d, "yes"));
    d.id = "result-3-A".into();
    assert!(!needs_window(&d, "open"));
    d.diff = Some("--- a\n+++ b\n".into());
    assert!(needs_window(&d, "yes"));
}
