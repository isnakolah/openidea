use super::*;
use ide_factory::setup::Tie;
use ide_factory::{Correction, FoundState, FoundWhose, GitState, Setup, TryState};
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
pub(super) struct Repo {
    dir: tempfile::TempDir,
}

impl Repo {
    pub(super) fn new() -> Self {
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

    fn places(&self) -> Places {
        let FactoryPaths { root, data } = self.paths();
        Places { root, data, worktrees: self.dir.path().join("app.worktrees"), tag: String::new() }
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

pub(super) fn discovery() -> Discovery {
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
pub(super) fn opened(d: &Discovery, repo: &Repo) -> Arc<Open> {
    let open = d.open(&repo.paths()).unwrap();
    let start = SetupStart { idea: None, kind: None, sources: None, host: None };
    let machine = Machine { now_ms: now_ms(), ..Default::default() };
    *open.review.lock() = Some(Review::new(&start, host_info(), machine, &open.kinds).unwrap());
    open
}

/// A host with `repo` open in the window `main`.
fn hosted(repo: &Repo) -> Arc<Host> {
    ide_ssh::secrets::testing::use_memory_store();
    let base = repo.dir.path().join("host");
    std::fs::create_dir(&base).unwrap();
    let host = Arc::new(Host::new(crate::HostConfig {
        local_data_dir: base.join("local"),
        ..crate::HostConfig::for_test(&base)
    }));
    host.open_project("main", &repo.root()).unwrap();
    host
}

async fn until(what: &str, done: impl Fn() -> bool) {
    let end = tokio::time::Instant::now() + Duration::from_secs(60);
    while !done() {
        assert!(tokio::time::Instant::now() < end, "{what} did not happen");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// What the project's own folder says.
fn read_local(open: &Open, cancel: &CancellationToken, tell: &dyn Fn()) -> IdeResult<()> {
    read_branches(open, None, cancel, tell)?;
    read_files(open, cancel, tell)?;
    read_finished(open, None, cancel, tell)
}

fn read_all(open: &Open) {
    let cancel = CancellationToken::new();
    read_local(open, &cancel, &|| {}).unwrap();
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
    assert_eq!(e.project.tests[0].command, "npm test");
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
        ties: vec![Tie::Author],
        created_ms: 1.0,
        updated_ms: now_ms(),
        ..Default::default()
    };
    took(&open, source::GITHUB, Ok(Read::Tickets { tickets: vec![ticket], cut: false, total: None })).unwrap();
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
        read_local(&open, &CancellationToken::new(), &|| {}).unwrap();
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
    let ended = read_local(&open, &cancel, &move || stop.cancel());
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
fn a_new_project_has_its_first_commit_before_it_is_opened() {
    let around = tempfile::tempdir().unwrap();
    ide_vcs::init(around.path()).unwrap();
    let root = around.path().join("shop");
    std::fs::create_dir(&root).unwrap();
    begin_empty(&root).unwrap();
    assert!(root.join(".git").is_dir(), "a repository of its own, also inside another one");
    let first = git::commit_of(&root, "refs/heads/main").unwrap().expect("a first commit");
    begin_empty(&root).unwrap();
    assert_eq!(git::commit_of(&root, "HEAD").unwrap(), Some(first.clone()), "asked again it changes nothing");

    // The start still adds the starter files, on the branch the person chose.
    std::fs::create_dir(root.join(ide_core::project_dir::DIR)).unwrap();
    begin_at(&root, Some("html"), "trunk").unwrap();
    assert_eq!(git::text(&root, &["symbolic-ref", "--short", "HEAD"]).unwrap(), "trunk");
    assert_eq!(git::commit_of(&root, "HEAD^").unwrap(), Some(first));
    assert!(git::text(&root, &["ls-files"]).unwrap().lines().any(|f| f.ends_with(".html")));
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
        Source { detail: LEFT_OUT.into(), ..of(source::NOTES, SourceState::Skipped, 0.0) },
        of(source::JIRA, SourceState::Done, 0.0),
        of(source::GITHUB, SourceState::Done, 100_000.0),
        of(source::SESSIONS, SourceState::Done, 0.0),
        of(source::AGENT, SourceState::Done, 0.0),
    ];
    let before = sources.clone();
    read_again(&mut sources, ExternalMode::Inspect, 120_000.0);
    assert_eq!(sources, before, "another tool runs the project");
    read_again(&mut sources, ExternalMode::None, 120_000.0);
    let (waits, done) = (SourceState::Waiting, SourceState::Done);
    assert_eq!(sources.map(|s| s.state), [waits, done, SourceState::Skipped, waits, done, done, done]);
}

#[test]
fn a_tracker_left_out_in_setup_is_not_read_until_it_is_brought_back() {
    let repo = Repo::new();
    let d = discovery();
    let open = opened(&d, &repo);
    let edit = |e: SetupEdit| d.edit(&repo.paths(), open.setup().unwrap().revision, e).unwrap();
    for id in [source::GITHUB, source::JIRA, source::AZURE] {
        assert!(open.wanted(id));
        edit(SetupEdit::Skip { source: id.into() });
        assert!(!open.wanted(id), "{id}");
        edit(SetupEdit::BringBack { source: id.into() });
        assert!(open.wanted(id), "{id}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_tracker_left_out_of_a_running_factory_is_never_asked() {
    let (repo, setup) = with_workflow(None);
    let host = hosted(&repo);
    let (d, paths) = (discovery(), repo.paths());
    let factory = Factory::activate(paths.clone(), setup).await.unwrap();
    let sources = async || factory.read(|s| s.sources.clone()).await.unwrap();
    for id in [source::GITHUB, source::JIRA, source::AZURE] {
        d.leave_out_source(&factory, id.into(), true).await.unwrap();
        let before = sources().await;
        assert!(leaves_out(&before, id));
        let refused = d.refresh_source(&host, "main", &paths, &factory, Some(id)).await.unwrap_err();
        assert_eq!((refused.kind, refused.message.as_str()), (ErrorKind::Unavailable, LEFT_OUT));
        assert_eq!(sources().await, before);
    }
    // Reading everything passes them over.
    d.refresh(&host, "main", &paths, &factory).await.unwrap();
    let after = sources().await;
    assert!([source::GITHUB, source::JIRA, source::AZURE].iter().all(|id| leaves_out(&after, id)));

    d.leave_out_source(&factory, source::GITHUB.into(), false).await.unwrap();
    let github = sources().await.into_iter().find(|s| s.id == source::GITHUB).unwrap();
    assert_eq!(github.state, SourceState::Waiting);
    assert!(d.leave_out_source(&factory, source::COMMITS.into(), true).await.is_err());
    factory.close().await.unwrap();
    host.close_project("main");
}

#[test]
fn what_could_not_be_used_is_read_once_it_is_there() {
    let repo = Repo::new();
    let d = discovery();
    let open = opened(&d, &repo);
    let left_out = SetupEdit::Skip { source: source::DOCS.into() };
    d.edit(&repo.paths(), open.setup().unwrap().revision, left_out).unwrap();
    read_all(&open);
    took(&open, source::JIRA, Ok(Read::NotUsed("No Jira site is set for this project".into()))).unwrap();
    let no_agent = "No agent that can read this without tools is installed here".to_owned();
    open.end(source::AGENT, SourceState::Skipped, no_agent, 0, |_| {}).unwrap();
    let state = |id: &str| open.setup().unwrap().sources.into_iter().find(|s| s.id == id).unwrap().state;
    assert_eq!(state(source::COMMITS), SourceState::Skipped);
    assert!(!open.wanted(source::JIRA) && !open.wanted(source::AGENT));

    // A repository with a commit, a tracker and an agent are there now.
    repo.commit("README.md", "Orders");
    let again = || {
        open.change(|r, _| {
            read_again(&mut r.setup.sources, r.setup.external, now_ms());
            Ok(())
        })
        .unwrap();
    };
    again();
    assert!(open.wanted(source::JIRA) && open.wanted(source::AGENT));
    assert!(!open.wanted(source::DOCS), "the person left it out");
    read_all(&open);
    assert_eq!(state(source::COMMITS), SourceState::Done);
    assert_eq!(open.review.lock().as_ref().unwrap().evidence.commits.len(), 1);

    open.end(source::AGENT, SourceState::Done, "It read the findings".into(), 0, |_| {}).unwrap();
    again();
    assert!(!open.wanted(source::AGENT), "its answer is not asked for again");
}

/// Gives the review a build and a test command, as the project's files would, and lets it be read.
fn commands(open: &Open, build: &str, tests: &str) {
    open.change(|r, rules| {
        r.facts().found_command(SetupCommand::Build, Some(build.into()), Some("orders.sln".into()));
        r.facts().found_command(SetupCommand::Tests, Some(tests.into()), Some("orders.sln".into()));
        r.setup.reading = true;
        r.setup.stopped = false;
        r.conclude(rules);
        Ok(())
    })
    .unwrap();
}

fn states(open: &Open) -> (TryState, TryState) {
    let facts = open.setup().unwrap().facts.unwrap();
    (facts.build.state, facts.tests.state)
}

const THREE_PASS: &str = "echo 'test result: ok. 3 passed; 0 failed; 0 ignored'";

#[cfg(unix)]
#[tokio::test]
async fn a_build_that_is_stopped_leaves_nothing_and_goes_on_after_a_restart() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let before = files(&repo.root());
    // Beside the project, never in it.
    let copy = repo.dir.path().join("app.worktrees").join("setup-main");
    {
        let d = discovery();
        let open = opened(&d, &repo);
        read_local(&open, &CancellationToken::new(), &|| {}).unwrap();
        commands(&open, "touch begun && sleep 60", THREE_PASS);
        let cancel = CancellationToken::new();
        let stop = async {
            while !copy.join("begun").exists() {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            assert_eq!(files(&repo.root()), before, "nothing is built in the person's folder");
            assert_eq!(states(&open), (TryState::Trying, TryState::Trying));
            assert_eq!(open.setup().unwrap().progress.as_deref(), Some("Building a copy of main"));
            cancel.cancel();
        };
        let both = async { tokio::join!(trying::while_reading(&open, &cancel, &|| {}), stop) };
        let (ended, ()) = tokio::time::timeout(Duration::from_secs(60), both).await.unwrap();
        assert_eq!(ended.as_ref().unwrap_err().kind, ErrorKind::Cancelled);
        open.ended(ended).unwrap();
        assert!(!copy.exists() && !repo.paths().data.join("setup-copy").exists());
        assert_eq!(
            git::text(&repo.root(), &["worktree", "list", "--porcelain"]).unwrap().matches("worktree ").count(),
            1
        );
        assert_eq!(states(&open), (TryState::NotTried, TryState::NotTried));
    }
    let d = discovery();
    let setup = d.current(&repo.paths()).unwrap().unwrap();
    assert!(setup.stopped && !setup.reading && setup.progress.is_none());
    assert!(setup.talk.iter().any(|l| l.text == "I stopped. What I read is kept."));

    let open = d.open(&repo.paths()).unwrap();
    commands(&open, "echo built", THREE_PASS);
    trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
    open.ended(Ok(())).unwrap();
    assert_eq!(states(&open), (TryState::Passed, TryState::Passed));
    let setup = open.setup().unwrap();
    assert!(!setup.stopped && !setup.reading);
    assert_eq!(setup.facts.unwrap().tests.total, Some(3));
    assert!(!copy.exists());
    assert_eq!(files(&repo.root()), before);

    // The same commit again: both results are known.
    let told = std::sync::atomic::AtomicBool::new(false);
    let tell = || told.store(true, std::sync::atomic::Ordering::Relaxed);
    trying::while_reading(&open, &CancellationToken::new(), &tell).await.unwrap();
    assert!(!told.into_inner(), "nothing is built twice");
}

#[cfg(unix)]
#[tokio::test]
async fn without_a_build_the_tests_are_not_run() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let d = discovery();
    let open = opened(&d, &repo);
    commands(&open, "echo 'no dish' && exit 3", THREE_PASS);
    trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
    assert_eq!(states(&open), (TryState::Failed, TryState::CanNotRun));
    let facts = open.setup().unwrap().facts.unwrap();
    assert_eq!(facts.build.note.as_deref(), Some("no dish"));
    assert_eq!(facts.tests.note.as_deref(), Some("The build fails, so the tests were not run."));
}

#[test]
fn a_copy_that_was_left_behind_is_removed_at_the_next_start() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let copy = repo.dir.path().join("app.worktrees").join("setup-main");
    let head = git::head(&repo.root()).unwrap();
    git::detached(&repo.root(), &copy, &head).unwrap();
    std::fs::create_dir_all(repo.paths().data).unwrap();
    // No process has this number.
    std::fs::write(repo.paths().data.join("setup-copy"), "0").unwrap();
    discovery().open(&repo.paths()).unwrap();
    assert!(!copy.exists() && !repo.paths().data.join("setup-copy").exists());
    assert!(repo.root().join("README.md").is_file());
}

#[test]
fn the_team_gets_cards_only_when_everything_is_read() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let d = discovery();
    let open = opened(&d, &repo);
    commands(&open, "echo built", THREE_PASS);
    let ticket = |label: &str, title: &str, mine: bool, assignee: &str| TicketFact {
        provider: "Jira".into(),
        label: label.into(),
        title: title.into(),
        state: "To Do".into(),
        open: true,
        mine,
        ties: vec![if mine { Tie::Assigned } else { Tie::Following }],
        assignee: Some(assignee.into()),
        created_ms: 1.0,
        updated_ms: now_ms(),
        ..Default::default()
    };
    let tickets = vec![
        ticket("ORD-733", "Refuse orders after closing", true, "Ida Holm"),
        ticket("ORD-806", "Show the queue", false, "Noor Bakr"),
    ];
    took(&open, source::JIRA, Ok(Read::Tickets { tickets, cut: false, total: Some(31) })).unwrap();
    let team = || open.setup().unwrap().found.iter().filter(|f| f.whose == FoundWhose::Team).count();
    assert_eq!(team(), 0, "it is still read");
    open.ended(Err(IdeError::cancelled())).unwrap();
    assert_eq!(team(), 0, "it was stopped");
    commands(&open, "echo built", THREE_PASS);
    open.ended(Ok(())).unwrap();
    let setup = open.setup().unwrap();
    let whose = |key: &str| setup.found.iter().find(|f| f.key.as_deref() == Some(key)).map(|f| f.whose);
    assert_eq!(whose("ORD-733"), Some(FoundWhose::Team));
    assert_ne!(whose("ORD-806"), Some(FoundWhose::Team), "somebody else has it");
    let counts = &setup.facts.as_ref().unwrap().tickets[0];
    assert_eq!((counts.mine, counts.others, counts.total), (2, 29, Some(31)));
    assert!(setup.talk.iter().any(|l| l.text.starts_with("I would start with ORD-733.")), "{:?}", setup.talk);
}

#[tokio::test]
async fn a_review_is_kept_after_the_start_and_forgotten_only_before_it() {
    let repo = Repo::sample();
    let d = discovery();
    let open = opened(&d, &repo);
    read_all(&open);
    let paths = repo.paths();
    std::fs::write(paths.data.join("sources.json"), "{}").unwrap();
    open.change(|r, _| {
        r.accept(Some(5.0));
        Ok(())
    })
    .unwrap();
    let setup = d.current(&paths).unwrap().unwrap();
    assert_eq!(setup.accepted_ms, Some(5.0));
    let edit = SetupEdit::Add { title: "Opening hours".into() };
    assert_eq!(d.edit(&paths, setup.revision, edit).unwrap_err().kind, ErrorKind::OutOfSync);
    assert_eq!(look::forget_review(&open).await.unwrap_err().kind, ErrorKind::OutOfSync);

    d.taken_back(&paths).unwrap();
    assert_eq!(d.current(&paths).unwrap().unwrap().accepted_ms, None);
    look::forget_review(&open).await.unwrap();
    assert_eq!(d.current(&paths).unwrap(), None);
    assert!(!paths.data.join(REVIEW).exists() && paths.data.join("sources.json").exists());
}

#[test]
fn what_is_known_of_the_project_is_filled_in() {
    let repo = Repo::sample();
    repo.write("CLAUDE.md", "Write tests first.\nKeep it small.\n");
    repo.write("docs/rules.md", "one\ntwo\nthree\n");
    let d = discovery();
    let open = opened(&d, &repo);
    read_all(&open);
    let facts = open.setup().unwrap().facts.unwrap();
    assert_eq!(facts.git, GitState::Ready);
    assert_eq!(facts.commits_read as usize, open.review.lock().as_ref().unwrap().evidence.commits.len());
    assert_eq!((facts.tests.command.as_deref(), facts.tests.from.as_deref()), (Some("npm test"), Some("package.json")));
    assert_eq!(facts.build.command, None);
    assert!(facts.left.iter().any(|l| l.here && l.uncommitted == 2), "{:?}", facts.left);
    let branches = open.review.lock().as_ref().unwrap().evidence.branches.clone();
    let named: Vec<_> = branches.iter().map(|b| (b.name.as_str(), b.ahead, b.mine)).collect();
    assert_eq!(named, [("staff-view", 1, true)]);

    let follow = |path: &str, on: bool| d.edit(&repo.paths(), 0, SetupEdit::Follow { path: path.into(), on });
    let lines = |setup: &Setup, path: &str| {
        let follows = &setup.facts.as_ref().unwrap().follows;
        follows.iter().find(|f| f.path == path).map(|f| f.lines)
    };
    assert_eq!(lines(&follow("docs/rules.md", true).unwrap(), "docs/rules.md"), Some(Some(3)));
    assert_eq!(lines(&follow("CLAUDE.md", false).unwrap(), "CLAUDE.md"), None);
    assert_eq!(lines(&follow("CLAUDE.md", true).unwrap(), "CLAUDE.md"), Some(Some(2)));
    assert!(follow("docs/nowhere.md", true).is_err());
    std::fs::write(repo.dir.path().join("outside.md"), "x").unwrap();
    assert!(follow("../outside.md", true).is_err());
}

#[test]
fn only_commits_of_the_person_are_their_work() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    repo.git(&["checkout", "-q", "-b", "original"]);
    let by = |name: &str, email: &str, message: &str| {
        repo.git(&["commit", "-q", "--allow-empty", "--author", &format!("{name} <{email}>"), "-m", message]);
    };
    by("Noor Bakr", "noor@example.com", "Print receipts #12");
    repo.git(&["checkout", "-q", "-b", "sync", "main"]);
    repo.git(&["merge", "-q", "--no-ff", "-m", "Merge the original, with #12", "original"]);
    let read = |login: Option<&str>| {
        let (root, cancel) = (repo.root(), CancellationToken::new());
        let main = history::bases("main", "main");
        let branches = history::branches(&root, None, &main, &HashSet::new(), login, &cancel).unwrap();
        let sync = branches.into_iter().find(|b| b.name == "sync").unwrap();
        let commits = history::commits(&root, None, &main, &HashSet::new(), login, &cancel).unwrap().0;
        let work = commits.iter().filter(|c| !c.landed && c.is_work()).count();
        (sync.ahead, sync.own, sync.mine, work)
    };
    assert_eq!(read(Some("ida")), (2, None, false, 1), "neither name nor address tells whose it is");
    repo.git(&["remote", "add", "origin", "git@github.com:ida/orders.git"]);
    repo.git(&["remote", "add", "upstream", "https://github.com/acme/orders"]);
    repo.git(&["update-ref", "refs/remotes/upstream/main", "original"]);
    assert_eq!(read(None), (2, None, false, 1), "nor that the other repository is somebody else's");
    assert_eq!(read(Some("acme")), (2, None, false, 1), "it is their own");
    assert_eq!(read(Some("ida")), (2, Some(0), false, 0), "a merge brings only what others wrote");

    // Made on GitHub, where the person has another name; and by an agent under its own name.
    by("Ida H", "7+ida@users.noreply.github.com", "Our logo");
    by("Claude", "agent@example.com", "Our colours");
    by("Noor Bakr", "8+noor@users.noreply.github.com", "Their logo");
    assert_eq!(read(None), (5, None, true, 4), "without the login nobody knows, so all may be theirs");
    assert_eq!(read(Some("Ida")), (5, Some(2), true, 2));
    repo.git(&["config", "user.name", "ida h"]);
    assert_eq!(read(Some("someone")), (5, Some(2), true, 2), "or by the name in Git");
    by("Ida H", "ida@example.org", "From the other computer");
    assert_eq!(read(Some("ida")), (6, Some(3), true, 3), "with any address");
}

/// A kept setup of version 2 with #1 of the person and #2 of nobody known, both in `acme/orders`,
/// the original of the fork `ida/orders`.
fn kept_by_an_older_version(repo: &Repo) -> PathBuf {
    repo.git(&["remote", "add", "origin", "git@github.com:ida/orders.git"]);
    let ticket = |n: u32| TicketFact {
        provider: "GitHub".into(),
        label: format!("#{n}"),
        title: format!("Wish {n}"),
        state: "Open".into(),
        open: true,
        ties: vec![Tie::Author],
        url: Some(format!("https://github.com/acme/orders/issues/{n}")),
        created_ms: 1.0,
        updated_ms: now_ms(),
        ..Default::default()
    };
    let open = opened(&discovery(), repo);
    took(&open, source::GITHUB, Ok(Read::Tickets { tickets: vec![ticket(1), ticket(2)], cut: false, total: None }))
        .unwrap();
    let file = repo.paths().data.join(REVIEW);
    let mut kept: serde_json::Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    kept["edition"] = 2.into();
    kept["evidence"]["tickets"][1]["ties"] = serde_json::json!([]);
    // The Lead does not propose it.
    let found = kept["setup"]["found"].as_array_mut().unwrap();
    let second = found.iter_mut().find(|f| f["title"] == "Wish 2").unwrap();
    second["order"] = serde_json::Value::Null;
    second["whose"] = "other".into();
    kept["planned"].as_array_mut().unwrap().retain(|id| id != "ticket:GitHub:#2");
    std::fs::write(&file, kept.to_string()).unwrap();
    file
}

fn titles(setup: &Setup) -> Vec<&str> {
    setup.found.iter().map(|f| f.title.as_str()).collect()
}

#[test]
fn a_kept_setup_loses_the_tickets_of_others_when_it_is_opened() {
    let repo = Repo::sample();
    let file = kept_by_an_older_version(&repo);
    let before = std::fs::read(&file).unwrap();
    // Without the remote of the original nobody can say that #2 is not the person's.
    let setup = discovery().current(&repo.paths()).unwrap().unwrap();
    assert_eq!(titles(&setup), ["Wish 1", "Wish 2"]);
    assert_eq!(std::fs::read(&file).unwrap(), before);

    repo.git(&["remote", "add", "upstream", "https://github.com/Acme/orders"]);
    let setup = discovery().current(&repo.paths()).unwrap().unwrap();
    assert_eq!(titles(&setup), ["Wish 1"]);
    assert_eq!(setup.facts.as_ref().unwrap().tickets[0].mine, 1);
    assert!(std::fs::read_to_string(&file).unwrap().contains("\"edition\":3"));

    // What went is said once, with the way back.
    let copy = file.with_file_name(BEFORE);
    let said = |setup: &Setup| setup.talk.iter().filter(|l| l.text.contains(&*copy.to_string_lossy())).count();
    assert_eq!(said(&setup), 1);
    assert_eq!(std::fs::read(&copy).unwrap(), before, "the setup as it was");
    assert_eq!(said(&discovery().current(&repo.paths()).unwrap().unwrap()), 1);

    // Put back, it stays, and the copy is never written again.
    let mut again: serde_json::Value = serde_json::from_slice(&before).unwrap();
    again["edits"] = serde_json::json!([{ "type": "add", "title": "Tips" }]);
    std::fs::write(&file, again.to_string()).unwrap();
    let setup = discovery().current(&repo.paths()).unwrap().unwrap();
    assert_eq!(titles(&setup), ["Wish 1", "Wish 2"]);
    assert_eq!(std::fs::read(&file).unwrap(), again.to_string().into_bytes());
    assert_eq!(std::fs::read(&copy).unwrap(), before);
}

#[cfg(unix)]
#[test]
fn a_kept_setup_stays_whole_when_no_copy_of_it_can_be_written() {
    use std::os::unix::fs::PermissionsExt;
    let repo = Repo::sample();
    let file = kept_by_an_older_version(&repo);
    repo.git(&["remote", "add", "upstream", "https://github.com/acme/orders"]);
    let before = std::fs::read(&file).unwrap();
    let folder = file.parent().unwrap();
    let mode = |m: u32| std::fs::set_permissions(folder, std::fs::Permissions::from_mode(m)).unwrap();
    mode(0o500);
    let setup = discovery().current(&repo.paths()).map(Option::unwrap);
    mode(0o700);
    assert_eq!(titles(&setup.unwrap()), ["Wish 1", "Wish 2"]);
    assert_eq!(std::fs::read(&file).unwrap(), before);
    assert!(!file.with_file_name(BEFORE).exists());
}

#[test]
fn a_tracker_that_could_not_be_read_takes_no_card_away() {
    let repo = Repo::sample();
    kept_by_an_older_version(&repo);
    let d = discovery();
    let open = d.open(&repo.paths()).unwrap();
    for read in [Read::Failed("no answer".into()), Read::NotSignedIn("no".into()), Read::NotUsed("no".into())] {
        took(&open, source::GITHUB, Ok(read)).unwrap();
        assert_eq!(titles(&open.setup().unwrap()), ["Wish 1", "Wish 2"]);
    }
    // One that is not used is left out until it is read again.
    open.progress(source::GITHUB, 0, None);
    // An answer that was cut says nothing of the ones it leaves out, also with none in it.
    took(&open, source::GITHUB, Ok(Read::Tickets { tickets: vec![], cut: true, total: None })).unwrap();
    assert_eq!(titles(&open.setup().unwrap()), ["Wish 1", "Wish 2"]);
    let third = TicketFact {
        label: "#3".into(),
        title: "Wish 3".into(),
        ..open.review.lock().as_ref().unwrap().evidence.tickets[0].clone()
    };
    took(&open, source::GITHUB, Ok(Read::Tickets { tickets: vec![third.clone()], cut: true, total: None })).unwrap();
    let setup = open.setup().unwrap();
    let mut all = titles(&setup);
    all.sort_unstable();
    assert_eq!(all, ["Wish 1", "Wish 2", "Wish 3"]);
    took(&open, source::GITHUB, Ok(Read::Tickets { tickets: vec![third], cut: false, total: None })).unwrap();
    assert_eq!(titles(&open.setup().unwrap()), ["Wish 3"], "a whole one decides");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_started_factory_is_byte_for_byte_the_same_after_its_setup_is_opened() {
    let repo = Repo::sample();
    let file = kept_by_an_older_version(&repo);
    repo.git(&["remote", "add", "upstream", "https://github.com/acme/orders"]);
    let mut kept: serde_json::Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    let setup: Setup = serde_json::from_value(kept["setup"].clone()).unwrap();
    kept["acceptedMs"] = 5.0.into();
    std::fs::write(&file, kept.to_string()).unwrap();
    let factory = Factory::activate(repo.paths(), setup).await.unwrap();
    factory.close().await.unwrap();
    drop(factory);

    // A copy of the record, which no connection that is still closing writes to.
    let paths = FactoryPaths { data: repo.dir.path().join("copy"), ..repo.paths() };
    std::fs::create_dir(&paths.data).unwrap();
    for entry in std::fs::read_dir(repo.paths().data).unwrap().map(|e| e.unwrap().path()).filter(|p| p.is_file()) {
        std::fs::copy(&entry, paths.data.join(entry.file_name().unwrap())).unwrap();
    }
    let bytes = |root: &Path| -> Vec<(PathBuf, Vec<u8>)> {
        files(root).into_iter().filter(|p| p.is_file()).map(|p| (p.clone(), std::fs::read(&p).unwrap())).collect()
    };
    let record = (bytes(&paths.data), bytes(&repo.root()));
    assert!(record.0.iter().any(|(p, _)| p.ends_with(REVIEW)) && record.0.len() > 1);
    let setup = discovery().current(&paths).unwrap().unwrap();
    assert_eq!(titles(&setup), ["Wish 1", "Wish 2"]);
    assert!((bytes(&paths.data), bytes(&repo.root())) == record, "a file was changed");
}

/// An open review of `repo` with the ticket ORD-733 of `https://jira.example.org`.
fn with_a_ticket(d: &Discovery, repo: &Repo) -> Setup {
    let open = opened(d, repo);
    let ticket = TicketFact {
        provider: "Jira".into(),
        label: "ORD-733".into(),
        title: "Refuse orders after closing".into(),
        state: "To Do".into(),
        open: true,
        mine: true,
        url: Some("https://jira.example.org/browse/ORD-733".into()),
        created_ms: 1.0,
        updated_ms: now_ms(),
        ..Default::default()
    };
    took(&open, source::JIRA, Ok(Read::Tickets { tickets: vec![ticket], cut: false, total: None })).unwrap();
    open.setup().unwrap()
}

const OWN_WORKFLOW: &str = "# Ours\nversion = 1\n\n[[stage]]\nid = \"build\"\nlabel = \"Build\"\n\n";

/// A project whose workflow file holds `own`, and its setup with a ticket.
fn with_workflow(own: Option<&str>) -> (Repo, Setup) {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    if let Some(own) = own {
        repo.write(workflow::FILE, own);
    }
    let setup = with_a_ticket(&discovery(), &repo);
    (repo, setup)
}

#[tokio::test]
async fn the_start_leaves_the_tickets_site_where_the_board_reads_it() {
    for own in [None, Some(OWN_WORKFLOW)] {
        let (repo, setup) = with_workflow(own);
        let text = || made::workflow_file(&repo.root()).unwrap();
        let shown = setup.files.iter().find(|f| f.path == workflow::FILE).expect("the person sees it before the start");
        assert_eq!((shown.exists, text().as_deref()), (own.is_some(), own), "nothing is written before the start");

        let factory = activated(&repo.paths(), repo.places(), setup.clone(), false).await.unwrap();
        assert_eq!(text().as_ref(), Some(&shown.text));
        assert!(shown.text.starts_with(own.unwrap_or("version = 1").trim_end()));
        let jira = workflow::Workflow::load(&repo.root()).unwrap().unwrap().jira.unwrap();
        assert_eq!((jira.base_url.as_str(), jira.project.as_str()), ("https://jira.example.org", "ORD"));
        let noted = made::read(&repo.paths().data).unwrap().site.unwrap();
        assert_eq!((noted.before.as_deref(), &noted.text), (own, &shown.text));

        // A second start is refused and leaves the list of the first.
        assert_eq!(
            activated(&repo.paths(), repo.places(), setup, false).await.err().unwrap().kind,
            ErrorKind::AlreadyExists
        );
        assert_eq!(made::read(&repo.paths().data).unwrap().site.as_ref(), Some(&noted));
        drop(factory);
        assert!(noted.take_back(&repo.root()).unwrap());
        assert_eq!(text().as_deref(), own, "to the last line end");
    }
}

#[tokio::test]
async fn a_stop_right_after_the_record_keeps_every_note_of_the_start() {
    for there in [false, true] {
        let (repo, setup) = with_workflow(None);
        let places = repo.places();
        if there {
            std::fs::create_dir_all(places.root.join(crate::factory::design::FOLDER)).unwrap();
            std::fs::create_dir_all(&places.worktrees).unwrap();
        }
        let site = trackers::site_change(&places.root, &setup);
        // The app ends as soon as the record is there.
        cut_off(&repo, setup).await;
        let made = made::read(&places.data).unwrap();
        assert_eq!((made.design, made.folder), (!there, !there), "only what was not there goes with an undo");
        assert_eq!(made.site, site);
        assert!(made.branches.is_empty() && made.copies.is_empty());
    }
}

/// The factory as an app left it that ended after the note and before the site was added to the file.
async fn cut_off(repo: &Repo, setup: Setup) {
    note_start(&repo.places(), trackers::site_change(&repo.root(), &setup)).unwrap();
    let factory = Factory::activate(repo.paths(), setup).await.unwrap();
    factory.close().await.unwrap();
}

/// What the factory said about the site after the project was opened again.
async fn opened_again(repo: &Repo) -> Vec<String> {
    let factory = Factory::open(repo.paths()).await.unwrap().unwrap();
    finish_site(&repo.paths(), &factory).await;
    let about = |s: &ide_factory::State| {
        let said = s.messages.iter().filter(|m| m.task.is_none() && m.text.contains("The Jira site"));
        said.map(|m| m.text.clone()).collect::<Vec<_>>()
    };
    let said = factory.read(about).await.unwrap();
    factory.close().await.unwrap();
    said
}

#[test]
fn a_stop_between_the_note_and_the_file_leaves_nothing_to_undo() {
    for own in [None, Some(OWN_WORKFLOW)] {
        let (repo, setup) = with_workflow(own);
        let (root, data) = (repo.root(), repo.paths().data);
        let text = || made::workflow_file(&root).unwrap();
        note_site(&data, trackers::site_change(&root, &setup)).unwrap();
        // The app ends here.
        let noted = made::read(&data).unwrap().site.expect("it is noted before the file is written");
        assert_eq!(text().as_deref(), own);
        assert_eq!(noted.now(&root).unwrap(), made::SiteNow::Gone);
        assert!(noted.take_back(&root).unwrap());
        assert_eq!(text().as_deref(), own);

        // Or right after the file, before anything else is noted.
        assert_eq!(write_site(&root, &data).unwrap(), None);
        assert_eq!(noted.now(&root).unwrap(), made::SiteNow::Ours);
        assert!(noted.take_back(&root).unwrap());
        assert_eq!(text().as_deref(), own);
    }
}

#[tokio::test]
async fn the_next_open_writes_the_site_a_cut_off_start_noted() {
    let (repo, setup) = with_workflow(Some(OWN_WORKFLOW));
    let text = || made::workflow_file(&repo.root()).unwrap();
    cut_off(&repo, setup).await;
    assert_eq!(text().as_deref(), Some(OWN_WORKFLOW));

    assert_eq!(opened_again(&repo).await, Vec::<String>::new());
    let noted = made::read(&repo.paths().data).unwrap().site.unwrap();
    assert_eq!(text().as_ref(), Some(&noted.text));
    assert!(workflow::Workflow::load(&repo.root()).unwrap().unwrap().jira.is_some());
    assert_eq!(noted.now(&repo.root()).unwrap(), made::SiteNow::Ours, "an undo takes it out");

    // The person takes it out by hand: it does not come back.
    repo.write(workflow::FILE, OWN_WORKFLOW);
    assert_eq!(opened_again(&repo).await, Vec::<String>::new());
    assert_eq!(text().as_deref(), Some(OWN_WORKFLOW));
}

#[tokio::test]
async fn a_workflow_file_that_changed_since_the_note_stays_and_it_is_said_once() {
    let (repo, setup) = with_workflow(Some(OWN_WORKFLOW));
    cut_off(&repo, setup).await;
    let mine = format!("{OWN_WORKFLOW}# Mine\n");
    repo.write(workflow::FILE, &mine);
    let said = opened_again(&repo).await;
    assert_eq!(said.len(), 1);
    let lines = said[0].split_once("```toml\n").unwrap().1.strip_suffix("\n```").unwrap();
    let added = workflow::Workflow::parse(&format!("{mine}\n{lines}\n")).unwrap().jira.unwrap();
    assert_eq!((added.base_url.as_str(), added.project.as_str()), ("https://jira.example.org", "ORD"));
    assert_eq!(made::workflow_file(&repo.root()).unwrap(), Some(mine));
    assert_eq!(opened_again(&repo).await, said, "not a second time");

    // The person named a site meanwhile: there is nothing to say.
    let (repo, setup) = with_workflow(Some(OWN_WORKFLOW));
    cut_off(&repo, setup).await;
    let named = format!("{OWN_WORKFLOW}[jira]\nbase_url = \"https://tickets.example.org\"\nproject = \"ORD\"\n");
    repo.write(workflow::FILE, &named);
    assert_eq!(opened_again(&repo).await, Vec::<String>::new());
    assert_eq!(made::workflow_file(&repo.root()).unwrap(), Some(named));
}

#[test]
fn a_workflow_file_that_names_a_site_or_cant_be_read_is_left_alone() {
    let named = "version = 1\n[jira]\nbase_url = \"https://tickets.example.org\"\nproject = \"ORD\"\n";
    for own in [named, "version = 9\n"] {
        let (repo, setup) = with_workflow(Some(own));
        assert!(!setup.files.iter().any(|f| f.path == workflow::FILE));
        assert_eq!(trackers::site_change(&repo.root(), &setup), None);
    }
}

#[test]
fn what_somebody_wrote_into_the_copy_is_saved_before_it_goes() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let data = repo.paths().data;
    let (copy, note) = (repo.dir.path().join("app.worktrees").join("setup-main"), data.join("setup-copy"));
    let first = git::head(&repo.root()).unwrap();
    git::detached(&repo.root(), &copy, &first).unwrap();
    // The branch went on without the commit of the copy.
    repo.git(&["commit", "-q", "--amend", "-m", "Orders again"]);
    std::fs::write(copy.join("notes.md"), "Ask Noor").unwrap();
    std::fs::write(copy.join("README.md"), "Changed by hand").unwrap();
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(&note, format!("0 {first}")).unwrap();

    // Without a place to save it, the copy stays.
    let recovered = data.join(crate::factory::saved::FOLDER);
    std::fs::write(&recovered, "in the way").unwrap();
    discovery().open(&repo.paths()).unwrap();
    assert_eq!(std::fs::read_to_string(copy.join("notes.md")).unwrap(), "Ask Noor");
    assert!(note.exists(), "the next start tries again");

    std::fs::remove_file(&recovered).unwrap();
    discovery().open(&repo.paths()).unwrap();
    assert!(!copy.exists() && !note.exists());
    let kept = |path: &str| std::fs::read_to_string(recovered.join("setup-main/files").join(path)).unwrap();
    assert_eq!((kept("notes.md").as_str(), kept("README.md").as_str()), ("Ask Noor", "Changed by hand"));
}

#[cfg(unix)]
#[tokio::test]
async fn the_folder_made_for_the_copy_goes_with_it_and_the_start_notes_its_own() {
    for there in [false, true] {
        let repo = Repo::new();
        repo.commit("README.md", "Orders");
        let places = repo.places();
        if there {
            std::fs::create_dir(&places.worktrees).unwrap();
        }
        let d = discovery();
        let open = opened(&d, &repo);
        commands(&open, "echo built", THREE_PASS);
        trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
        assert_eq!(states(&open), (TryState::Passed, TryState::Passed));
        assert_eq!(places.worktrees.exists(), there, "an empty folder of the person's stays");
        note_start(&places, None).unwrap();
        assert_eq!(made::read(&places.data).unwrap().folder, !there);
    }
}

#[test]
fn the_folder_of_the_copy_stays_when_anything_is_in_it() {
    for (mark, other) in [(" folder", true), (" folder", false), ("", false)] {
        let repo = Repo::new();
        repo.commit("README.md", "Orders");
        let places = repo.places();
        let (copy, head) = (places.worktrees.join("setup-main"), git::head(&repo.root()).unwrap());
        git::detached(&repo.root(), &copy, &head).unwrap();
        if other {
            std::fs::write(places.worktrees.join("notes.md"), "Ask Noor").unwrap();
        }
        std::fs::create_dir_all(&places.data).unwrap();
        std::fs::write(places.data.join("setup-copy"), format!("0 {head}{mark}")).unwrap();
        discovery().open(&repo.paths()).unwrap();
        assert!(!copy.exists() && !places.data.join("setup-copy").exists());
        assert_eq!(places.worktrees.exists(), other || mark.is_empty(), "{mark:?} {other}");
        assert_eq!(places.worktrees.join("notes.md").exists(), other);
    }
}

#[cfg(unix)]
#[tokio::test]
async fn a_copy_that_cant_be_saved_is_not_built_over() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let d = discovery();
    let open = opened(&d, &repo);
    let copy = repo.dir.path().join("app.worktrees").join("setup-main");
    let recovered = repo.paths().data.join(crate::factory::saved::FOLDER);
    std::fs::create_dir_all(&repo.paths().data).unwrap();
    std::fs::write(&recovered, "in the way").unwrap();
    commands(&open, "echo 'Ask Noor' > notes.md", THREE_PASS);
    trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
    assert!(copy.join("notes.md").exists(), "it was not removed");

    commands(&open, "echo built", THREE_PASS);
    trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
    assert_eq!(states(&open), (TryState::CanNotRun, TryState::CanNotRun));
    let why = open.setup().unwrap().facts.unwrap().build.note.unwrap();
    assert!(why.contains("could not be saved"), "{why}");
    assert!(copy.join("notes.md").exists());

    std::fs::remove_file(&recovered).unwrap();
    commands(&open, "echo built again", THREE_PASS);
    trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
    assert_eq!(states(&open), (TryState::Passed, TryState::Passed));
    assert!(!copy.exists() && recovered.join("setup-main/files/notes.md").exists());
}

#[test]
fn what_was_read_names_the_projects_tickets() {
    let named = named_tickets(&Evidence {
        branches: vec![ide_factory::setup::BranchFact { name: "ORD-815-allergens".into(), ..Default::default() }],
        commits: vec![ide_factory::setup::CommitFact {
            refs: vec!["#12".into(), "ORD-806".into()],
            ..Default::default()
        }],
        // Other work of the person's that they spoke of here.
        sessions: vec![ide_factory::setup::SessionFact { refs: vec!["HR-12".into()], ..Default::default() }],
        ..Default::default()
    });
    assert_eq!(named, ["ORD-806", "ORD-815"]);
}

#[test]
fn a_tracker_the_project_does_not_name_is_offered_and_its_old_tickets_go() {
    let repo = Repo::sample();
    let d = discovery();
    let open = opened(&d, &repo);
    let ticket = TicketFact {
        provider: "Jira".into(),
        label: "HR-12".into(),
        title: "Plan the holidays".into(),
        open: true,
        mine: true,
        ..Default::default()
    };
    took(&open, source::JIRA, Ok(Read::Tickets { tickets: vec![ticket], cut: false, total: Some(9) })).unwrap();
    assert!(open.setup().unwrap().found.iter().any(|f| f.title == "Plan the holidays"));
    open.change(|r, _| {
        r.source(source::JIRA).unwrap().state = SourceState::Waiting;
        Ok(())
    })
    .unwrap();
    took(&open, source::JIRA, Ok(Read::NotUsed(OFFERED.into()))).unwrap();
    let setup = open.setup().unwrap();
    assert!(setup.found.iter().all(|f| f.title != "Plan the holidays"));
    assert!(setup.facts.unwrap().tickets.is_empty());
    let added = |open: &Open| open.review.lock().as_ref().unwrap().has_added(source::JIRA);
    assert!(!open.wanted(source::JIRA) && !added(&open));

    d.edit(&repo.paths(), open.setup().unwrap().revision, SetupEdit::BringBack { source: source::JIRA.into() })
        .unwrap();
    assert!(open.wanted(source::JIRA) && added(&open));
    d.edit(&repo.paths(), open.setup().unwrap().revision, SetupEdit::Skip { source: source::JIRA.into() }).unwrap();
    assert!(!open.wanted(source::JIRA) && !added(&open));
}

#[test]
fn a_branch_is_under_way_only_by_what_the_persons_own_branch_has_not() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    repo.git(&["checkout", "-q", "-b", "daily"]);
    repo.commit("src/menu.ts", "Show the menu");
    repo.git(&["branch", "menu"]);
    repo.commit("src/tips.ts", "Count the tips");
    repo.git(&["checkout", "-q", "-b", "receipts"]);
    repo.commit("src/receipts.ts", "Print receipts");
    repo.git(&["checkout", "-q", "main"]);
    repo.commit("src/logo.ts", "Our logo");
    repo.git(&["checkout", "-q", "-b", "colours"]);
    repo.commit("src/colours.ts", "Our colours");
    // The same change as on `daily`, as after a rebase; alone, and with work of its own.
    repo.git(&["checkout", "-q", "-b", "menu-again", "main"]);
    repo.git(&["cherry-pick", "menu"]);
    repo.git(&["checkout", "-q", "-b", "allergens"]);
    repo.commit("src/allergens.ts", "Show the allergens");
    repo.git(&["checkout", "-q", "daily"]);

    let d = discovery();
    let open = opened(&d, &repo);
    read_all(&open);
    let review = open.review.lock().clone().unwrap();
    let project = &review.evidence.project;
    assert_eq!((project.branch.as_str(), project.here.as_str()), ("main", "daily"));
    let expected = [("allergens", 1), ("colours", 1), ("daily", 2), ("receipts", 1)];
    let mut ahead: Vec<_> = review.evidence.branches.iter().map(|b| (b.name.as_str(), b.ahead)).collect();
    ahead.sort_unstable();
    assert_eq!(ahead, expected);
    let mut under_way: Vec<_> =
        review.setup.found.iter().filter_map(|f| f.work.as_ref()).map(|w| (w.label.as_str(), w.commits)).collect();
    under_way.sort_unstable();
    assert_eq!(under_way, expected, "each is one card");
    assert_eq!(review.evidence.commits.iter().filter(|c| c.landed).count(), 2, "only what is on main is finished");

    let cancel = CancellationToken::new();
    repo.git(&["checkout", "-q", "--detach"]);
    assert_eq!(history::here(&repo.root(), None, "main", &cancel).unwrap(), "main", "on no branch");
}

/// `daily` is cut from main, has one branch merged into it and another that starts from it.
fn worked_from_daily() -> Repo {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    repo.git(&["checkout", "-q", "-b", "daily"]);
    repo.commit("src/menu.ts", "Show the menu");
    repo.git(&["checkout", "-q", "-b", "tips"]);
    repo.commit("src/tips.ts", "Count the tips");
    repo.git(&["checkout", "-q", "daily"]);
    repo.git(&["merge", "-q", "--no-ff", "-m", "Merge tips", "tips"]);
    repo.git(&["checkout", "-q", "-b", "receipts"]);
    repo.commit("src/receipts.ts", "Print receipts");
    repo.git(&["checkout", "-q", "daily"]);
    repo
}

fn proposed(repo: &Repo) -> Option<String> {
    history::proposed_branch(&repo.root(), None, &CancellationToken::new()).unwrap()
}

#[test]
fn a_branch_that_others_are_cut_from_and_merged_into_is_proposed() {
    let repo = worked_from_daily();
    assert_eq!(proposed(&repo).as_deref(), Some("daily"));
    repo.git(&["checkout", "-q", "receipts"]);
    assert_eq!(proposed(&repo).as_deref(), Some("main"), "nothing starts from that one");
    // It has all that was merged into `daily` with it, but `daily` was there first.
    repo.git(&["checkout", "-q", "-b", "printer", "daily"]);
    repo.commit("src/printer.ts", "Find the printer");
    repo.git(&["checkout", "-q", "receipts"]);
    assert_eq!(proposed(&repo).as_deref(), Some("main"), "cut from the branch that is worked from");
    repo.git(&["checkout", "-q", "daily"]);
    let later = Command::new("git")
        .arg("-C")
        .arg(repo.root())
        .args(["branch", "idle"])
        .env("GIT_COMMITTER_DATE", "@4000000000 +0000")
        .status();
    assert!(later.unwrap().success());
    repo.commit("src/table.ts", "Number the tables");
    assert_eq!(proposed(&repo).as_deref(), Some("daily"), "one that was only cut is no reason against it");
    repo.git(&["checkout", "-q", "main"]);
    repo.commit("src/logo.ts", "Our logo");
    repo.git(&["checkout", "-q", "daily"]);
    assert_eq!(proposed(&repo).as_deref(), Some("main"), "it lacks what is on main");
}

#[test]
fn a_feature_branch_is_not_proposed() {
    let repo = Repo::new();
    assert_eq!(proposed(&repo), None);
    repo.commit("README.md", "Orders");
    // Two that are merged into main, which the new branch has with it.
    for name in ["menu", "tips"] {
        repo.git(&["checkout", "-q", "-b", name]);
        repo.commit(&format!("src/{name}.ts"), name);
        repo.git(&["checkout", "-q", "main"]);
        repo.git(&["merge", "-q", "--no-ff", "-m", "Merge it", name]);
    }
    repo.git(&["checkout", "-q", "-b", "stack-1"]);
    assert_eq!(proposed(&repo).as_deref(), Some("main"), "just cut");
    // Changes that stand on each other.
    for name in ["stack-2", "stack-3", "stack-4"] {
        repo.commit(&format!("src/{name}.ts"), name);
        repo.git(&["checkout", "-q", "-b", name]);
    }
    assert_eq!(proposed(&repo).as_deref(), Some("main"));
}

#[test]
fn only_the_first_reading_proposes_a_branch() {
    let repo = worked_from_daily();
    let d = discovery();
    let open = opened(&d, &repo);
    let read = || {
        read_branches(&open, None, &CancellationToken::new(), &|| {}).unwrap();
        let setup = open.setup().unwrap();
        (setup.delegation.branch, setup.facts.unwrap().branch.unwrap())
    };
    let known = |ahead: u32| SetupBranch { main: "main".into(), here: "daily".into(), ahead };
    assert_eq!(read(), ("daily".to_owned(), known(3)));
    open.ended(Ok(())).unwrap();
    d.edit(&repo.paths(), 0, SetupEdit::SetBranch { branch: "main".into() }).unwrap();
    assert_eq!(read().0, "main", "it was chosen");

    // A setup from before there was a choice.
    let other = worked_from_daily();
    let d = discovery();
    let open = opened(&d, &other);
    open.change(|r, _| {
        r.evidence.project.branch = "main".into();
        Ok(())
    })
    .unwrap();
    read_branches(&open, None, &CancellationToken::new(), &|| {}).unwrap();
    assert_eq!(open.setup().unwrap().delegation.branch, "main");
}

#[cfg(unix)]
#[tokio::test]
async fn the_proof_follows_the_chosen_branch() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    repo.git(&["checkout", "-q", "-b", "daily"]);
    repo.commit("src/menu.ts", "Show the menu");
    repo.git(&["checkout", "-q", "-b", "receipts"]);
    repo.commit("src/receipts.ts", "Print receipts");
    let d = discovery();
    let open = opened(&d, &repo);
    let read = || read_local(&open, &CancellationToken::new(), &|| {}).unwrap();
    let ahead = || {
        let branches = open.review.lock().as_ref().unwrap().evidence.branches.clone();
        let mut all: Vec<_> = branches.into_iter().map(|b| (b.name, b.ahead)).collect();
        all.sort();
        all
    };
    let branch = || open.setup().unwrap().facts.unwrap().branch.unwrap();
    read();
    assert_eq!(branch(), SetupBranch { main: "main".into(), here: "receipts".into(), ahead: 2 });
    assert_eq!(ahead(), [("receipts".to_owned(), 2)]);
    // Only what `daily` has makes it pass.
    commands(&open, "test -f src/menu.ts", THREE_PASS);
    trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
    assert_eq!(states(&open).0, TryState::Failed);

