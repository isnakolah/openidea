use super::*;
use ide_factory::{Correction, FoundState, Setup};
use std::process::Command;

fn kinds() -> Vec<FactoryKind> {
    ["web", "service", "game"]
        .map(|id| FactoryKind {
            id: id.into(),
            title: id.into(),
            surface: "browser".into(),
            surface_title: "Browser".into(),
            product_word: "In the app".into(),
            tester_word: "Tester".into(),
            stages: vec!["Shape".into(), "Build".into()],
            prover: "visit".into(),
            pins: true,
            runners: Vec::new(),
        })
        .into()
}

fn render(_: &Path, setup: &Setup) -> Vec<SetupFile> {
    vec![SetupFile { path: ".openidea/factory/plan.md".into(), text: setup.plan.text.clone(), exists: false }]
}

/// A repository with some history.
struct Repo {
    dir: tempfile::TempDir,
}

impl Repo {
    fn new() -> Self {
        let repo = Self { dir: tempfile::tempdir().unwrap() };
        std::fs::create_dir(repo.root()).unwrap();
        repo.git(&["init", "-q", "-b", "main"]);
        repo.git(&["config", "user.email", "me@example.org"]);
        repo.git(&["config", "user.name", "Me"]);
        repo.git(&["config", "commit.gpgsign", "false"]);
        repo
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("app")
    }

    fn paths(&self) -> FactoryPaths {
        FactoryPaths { root: self.root(), data: self.dir.path().join("data") }
    }

    fn git(&self, args: &[&str]) {
        let out = Command::new("git").arg("-C").arg(self.root()).args(args).output().unwrap();
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    fn write(&self, path: &str, text: &str) {
        let path = self.root().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn commit(&self, path: &str, message: &str) {
        self.write(path, message);
        self.git(&["add", "."]);
        self.git(&["commit", "-q", "-m", message]);
    }

    fn sample() -> Self {
        let repo = Self::new();
        repo.write(
            "package.json",
            r#"{"name":"table-for-two","scripts":{"test":"vitest"},"dependencies":{"react":"19"}}"#,
        );
        repo.write("README.md", "# Table for Two\n\nBook a table without calling.\n\n- [ ] Waiting list\n");
        repo.write(".env", "API_TOKEN=do-not-read-me-please\n");
        repo.commit("src/form.ts", "Add the booking form (#27)\n\nCo-Authored-By: Claude <noreply@anthropic.com>");
        repo.commit("src/payments/card.ts", "// TODO: retry a declined card once\n");
        repo.git(&["checkout", "-q", "-b", "staff-view"]);
        repo.commit("src/staff.ts", "Start the staff view");
        repo.git(&["checkout", "-q", "main"]);
        repo
    }
}

fn discovery() -> Discovery {
    Discovery::new(kinds, render)
}

fn host_info() -> FactoryHost {
    FactoryHost {
        kind: HostKind::ThisComputer,
        name: "mac".into(),
        connected: true,
        as_of_ms: 1.0,
        enforces_limits: false,
        note: None,
        uncontained: None,
        machine: None,
    }
}

/// An open review of `repo` with nothing read yet.
fn opened(d: &Discovery, repo: &Repo) -> Arc<Open> {
    let open = d.open(&repo.paths()).unwrap();
    let start = SetupStart { idea: None, kind: None, sources: None, host: None };
    let machine = Machine { now_ms: now_ms(), ..Default::default() };
    *open.review.lock() = Some(Review::new(&start, host_info(), machine, &open.kinds).unwrap());
    open
}

fn read_all(open: &Open) {
    let cancel = CancellationToken::new();
    read_local(open, None, &cancel, &|| {}).unwrap();
    read_sessions(open, None, &sessions::Homes::default(), &cancel, &|| {}, Vec::new).unwrap();
}

fn files(root: &Path) -> Vec<PathBuf> {
    let mut all: Vec<PathBuf> = ignore::WalkBuilder::new(root)
        .standard_filters(false)
        .build()
        .flatten()
        .map(|e| e.path().to_path_buf())
        .filter(|p| !p.components().any(|c| c.as_os_str() == ".git"))
        .collect();
    all.sort();
    all
}

#[test]
fn a_project_is_read_without_touching_it() {
    let repo = Repo::sample();
    let before = files(&repo.root());
    let d = discovery();
    let open = opened(&d, &repo);
    read_all(&open);
    assert_eq!(files(&repo.root()), before, "nothing is written into the project");

    let review = open.review.lock().clone().unwrap();
    let e = &review.evidence;
    assert_eq!(
        (e.project.name.as_str(), e.project.branch.as_str(), e.project.kind.as_str()),
        ("table-for-two", "main", "web")
    );
    assert_eq!(e.project.tests[0].command, "npm run test");
    assert!(e.project.protected.contains(&"src/payments/**".to_owned()));
    assert_eq!(e.commits.iter().filter(|c| c.landed).count(), 2);
    let form = e.commits.iter().find(|c| c.refs == ["#27"]).unwrap();
    assert_eq!((form.author.as_str(), form.helper.as_deref()), ("You", Some("Claude Code")));
    assert!(form.files.contains(&"src/form.ts".to_owned()));
    let staff = e.commits.iter().find(|c| !c.landed).unwrap();
    assert_eq!(staff.branch.as_deref(), Some("staff-view"));
    assert_eq!(e.docs[0].open, ["Waiting list"]);
    assert_eq!(e.notes[0].text, "retry a declined card once");

    let kept = std::fs::read_to_string(repo.paths().data.join(REVIEW)).unwrap();
    assert!(!kept.contains("do-not-read-me"), "secrets are never copied");
    let setup = &review.setup;
    assert!(setup.found.iter().any(|f| f.state >= FoundState::Delivered));
    assert!(setup.found.iter().all(|f| f.state != FoundState::Verified), "no passing run was recorded");
    assert!(setup.found.iter().any(|f| f.state == FoundState::Started), "the branch is started work");
    assert_eq!(setup.files[0].path, ".openidea/factory/plan.md");
    let state = |id: &str| setup.sources.iter().find(|s| s.id == id).unwrap().state;
    assert_eq!(state(source::COMMITS), SourceState::Done);
    assert_eq!(state(source::GITHUB), SourceState::Waiting);
}

#[test]
fn a_ticket_that_disagrees_with_git_is_shown_with_both_sides() {
    let repo = Repo::sample();
    // Naming a ticket doesn't finish it; closing it does.
    repo.commit("src/form-errors.ts", "Finish the booking form\n\nCloses #27");
    let d = discovery();
    let open = opened(&d, &repo);
    read_all(&open);
    let ticket = TicketFact {
        provider: "GitHub".into(),
        label: "#27".into(),
        title: "Booking form".into(),
        state: "Open".into(),
        open: true,
        created_ms: 1.0,
        updated_ms: now_ms(),
        ..Default::default()
    };
    took(&open, source::GITHUB, Ok(Read::Tickets { tickets: vec![ticket], cut: false })).unwrap();
    let setup = open.setup().unwrap();
    let c: &Correction = setup.corrections.iter().find(|c| c.evidence.iter().any(|e| e.contains("#27"))).unwrap();
    assert!(c.evidence.len() >= 2, "{:?}", c.evidence);
}

#[test]
fn a_half_done_review_goes_on_after_a_restart() {
    let repo = Repo::sample();
    {
        let d = discovery();
        let open = opened(&d, &repo);
        // Stopped after the files.
        read_local(&open, None, &CancellationToken::new(), &|| {}).unwrap();
        let setup = open.setup().unwrap();
        let task = setup.found[0].id.clone();
        d.edit(&repo.paths(), setup.revision, SetupEdit::Accept { task, accepted: false }).unwrap();
    }
    let d = discovery();
    let setup = d.current(&repo.paths()).unwrap().unwrap();
    assert!(!setup.found.iter().all(|f| f.accepted));
    let open = d.open(&repo.paths()).unwrap();
    assert!(!open.wanted(source::COMMITS) && open.wanted(source::SESSIONS));
    let stale =
        d.edit(&repo.paths(), setup.revision - 1, SetupEdit::Skip { source: source::NOTES.into() }).unwrap_err();
    assert_eq!(stale.kind, ErrorKind::OutOfSync);
    let next = d.edit(&repo.paths(), setup.revision, SetupEdit::Skip { source: source::NOTES.into() }).unwrap();
    assert!(next.revision > setup.revision);
    assert!(open.review.lock().as_ref().unwrap().evidence.notes.is_empty());
}

#[test]
fn stopping_keeps_what_was_read() {
    let repo = Repo::sample();
    let d = discovery();
    let open = opened(&d, &repo);
    let cancel = CancellationToken::new();
    let stop = cancel.clone();
    let ended = read_local(&open, None, &cancel, &move || stop.cancel());
    assert_eq!(ended.unwrap_err().kind, ErrorKind::Cancelled);
    assert!(open.setup().is_some());
    read_all(&open);
    assert!(!open.review.lock().as_ref().unwrap().evidence.commits.is_empty());
}

#[test]
fn a_project_without_git_says_what_is_missing() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("plain");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("index.html"), "<!-- TODO: add the menu -->").unwrap();
    let paths = FactoryPaths { root, data: dir.path().join("data") };
    let d = discovery();
    let open = d.open(&paths).unwrap();
    let start = SetupStart { idea: None, kind: None, sources: None, host: None };
    *open.review.lock() = Some(Review::new(&start, host_info(), Machine::default(), &open.kinds).unwrap());
    read_all(&open);
    let setup = open.setup().unwrap();
    let commits = setup.sources.iter().find(|s| s.id == source::COMMITS).unwrap();
    assert_eq!((commits.state, commits.detail.as_str()), (SourceState::Skipped, "There are no commits yet"));
    assert_eq!(setup.kind.id, "web");
}