    let choose = |branch: &str| d.edit(&repo.paths(), 0, SetupEdit::SetBranch { branch: branch.into() });
    assert_eq!(choose("daily").unwrap_err().kind, ErrorKind::Unavailable, "it is still read");
    open.ended(Ok(())).unwrap();
    assert_eq!(choose("nowhere").unwrap_err().message, "There is no branch nowhere here");
    let setup = choose("daily").unwrap();
    assert_eq!(setup.delegation.branch, "daily");
    assert_eq!(states(&open), (TryState::NotTried, TryState::NotTried));
    assert!(open.wanted(source::COMMITS));

    read();
    assert_eq!(branch(), SetupBranch { main: "main".into(), here: "receipts".into(), ahead: 1 });
    assert_eq!(ahead(), [("receipts".to_owned(), 1)]);
    commands(&open, "test -f src/menu.ts", THREE_PASS);
    trying::while_reading(&open, &CancellationToken::new(), &|| {}).await.unwrap();
    assert_eq!(states(&open), (TryState::Passed, TryState::Passed));
    open.ended(Ok(())).unwrap();

    choose("receipts").unwrap();
    read();
    assert!(ahead().is_empty(), "the factory's own branch is no work under way");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_setup_for_another_machine_is_refused_and_the_kept_one_stays() {
    let repo = Repo::sample();
    let host = hosted(&repo);
    let d = discovery();
    let open = opened(&d, &repo);
    read_all(&open);
    let (paths, before) = (repo.paths(), open.setup());
    let kept = std::fs::read(paths.data.join(REVIEW)).unwrap();
    for idea in [None, Some("A menu for the kitchen".to_owned())] {
        let start = SetupStart { idea, kind: None, sources: None, host: Some("kitchen.example.test".into()) };
        let refused = d.start(&host, "main", &paths, start).await.unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Unavailable);
        assert_eq!(
            refused.message,
            "The factory lives where the project is. Open the project on kitchen.example.test to set it up there."
        );
        assert_eq!(d.current(&paths).unwrap(), before);
        assert_eq!(std::fs::read(paths.data.join(REVIEW)).unwrap(), kept);
    }
    assert!(open.reading.lock().is_none());
    host.close_project("main");
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_reading_that_is_just_being_stopped_goes_on_when_asked() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let host = hosted(&repo);
    let d = discovery();
    let paths = repo.paths();
    // Neither the conversations nor the agent of this computer.
    let start = |name: Option<String>| SetupStart {
        idea: None,
        kind: None,
        sources: Some(vec![source::COMMITS.into(), source::CHECKS.into()]),
        host: name,
    };
    let open = d.open(&paths).unwrap();
    *open.review.lock() = Some(Review::new(&start(None), host_info(), Machine::default(), &open.kinds).unwrap());
    let command = |which: SetupCommand, line: &str| {
        d.edit(&paths, 0, SetupEdit::Command { which, line: line.into() }).unwrap();
    };
    command(SetupCommand::Build, "touch begun && sleep 60");
    command(SetupCommand::Tests, THREE_PASS);
    // The name of this machine is no other machine.
    let first = d.start(&host, "main", &paths, start(Some(this_host(&host).name))).await.unwrap();
    assert!(first.reading && !first.stopped);
    let begun = repo.places().worktrees.join("setup-main").join("begun");
    until("the build", || begun.exists()).await;
    command(SetupCommand::Build, "echo built");

    d.cancel(&paths).unwrap();
    let stopped = d.current(&paths).unwrap().unwrap();
    assert!(stopped.stopped && !stopped.reading && stopped.progress.is_none(), "a reload says the same as the page");
    let again = d.start(&host, "main", &paths, start(None)).await.unwrap();
    assert!(again.reading && !again.stopped);
    until("the end of the reading", || open.reading.lock().is_none()).await;
    let setup = open.setup().unwrap();
    assert!(!setup.reading && !setup.stopped && setup.error.is_none(), "{:?}", setup.error);
    assert_eq!(states(&open), (TryState::Passed, TryState::Passed));
    host.close_project("main");
}

#[test]
fn a_stop_that_came_too_late_leaves_a_whole_plan() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let d = discovery();
    let open = opened(&d, &repo);
    commands(&open, "echo built", THREE_PASS);
    d.cancel(&repo.paths()).unwrap();
    assert!(open.setup().unwrap().stopped);
    open.ended(Ok(())).unwrap();
    assert!(!open.setup().unwrap().stopped);
    d.cancel(&repo.paths()).unwrap();
    assert!(!open.setup().unwrap().stopped, "nothing was read any more");
}

/// A review of `repo` that can be started: the team has the ticket ORD-733.
fn ready(d: &Discovery, repo: &Repo) -> (Arc<Open>, u32) {
    with_a_ticket(d, repo);
    let open = d.open(&repo.paths()).unwrap();
    open.ended(Ok(())).unwrap();
    let revision = open.setup().unwrap().revision;
    open.review.lock().as_ref().unwrap().acceptable(revision).unwrap();
    (open, revision)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn nothing_starts_without_a_repository_or_a_first_commit() {
    let no_repository = "The project is not in Git yet. Create a repository first.";
    for (git, why) in [(false, no_repository), (true, "Nothing is committed yet. Make the first commit first.")] {
        let repo = Repo::new();
        repo.write("index.html", "<h1>Orders</h1>");
        if !git {
            std::fs::remove_dir_all(repo.root().join(".git")).unwrap();
        }
        let host = hosted(&repo);
        let d = discovery();
        let (open, revision) = ready(&d, &repo);
        let paths = repo.paths();
        let before = (open.setup(), files(&paths.root), files(&paths.data));
        let refused = d.accept(&host, "main", &paths, revision, false).await.err().unwrap();
        assert_eq!((refused.kind, refused.message.as_str()), (ErrorKind::Unavailable, why));
        assert_eq!((open.setup(), files(&paths.root), files(&paths.data)), before, "nothing is written");
        assert!(!repo.places().worktrees.exists());
        host.close_project("main");
    }
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_build_that_does_not_stop_ends_later_and_changes_nothing_of_the_start() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let host = hosted(&repo);
    let d = discovery();
    let (open, _) = ready(&d, &repo);
    commands(&open, "touch begun && until [ -e go ]; do sleep 0.05; done", THREE_PASS);
    open.ended(Ok(())).unwrap();
    // Nobody can stop this one.
    let late = {
        let open = open.clone();
        tokio::spawn(async move { trying::while_reading(&open, &CancellationToken::new(), &|| {}).await })
    };
    let (paths, places) = (repo.paths(), repo.places());
    let copy = places.worktrees.join("setup-main");
    until("the build", || copy.join("begun").exists()).await;

    let revision = open.setup().unwrap().revision;
    let factory = d.accept(&host, "main", &paths, revision, false).await.unwrap();
    assert!(copy.exists() && !late.is_finished(), "the start did not wait for it");
    let made = made::read(&places.data).unwrap();
    assert!(made.folder, "the folder was made for the copy, so an undo takes it out");
    assert!(made.site.is_some());
    // The team's first copy, beside the one that is still there.
    let own = places.worktrees.join("check-1");
    made::copy(&places.data, &own, false).unwrap();
    git::detached(&places.root, &own, &git::head(&places.root).unwrap()).unwrap();
    let list = std::fs::read(places.data.join(made::FILE)).unwrap();
    let (setup, state) = (open.setup(), factory.read(ide_factory::State::clone).await.unwrap());

    std::fs::write(copy.join("go"), "").unwrap();
    tokio::time::timeout(Duration::from_secs(60), late).await.unwrap().unwrap().unwrap();
    assert!(!copy.exists() && !places.data.join("setup-copy").exists());
    assert_eq!(std::fs::read(places.data.join(made::FILE)).unwrap(), list);
    assert_eq!(open.setup(), setup, "its result is no news for a plan that was started");
    let now = factory.read(ide_factory::State::clone).await.unwrap();
    assert_eq!((now.revision, now.messages.len()), (state.revision, state.messages.len()));
    assert!(own.join("README.md").exists());
    assert_eq!(git::head(&own).unwrap(), git::head(&places.root).unwrap());
    drop(factory);
    host.close_project("main");
}

#[test]
fn a_folder_the_start_took_over_stays_when_the_copy_goes() {
    let repo = Repo::new();
    repo.commit("README.md", "Orders");
    let places = repo.places();
    let (copy, head) = (places.worktrees.join("setup-main"), git::head(&repo.root()).unwrap());
    git::detached(&repo.root(), &copy, &head).unwrap();
    std::fs::create_dir_all(&places.data).unwrap();
    std::fs::write(places.data.join("setup-copy"), format!("0 {head} folder")).unwrap();
    note_start(&places, None).unwrap();
    discovery().open(&repo.paths()).unwrap();
    assert!(!copy.exists() && !places.data.join("setup-copy").exists());
    assert!(places.worktrees.exists(), "the team may be about to make its first copy in it");
    assert!(made::read(&places.data).unwrap().folder);
}