#[test]
fn an_added_folder_is_read_and_secrets_stay_closed() {
    let repo = Repo::sample();
    let beside = repo.dir.path().join("notes");
    std::fs::create_dir_all(beside.join(".ssh")).unwrap();
    std::fs::write(beside.join("plan.md"), "# Plan\n\n- [ ] Gift cards\n").unwrap();
    std::fs::write(beside.join(".env"), "KEY=never-read-this\n").unwrap();
    let d = discovery();
    let open = opened(&d, &repo);
    read_all(&open);
    let before = files(&beside);
    let add = |path: &str| {
        let revision = open.setup().unwrap().revision;
        d.edit(&repo.paths(), revision, SetupEdit::AddSource { path: path.into() })
    };
    for refused in ["../notes/.ssh", "../notes/.env", "../nowhere", "."] {
        assert!(add(refused).is_err(), "{refused}");
    }
    let setup = add("../notes/").unwrap();
    let added = setup.sources.last().unwrap();
    assert_eq!((added.id.as_str(), added.state, added.read), ("added:../notes", SourceState::Done, 1));
    assert!(added.detail.contains("1 file with secrets left closed"), "{}", added.detail);
    assert!(setup.found.iter().any(|f| f.title == "Gift cards"));
    assert_eq!(files(&beside), before);
    assert!(!std::fs::read_to_string(repo.paths().data.join(REVIEW)).unwrap().contains("never-read-this"));

    // Read again later: only what is new is said.
    std::fs::write(beside.join("plan.md"), "- [x] Gift cards\n- [ ] Vouchers\n").unwrap();
    let again = read_text(&repo.root(), "added:../notes", &CancellationToken::new()).unwrap();
    let evidence = open.review.lock().as_ref().unwrap().evidence.clone();
    let new = again.new_since(&evidence);
    assert_eq!(new, ["plan.md now lists: Vouchers", "plan.md now says it is done: Gift cards"]);
}

#[test]
fn a_new_project_gets_starter_files_and_a_first_commit() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("shop");
    std::fs::create_dir(&root).unwrap();
    ide_vcs::init(&root).unwrap();
    begin_at(&root, Some("html"), "main").unwrap();
    let first = git::commit_of(&root, "refs/heads/main").unwrap().expect("a first commit");
    let files = git::text(&root, &["ls-files"]).unwrap();
    assert!(files.lines().any(|f| f.ends_with(".html")), "{files}");
    assert_eq!(git::text(&root, &["status", "--porcelain"]).unwrap(), "");
    begin_at(&root, Some("html"), "main").unwrap();
    assert_eq!(git::commit_of(&root, "HEAD").unwrap(), Some(first), "it is done once");
}

#[test]
fn what_the_person_put_in_a_new_folder_stays_theirs() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("notes.txt"), "mine").unwrap();
    begin_at(dir.path(), Some("html"), "main").unwrap();
    assert!(git::commit_of(dir.path(), "HEAD").unwrap().is_some());
    assert_eq!(git::text(dir.path(), &["status", "--porcelain"]).unwrap(), "?? notes.txt");
}

#[test]
fn a_review_that_was_left_reads_the_project_again_but_not_what_was_left_out() {
    let of = |id: &str, state: SourceState, last_ms: f64| Source {
        id: id.into(),
        title: id.into(),
        detail: String::new(),
        state,
        read: 1,
        total: None,
        last_ms: Some(last_ms),
        changes: Vec::new(),
    };
    let mut sources = [
        of(source::COMMITS, SourceState::Done, 0.0),
        of(source::DOCS, SourceState::Done, 100_000.0),
        of(source::NOTES, SourceState::Skipped, 0.0),
        of(source::AGENT, SourceState::Done, 0.0),
    ];
    read_again(&mut sources, 120_000.0);
    assert_eq!(
        sources.map(|s| s.state),
        [SourceState::Waiting, SourceState::Done, SourceState::Skipped, SourceState::Done]
    );
}
