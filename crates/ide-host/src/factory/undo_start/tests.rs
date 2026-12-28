use super::super::reading::copies;
use super::super::versions::tests::{Project, commit, git_in, project};
use super::super::workspace::{self, Wanted};
use super::*;
use ide_core::IpcPath;
use ide_factory::state::TaskRecord;
use ide_factory::{Candidate, CandidateState, Drawings, TaskState, WorkspaceState};

const REFS: &str = "refs/openidea/factory/";

/// A started factory with task 1 in its worktree, and things of the person that look like its own.
struct Started {
    p: Project,
    places: Places,
    written: HashMap<String, Vec<String>>,
    /// The worktree of task 1.
    at: PathBuf,
    /// The person's own worktree, beside the ones of the factory.
    mine: PathBuf,
}

fn effect(kind: EffectKind, attempts: u32) -> Effect {
    Effect {
        id: "e".into(),
        kind,
        task: Some(1),
        at_ms: 0.0,
        attempts,
        started_ms: None,
        interrupted: false,
        due_ms: 0.0,
    }
}

fn candidate(commit: &str) -> Candidate {
    Candidate {
        letter: "A".into(),
        round: 1,
        commit: commit.into(),
        base: "main".into(),
        branch: "factory/1".into(),
        by: "builder-1".into(),
        at_ms: 1.0,
        files: 1,
        added: 1,
        removed: 0,
        state: CandidateState::Testing,
        note: None,
    }
}

impl Started {
    fn new() -> Self {
        Self::after(|_| {})
    }

    /// `noted` is what happens before the factory begins its list.
    fn after(noted: impl FnOnce(&Places)) -> Self {
        let mut p = project();
        // The fixture has an agreement in its history; here there is none before the start.
        git_in(&p.root, &["rm", "-r", "-q", AGREEMENT]);
        git_in(&p.root, &["commit", "-q", "-m", "without an agreement"]);
        let places = Places {
            root: p.root.clone(),
            data: p.dir.path().join("data"),
            worktrees: p.worktrees.clone(),
            tag: String::new(),
        };
        std::fs::create_dir_all(&places.data).unwrap();
        noted(&places);
        made::begin(&places).unwrap();
        p.state.started_ms = Some(1.0);
        p.state.delegation.branch = "main".into();
        p.state.delegation.own_files = OwnFiles::KeptOut;

        // The person's branch and worktree.
        git_in(&p.root, &["branch", "factory/x"]);
        let mine = p.worktrees.join("factory-mine");
        git_in(&p.root, &["worktree", "add", "-q", "-b", "csv-export", mine.to_str().unwrap()]);
        std::fs::write(mine.join("a.txt"), "half done\n").unwrap();

        let wanted = Wanted {
            task: 1,
            path: None,
            branch: None,
            start: None,
            patch: None,
            ticket: None,
            pull_request: false,
            base: "main".into(),
            repository: None,
        };
        let at = workspace::of_task(&places, &wanted).unwrap();
        let mut task = TaskRecord::new(1, "Refuse late orders", 0.0);
        task.card.state = TaskState::Building;
        task.card.ticket = Some("ORD-733".into());
        task.workspace.path = Some(IpcPath(at.clone()));
        task.workspace.branch = Some("factory/1".into());
        task.workspace.state = WorkspaceState::Ready;
        p.state.tasks.insert(1, task);

        let mut written = HashMap::new();
        for (path, text) in [("factory.toml", "format = 1\n"), ("plan.md", "# The plan\n")] {
            let file = p.root.join(AGREEMENT).join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
            written.insert(path.to_owned(), vec![files::digest(text)]);
        }
        landing::keep_own_files(&p.root, OwnFiles::KeptOut).unwrap();
        Self { p, places, written, at, mine }
    }

    /// The Builder handed over candidate A.
    fn hand_over(&mut self) -> String {
        std::fs::write(self.at.join("a.txt"), "two\n").unwrap();
        let tip = commit(&self.at, "Refuse late orders");
        versions::keep_candidate(&self.places, 1, "A", &tip).unwrap();
        self.p.state.tasks.get_mut(&1).unwrap().candidates.push(candidate(&tip));
        tip
    }

    fn plan(&self, look: &Look) -> Journal {
        let made = made::read(&self.places.data).unwrap();
        plan(&self.places, &self.p.state, &made, self.written.clone(), look).unwrap()
    }

    fn run(&self, look: &Look) -> BTreeSet<String> {
        self.carry_out(self.plan(look)).kept
    }

    fn carry_out(&self, mut journal: Journal) -> Left {
        write_journal(&self.places.data, &journal).unwrap();
        for step in STEPS {
            take(&self.places, &mut journal, step).unwrap();
        }
        Left::of(journal)
    }

    /// Where the files of the copy `name` are saved.
    fn recovered(&self, name: &str) -> PathBuf {
        self.places.data.join(saved::FOLDER).join(name)
    }

    fn name(&self) -> String {
        self.at.file_name().unwrap().to_string_lossy().into_owned()
    }

    fn branches(&self) -> String {
        git_in(&self.p.root, &["for-each-ref", "--format=%(refname:short)", "refs/heads"])
    }

    fn refs(&self) -> String {
        git_in(&self.p.root, &["for-each-ref", "--format=%(refname)", REFS])
    }

    fn persons_things_are_there(&self) {
        assert_eq!(std::fs::read_to_string(self.mine.join("a.txt")).unwrap(), "half done\n");
        assert_eq!(git_in(&self.mine, &["branch", "--show-current"]), "csv-export");
        let all = self.branches();
        assert!(["factory/x", "csv-export", "main"].iter().all(|b| all.lines().any(|l| l == *b)), "{all}");
        assert_eq!(std::fs::read_to_string(self.p.root.join("own.txt")).unwrap(), "own\n");
    }
}

fn agents(files: &[&str]) -> Look {
    let files = files.iter().map(|f| (*f).to_owned()).collect();
    Look { wrote: BTreeMap::from([(1, Wrote::Only(files))]), open: Vec::new() }
}

#[test]
fn everything_of_the_start_goes_and_everything_of_the_person_stays() {
    let mut s = Started::new();
    s.hand_over();
    // What the Builder is at, a Tester's copy with what its check left, and an edit of the person.
    std::fs::write(s.at.join("b.txt"), "in work\n").unwrap();
    let check = s.places.worktrees.join("check-1");
    made::copy(&s.places.data, &check, false).unwrap();
    git_in(&s.p.root, &["worktree", "add", "-q", "--detach", check.to_str().unwrap(), "factory/1"]);
    std::fs::write(check.join("report.txt"), "left by a check\n").unwrap();
    std::fs::write(s.p.root.join(AGREEMENT).join("plan.md"), "# My plan\n").unwrap();

    let promised = s.plan(&agents(&["b.txt"]));
    assert_eq!(promised.kept, BTreeSet::from([format!("{AGREEMENT}/plan.md")]));
    assert!(s.at.exists() && !s.refs().is_empty(), "looking changes nothing");
    let line = shown(&s.p.state, &promised, true);
    assert_eq!(line.removes[1].text, "The team's 2 copies of the project");
    assert_eq!(line.removes[1].meta.as_deref(), Some("With what it wrote there for ORD-733"));

    assert_eq!(s.run(&agents(&["b.txt"])), promised.kept);
    s.persons_things_are_there();
    assert_eq!(std::fs::read_to_string(s.p.root.join(AGREEMENT).join("plan.md")).unwrap(), "# My plan\n");
    assert!(!s.p.root.join(AGREEMENT).join("factory.toml").exists());
    assert!(!s.at.exists() && !check.exists());
    assert_eq!(std::fs::read_to_string(s.recovered("check-1").join("files/report.txt")).unwrap(), "left by a check\n");
    for name in ["check-1", s.name().as_str()] {
        assert_eq!(Kind::of(&s.recovered(name)), Some(Kind::Start), "{name}: no clean-up takes it");
    }
    assert_eq!(std::fs::read_to_string(s.recovered(&s.name()).join("files/b.txt")).unwrap(), "in work\n");
    assert_eq!((s.branches().as_str(), s.refs().as_str()), ("csv-export\nfactory/x\nmain", ""));
    assert_eq!(git_in(&s.p.root, &["worktree", "list", "--porcelain"]).matches("worktree ").count(), 2);
    let exclude = std::fs::read_to_string(s.p.root.join(".git/info/exclude")).unwrap_or_default();
    assert!(!exclude.contains(AGREEMENT), "{exclude}");
}

#[test]
fn the_files_about_repositories_are_no_longer_kept_out() {
    let mut s = Started::new();
    s.hand_over();
    s.p.state.delegation.own_files = OwnFiles::InHistory;
    landing::keep_own_files(&s.p.root, OwnFiles::InHistory).unwrap();
    landing::keep_knowledge(&s.p.root, OwnFiles::InHistory, OwnFiles::KeptOut).unwrap();
    let exclude = || std::fs::read_to_string(s.p.root.join(".git/info/exclude")).unwrap_or_default();
    assert!(exclude().contains(AGREEMENT));
    s.run(&agents(&[]));
    assert!(!exclude().contains(AGREEMENT), "{}", exclude());
}

/// An agent is in the middle of a turn, so whatever is there counts as its work.
fn mid_turn() -> Look {
    Look { wrote: BTreeMap::from([(1, Wrote::Everything)]), open: Vec::new() }
}

#[test]
fn an_edit_made_during_a_turn_survives_as_a_patch_and_as_files() {
    let mut s = Started::new();
    let tip = s.hand_over();
    // The person's edit of a tracked file, a new file in a folder, a picture and a deleted file.
    std::fs::write(s.at.join("a.txt"), "two\nmine\n").unwrap();
    std::fs::create_dir_all(s.at.join("notes")).unwrap();
    std::fs::write(s.at.join("notes/late orders.md"), "Ask Noor.\n").unwrap();
    std::fs::write(s.at.join("plate.bin"), [0u8, 159, 146, 150, 0, 10]).unwrap();
    std::fs::remove_file(s.at.join("own.txt")).unwrap();

    let journal = s.plan(&mid_turn());
    let folder = s.recovered(&s.name());
    let wanted = Saved { from: s.at.clone(), folder: folder.clone(), files: 4 };
    assert_eq!(journal.copies[0].saved, Some(wanted.clone()));
    let said = format!("4 uncommitted files in shop.worktrees/{} are saved to {}", s.name(), folder.display());
    let line = shown(&s.p.state, &journal, true).stays.pop().unwrap();
    assert_eq!((line.kind, line.text.as_str()), (StartUndoKind::Copies, said.as_str()));
    assert_eq!(line.meta, Some(folder.display().to_string()));
    assert!(!folder.exists(), "looking changes nothing");

    let left = s.carry_out(journal);
    assert_eq!((left.kept.len(), left.saved.as_slice()), (0, [wanted].as_slice()));
    assert_eq!(left.said(&BTreeSet::new()), Some(format!("{said}.")));
    assert!(!s.at.exists());
    s.persons_things_are_there();

    // Everything is back once the patch is applied to the commit it names.
    let about: serde_json::Value = serde_json::from_slice(&std::fs::read(folder.join("about.json")).unwrap()).unwrap();
    assert_eq!((about["commit"].as_str(), about["branch"].as_str()), (Some(tip.as_str()), Some("factory/1")));
    let again = s.p.dir.path().join("again");
    git_in(&s.p.root, &["worktree", "add", "-q", "--detach", again.to_str().unwrap(), &tip]);
    git_in(&again, &["apply", folder.join("changes.patch").to_str().unwrap()]);
    assert_eq!(std::fs::read_to_string(again.join("a.txt")).unwrap(), "two\nmine\n");
    assert!(!again.join("own.txt").exists());
    let kept = |path: &str| std::fs::read(folder.join("files").join(path)).unwrap();
    assert_eq!(kept("a.txt"), b"two\nmine\n");
    assert_eq!(kept("notes/late orders.md"), b"Ask Noor.\n");
    assert_eq!(kept("plate.bin"), [0u8, 159, 146, 150, 0, 10]);

    // The rest of the factory's folder goes; what was saved does not.
    clear_data(&s.places.data).unwrap();
    assert!(folder.join("about.json").exists());
}

#[test]
fn a_failed_save_keeps_the_worktree() {
    let mut s = Started::new();
    s.hand_over();
    std::fs::write(s.at.join("b.txt"), "mine\n").unwrap();
    let journal = s.plan(&mid_turn());
    // Nothing can be written where the files should go.
    std::fs::write(s.places.data.join(saved::FOLDER), "in the way").unwrap();
    let left = s.carry_out(journal);
    assert_eq!(left.kept, BTreeSet::from([s.at.display().to_string(), "factory/1".into()]));
    assert!(left.saved.is_empty());
    assert_eq!(std::fs::read_to_string(s.at.join("b.txt")).unwrap(), "mine\n");
    assert!(s.branches().contains("factory/1"));
    assert!(left.said(&BTreeSet::new()).unwrap().starts_with("These stay, because they may be yours: "));
}

#[test]
fn a_save_that_was_cut_off_is_made_again() {
    let s = Started::new();
    std::fs::write(s.at.join("b.txt"), "mine\n").unwrap();
    let journal = s.plan(&mid_turn());
    let part = s.recovered(&format!(".{}.part", s.name()));
    std::fs::create_dir_all(part.join("files")).unwrap();
    std::fs::write(part.join("files/b.txt"), "mi").unwrap();
    assert!(s.carry_out(journal).kept.is_empty());
    assert!(!part.exists());
    assert_eq!(std::fs::read_to_string(s.recovered(&s.name()).join("files/b.txt")).unwrap(), "mine\n");

    // Cut off while the copy was deleted: what is left of it says nothing any more.
    let s = Started::new();
    std::fs::write(s.at.join("b.txt"), "mine\n").unwrap();
    let mut journal = s.plan(&mid_turn());
    let copy = &mut journal.copies[0];
    saved::save(copy.saved.as_ref().unwrap(), Kind::Start).unwrap();
    std::fs::rename(&copy.path, &copy.aside).unwrap();
    std::fs::remove_file(copy.aside.join("a.txt")).unwrap();
    copy.checked = true;
    let aside = copy.aside.clone();
    let left = s.carry_out(journal);
    assert!(left.kept.is_empty() && !aside.exists());
    assert_eq!(left.saved.len(), 1, "it is still told where the files are");
}

#[test]
fn what_is_written_while_the_copy_is_moved_brings_it_back() {
    let s = Started::new();
    std::fs::write(s.at.join("b.txt"), "mine\n").unwrap();
    let mut journal = s.plan(&mid_turn());
    let copy = journal.copies[0].clone();
    saved::save(copy.saved.as_ref().unwrap(), Kind::Start).unwrap();
    std::fs::rename(&copy.path, &copy.aside).unwrap();
    std::fs::write(copy.aside.join("b.txt"), "mine, and more\n").unwrap();
    take(&s.places, &mut journal, Step::Copies).unwrap();
    assert_eq!(std::fs::read_to_string(s.at.join("b.txt")).unwrap(), "mine, and more\n");
    assert!(!copy.aside.exists() && journal.kept.contains(&s.at.display().to_string()));
    assert_eq!(git_in(&s.at, &["branch", "--show-current"]), "factory/1", "it is a worktree as before");
}

#[test]
fn a_check_copy_with_a_commit_of_its_own_stays() {
    let mut s = Started::new();
    s.hand_over();
    let check = s.places.worktrees.join("check-1");
    made::copy(&s.places.data, &check, false).unwrap();
    git_in(&s.p.root, &["worktree", "add", "-q", "--detach", check.to_str().unwrap(), "factory/1"]);
    std::fs::write(check.join("own.txt"), "mine\n").unwrap();
    commit(&check, "My own fix");
    assert_eq!(s.run(&agents(&[])), BTreeSet::from([check.display().to_string()]));
    assert_eq!(std::fs::read_to_string(check.join("own.txt")).unwrap(), "mine\n");
}

#[test]
fn the_site_the_start_named_goes_unless_the_person_changed_the_file() {
    const SITE: &str = "\n\n[jira]\nbase_url = \"https://jira.example.org\"\nproject = \"ORD\"\n";
    let start = |before: Option<&str>, written: bool| {
        let wanted = format!("{}{SITE}", before.map_or("version = 1", str::trim_end));
        let s = Started::after(|places| {
            let file = places.root.join(workflow::FILE);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            if let Some(text) = before {
                std::fs::write(&file, text).unwrap();
            }
            made::tests::note(&places.data, before, &wanted);
        });
        let file = s.p.root.join(workflow::FILE);
        if written {
            std::fs::write(&file, &wanted).unwrap();
        }
        (s, file)
    };
    let named = |before| start(before, true);
    let own = "# Ours\nversion = 1\n";
    let removes = |s: &Started| shown(&s.p.state, &s.plan(&agents(&[])), true).removes.pop().unwrap().text;

    let (s, file) = named(None);
    assert_eq!(removes(&s), "The file .openidea/workflow.toml");
    assert!(s.run(&agents(&[])).is_empty());
    assert!(!file.exists());

    let (s, file) = named(Some(own));
    assert_eq!(removes(&s), "The Jira site the start added to .openidea/workflow.toml");
    assert!(s.run(&agents(&[])).is_empty());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), own);

    // The app stopped between the note and the file: there is nothing to take back or to name.
    for before in [None, Some(own)] {
        let (s, file) = start(before, false);
        assert_eq!(removes(&s), "The board and its record");
        assert!(s.run(&agents(&[])).is_empty());
        assert_eq!(std::fs::read_to_string(&file).ok().as_deref(), before);
    }

    for before in [None, Some(own)] {
        // Before the undo was asked for, and after it was decided.
        for late in [false, true] {
            let (s, file) = named(before);
            let early = late.then(|| s.plan(&agents(&[])));
            let mine = format!("{}# mine\n", std::fs::read_to_string(&file).unwrap());
            std::fs::write(&file, &mine).unwrap();
            let left = s.carry_out(early.unwrap_or_else(|| s.plan(&agents(&[]))));
            assert_eq!(left.kept, BTreeSet::from([workflow::FILE.to_owned()]));
            assert_eq!(std::fs::read_to_string(&file).unwrap(), mine);
        }
    }
}

#[test]
fn a_step_that_was_cut_off_runs_again() {
    for cut in 0..=STEPS.len() {
        let mut s = Started::new();
        s.hand_over();
        write_journal(&s.places.data, &s.plan(&agents(&[]))).unwrap();
        for step in &STEPS[..cut] {
            take(&s.places, &mut read_journal(&s.places.data).unwrap().unwrap(), *step).unwrap();
        }
        // The next host has only what is written down.
        let mut journal = read_journal(&s.places.data).unwrap().unwrap();
        for step in STEPS {
            take(&s.places, &mut journal, step).unwrap();
        }
        assert!(journal.kept.is_empty(), "after {cut}: {:?}", journal.kept);
        assert!(!s.at.exists() && !s.p.root.join(AGREEMENT).exists(), "after {cut}");
        assert_eq!((s.branches().as_str(), s.refs().as_str()), ("csv-export\nfactory/x\nmain", ""), "after {cut}");
        s.persons_things_are_there();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_copies_of_neighbours_go_with_the_start_and_what_is_not_ours_stays() {
    let s = Started::new();
    let base = s.p.dir.path().join("host");
    std::fs::create_dir_all(&base).unwrap();
    let host = crate::Host::new(crate::HostConfig::for_test(&base)).shared();
    host.factory.started.store(true, Ordering::Release);
    let paths = super::super::paths_of(&host, &s.p.root);
    std::fs::create_dir_all(&paths.data).unwrap();
    let ours = copies::tests::made(&paths.data, "payments");
    let theirs = copies::folder_of(&paths.data).join("menu/notes.txt");
    std::fs::create_dir_all(theirs.parent().unwrap()).unwrap();
    std::fs::write(&theirs, "mine").unwrap();

    // Nothing was begun, so nothing is finished or cleaned.
    assert!(!finish_cut_off(&host, &paths).await.unwrap());
    assert!(ours.is_dir());

    write_journal(&paths.data, &s.plan(&agents(&[]))).unwrap();
    assert!(finish_cut_off(&host, &paths).await.unwrap());
    assert!(!ours.exists());
    assert_eq!(std::fs::read_to_string(&theirs).unwrap(), "mine");
    s.persons_things_are_there();
    host.shutdown().await;
}

#[test]
fn a_copy_that_was_put_aside_is_still_deleted() {
    let s = Started::new();
    let mut journal = s.plan(&agents(&[]));
    std::fs::rename(&journal.copies[0].path, &journal.copies[0].aside).unwrap();
    take(&s.places, &mut journal, Step::Copies).unwrap();
    assert!(!journal.copies[0].aside.exists() && journal.kept.is_empty());
    assert_eq!(git_in(&s.p.root, &["worktree", "list", "--porcelain"]).matches("worktree ").count(), 2);
}

#[test]
fn files_nobody_can_name_the_author_of_keep_the_copy() {
    let folder = |s: &Started| s.at.display().to_string();
    // No turn has ended since the host started.
    let s = Started::new();
    std::fs::write(s.at.join("b.txt"), "whose?\n").unwrap();
    let kept = s.run(&Look::default());
    assert_eq!(kept, BTreeSet::from([folder(&s), "factory/1".into()]));
    assert_eq!(std::fs::read_to_string(s.at.join("b.txt")).unwrap(), "whose?\n");
    // One that no agent left there.
    let s = Started::new();
    std::fs::write(s.at.join("b.txt"), "agent\n").unwrap();
    std::fs::write(s.at.join("own.txt"), "mine\n").unwrap();
    assert!(s.run(&agents(&["b.txt"])).contains(&folder(&s)));
    // One the record knows as the person's, although an agent is at work.
    let mut s = Started::new();
    std::fs::write(s.at.join("own.txt"), "mine\n").unwrap();
    s.p.state.edits.push(ide_factory::ManualEdit {
        id: "e1".into(),
        files: vec!["own.txt".into()],
        added: 1,
        removed: 1,
        at_ms: 1.0,
        worktree: IpcPath(s.at.clone()),
        task: Some(1),
        suggestion: None,
    });
    let working = || Look { wrote: BTreeMap::from([(1, Wrote::Everything)]), open: Vec::new() };
    assert!(s.run(&working()).contains(&folder(&s)));
    s.p.state.edits.clear();
    assert!(s.run(&working()).is_empty());
    // A file Git ignores that exists nowhere else.
    let s = Started::new();
    std::fs::write(s.at.join(".env.local"), "MODE=test\n").unwrap();
    std::fs::create_dir_all(s.at.join("node_modules/x")).unwrap();
    assert!(s.run(&agents(&[])).contains(&folder(&s)));
    // One the person has open.
    let s = Started::new();
    assert!(s.run(&Look { open: vec![s.at.clone()], ..agents(&[]) }).contains(&folder(&s)));
}

#[test]
fn a_commit_of_the_person_keeps_the_branch() {
    let mut s = Started::new();
    s.hand_over();
    std::fs::write(s.at.join("own.txt"), "mine\n").unwrap();
    let mine = commit(&s.at, "My own fix");
    assert_eq!(s.run(&agents(&[])), BTreeSet::from(["factory/1".to_owned()]));
    assert_eq!(git_in(&s.p.root, &["rev-parse", "factory/1"]), mine);
    // Also when the team handed over on top of it.
    let mut s = Started::new();
    std::fs::write(s.at.join("own.txt"), "mine\n").unwrap();
    commit(&s.at, "My own fix");
    s.hand_over();
    assert_eq!(s.run(&agents(&[])), BTreeSet::from(["factory/1".to_owned()]));
}

#[test]
fn what_changes_after_it_was_decided_stays() {
    let mut s = Started::new();
    s.hand_over();
    let mut journal = s.plan(&agents(&[]));
    std::fs::write(s.at.join("late.txt"), "mine\n").unwrap();
    std::fs::write(s.p.root.join(AGREEMENT).join("plan.md"), "late\n").unwrap();
    for step in STEPS {
        take(&s.places, &mut journal, step).unwrap();
    }
    let expected = [s.at.display().to_string(), "factory/1".into(), format!("{AGREEMENT}/plan.md")];
    assert_eq!(journal.kept, BTreeSet::from(expected));
    assert!(s.at.join("late.txt").exists());

    let mut s = Started::new();
    let tip = s.hand_over();
    let mut journal = s.plan(&agents(&[]));
    take(&s.places, &mut journal, Step::Copies).unwrap();
    git_in(&s.p.root, &["branch", "-f", "factory/1", "main"]);
    take(&s.places, &mut journal, Step::Branches).unwrap();
    assert!(journal.kept.contains("factory/1") && s.branches().contains("factory/1"));
    assert_ne!(git_in(&s.p.root, &["rev-parse", "factory/1"]), tip);
}

#[test]
fn what_the_person_saved_beside_an_agent_at_work_keeps_the_copy() {
    let mut s = Started::new();
    s.hand_over();
    let working = Look { wrote: BTreeMap::from([(1, Wrote::Everything)]), open: Vec::new() };
    std::fs::write(s.at.join("b.txt"), "in work\n").unwrap();
    assert!(s.plan(&working).kept.is_empty(), "all of it is the Builder's");
    std::fs::write(s.at.join("clock.ts"), "mine\n").unwrap();
    by_hand::note(&s.places.data, &[(1, s.at.clone())], &s.at.join("clock.ts")).unwrap();
    assert!(s.run(&working).contains(&s.at.display().to_string()));
    assert_eq!(std::fs::read_to_string(s.at.join("clock.ts")).unwrap(), "mine\n");
}

#[test]
fn a_copy_nobody_noted_stays_and_is_named() {
    let s = Started::new();
    let copy = s.places.worktrees.join("commit-1");
    git_in(&s.p.root, &["worktree", "add", "-q", "--detach", copy.to_str().unwrap(), "main"]);
    assert_eq!(s.run(&agents(&[])), BTreeSet::from([copy.display().to_string()]));
    assert!(copy.exists() && !s.at.exists());
}

#[test]
fn a_locked_or_switched_copy_stays() {
    let s = Started::new();
    git_in(&s.p.root, &["worktree", "lock", s.at.to_str().unwrap()]);
    assert_eq!(s.run(&agents(&[])).len(), 2);
    assert!(s.at.exists());
    let s = Started::new();
    git_in(&s.at, &["switch", "-q", "-c", "my-try"]);
    assert!(s.run(&agents(&[])).contains(&s.at.display().to_string()));
    assert!(s.at.exists() && s.branches().contains("my-try"));
}

#[test]
fn refs_of_another_project_in_the_repository_stay() {
    let mut s = Started::new();
    s.hand_over();
    let head = git_in(&s.p.root, &["rev-parse", "main"]);
    versions::keep_candidate(&s.places, 9, "A", &head).unwrap();
    std::fs::write(s.p.root.join(".git/openidea-factory-other.json"), "{}").unwrap();
    s.run(&agents(&[]));
    assert_eq!(s.refs(), format!("{REFS}task-9/A"));
}

/// Task 2 of the same factory is worked on in `there`.
fn also_in(s: &mut Started, there: &Project) -> (Places, PathBuf) {
    let mut record = super::super::review::tests::payments(there.root.to_str());
    record.cloned = true;
    s.p.state.repositories.push(record);
    let at = s.places.of(&s.p.state, Some("payments")).unwrap();
    let wanted = Wanted {
        task: 2,
        path: None,
        branch: None,
        start: None,
        patch: None,
        ticket: None,
        pull_request: false,
        base: "main".into(),
        repository: Some("payments".into()),
    };
    let folder = workspace::of_task(&at, &wanted).unwrap();
    let mut task = TaskRecord::new(2, "Take the payment", 0.0);
    task.card.repository = Some("payments".into());
    task.card.state = TaskState::Building;
    task.workspace.path = Some(IpcPath(folder.clone()));
    task.workspace.branch = Some(names::task_branch(&at, 2));
    s.p.state.tasks.insert(2, task);
    (at, folder)
}

#[test]
fn what_the_start_made_in_another_repository_goes_and_the_rest_there_stays() {
    let there = super::super::resources::tests::called("payments");
    git_in(&there.root, &["branch", "factory/2"]);
    git_in(&there.root, &["update-ref", "refs/openidea/factory/task-2/A", "main"]);
    let mut s = Started::new();
    let (at, folder) = also_in(&mut s, &there);
    std::fs::write(folder.join("a.txt"), "paid\n").unwrap();
    let tip = commit(&folder, "Take the payment");
    versions::keep_candidate(&at, 2, "A", &tip).unwrap();
    s.p.state.tasks.get_mut(&2).unwrap().candidates.push(candidate(&tip));
    let look = Look {
        wrote: BTreeMap::from([(1, Wrote::Only(BTreeSet::new())), (2, Wrote::Only(BTreeSet::new()))]),
        open: Vec::new(),
    };
    let journal = s.plan(&look);
    assert_eq!((journal.copies.len(), journal.others.len(), journal.others[0].copies.len()), (1, 1, 1));
    assert_eq!(s.carry_out(journal).kept, BTreeSet::from([there.root.display().to_string()]), "a clone stays");
    assert!(!folder.exists() && !s.at.exists());
    let left = git_in(&there.root, &["for-each-ref", "--format=%(refname)"]);
    assert_eq!(left, "refs/heads/factory/2\nrefs/heads/main\nrefs/openidea/factory/task-2/A");
}

#[test]
fn a_clone_that_stays_is_named_with_its_folder() {
    let there = super::super::resources::tests::called("payments");
    let mut s = Started::new();
    also_in(&mut s, &there);
    let at = there.root.display().to_string();
    let clones = |s: &Started| {
        let shown = shown(&s.p.state, &s.plan(&agents(&[])), true);
        assert!(!shown.kept_files.contains(&at), "it is said once, and is no file of the person");
        shown.stays.into_iter().filter(|l| l.text == "The clone of payments").collect::<Vec<_>>()
    };
    let named = clones(&s);
    assert_eq!(named.len(), 1);
    assert_eq!((named[0].kind, named[0].meta.as_deref()), (StartUndoKind::Folder, Some(at.as_str())));

    // A folder the person had before is not the factory's to speak of.
    s.p.state.repositories[0].cloned = false;
    assert!(clones(&s).is_empty());
    s.p.state.repositories[0].cloned = true;
    std::fs::rename(&there.root, there.root.with_file_name("moved")).unwrap();
    assert!(clones(&s).is_empty(), "it is not there");
}

#[test]
fn what_is_in_a_repository_that_is_not_there_stays_and_is_named() {
    let there = super::super::resources::tests::called("payments");
    let mut s = Started::new();
    let (at, folder) = also_in(&mut s, &there);
    let branch = format!("{} in payments", names::task_branch(&at, 2));
    std::fs::rename(&there.root, there.root.with_file_name("moved")).unwrap();
    let kept = s.run(&agents(&[]));
    assert!(kept.contains(&folder.display().to_string()) && kept.contains(&branch), "{kept:?}");
    assert!(folder.exists() && !s.at.exists(), "the project's own went");
}

#[test]
fn a_journal_from_before_there_were_others_is_read() {
    let s = Started::new();
    let mut old = serde_json::to_value(s.plan(&agents(&[]))).unwrap();
    old.as_object_mut().unwrap().remove("others").unwrap();
    assert!(serde_json::from_value::<Journal>(old).unwrap().others.is_empty());
}

#[test]
fn the_design_book_goes_only_as_the_factory_wrote_it() {
    let s = Started::new();
    design::write_book(&s.p.root, &s.p.state.design, &Drawings::new(&s.places.data)).unwrap();
    assert!(s.run(&agents(&[])).is_empty());
    assert!(!s.p.root.join(design::FOLDER).exists());

    let s = Started::new();
    design::write_book(&s.p.root, &s.p.state.design, &Drawings::new(&s.places.data)).unwrap();
    std::fs::write(s.p.root.join(design::FOLDER).join("sketch.html"), "<p>mine</p>").unwrap();
    assert_eq!(s.run(&agents(&[])), BTreeSet::from([design::FOLDER.to_owned()]));
    assert!(s.p.root.join(design::FOLDER).join("book.json").exists());

    // The files a book begins with go too, until somebody lists a screen or changes one of them.
    let begun = |change: &dyn Fn(&std::path::Path)| {
        let mut s = Started::new();
        let start = ide_design::Beginning {
            built_by: ide_factory::DesignBuiltBy::Browser,
            samples: vec!["Initrode".into()],
            run: Some("Shop".into()),
            ..Default::default()
        };
        ide_design::screens::begin(&s.p.root, &start).unwrap();
        s.p.state.design = ide_design::read(&s.p.root).unwrap().unwrap().book;
        change(&s.p.root.join(design::FOLDER));
        s.run(&agents(&[]));
        s.p.root.join(design::FOLDER).exists()
    };
    assert!(!begun(&|_| {}));
    assert!(begun(&|book| std::fs::write(book.join("README.md"), "Ours\n").unwrap()));
    assert!(begun(&|book| std::fs::write(book.join("screens/home/more.json"), "{}\n").unwrap()));
    assert!(begun(&|book| std::fs::remove_file(book.join("screens/home/home.json")).unwrap()));

    // What was found is the factory's as well, until somebody draws beside it.
    let found = |page: &str| {
        let mut s = Started::new();
        let drawings = Drawings::new(&s.places.data);
        let digest = drawings.put("<div>Orders</div>\n").unwrap();
        let state = ide_factory::DesignFrameState {
            id: "usual".into(),
            title: "Usual".into(),
            digest: Some(digest),
            ..Default::default()
        };
        let new = ide_factory::DesignPage { id: page.into(), title: page.into(), ..Default::default() };
        s.p.state.design.pages.push(new);
        s.p.state.design.frames.push(ide_factory::DesignFrame {
            id: format!("{page}/home"),
            page: page.into(),
            title: "Home".into(),
            width: 9.0,
            height: 9.0,
            states: vec![state],
            ..Default::default()
        });
        design::write_book(&s.p.root, &s.p.state.design, &drawings).unwrap();
        s.run(&agents(&[])).contains(design::FOLDER)
    };
    assert!(!found(ide_factory::design::FIRST_PAGE));
    assert!(found("refunds"));
}

#[test]
fn it_is_refused_once_something_left_or_landed() {
    let state = || {
        let mut s = State::new("p", "Orders", "web");
        s.started_ms = Some(1.0);
        s.tasks.insert(1, TaskRecord::new(1, "Refuse late orders", 0.0));
        s
    };
    assert_eq!(why_not(&state(), &[]), None);

    let mut old = state();
    old.started_ms = None;
    assert!(why_not(&old, &[]).unwrap().contains("Turn the factory off instead"));

    let mut out = state();
    out.outward = Some("A pull request was opened for ORD-733".into());
    let said = why_not(&out, &[]).unwrap();
    assert_eq!(said, "The start can't be undone any more: A pull request was opened for ORD-733.");

    let mut done = state();
    done.tasks.get_mut(&1).unwrap().done_ms = Some(2.0);
    assert!(why_not(&done, &[]).unwrap().contains("#1 Refuse late orders is finished"));

    let push = || EffectKind::PushUpdate { candidate: "A".into() };
    assert_eq!(why_not(&state(), &[effect(push(), 0)]), None, "it has not begun");
    assert!(why_not(&state(), &[effect(push(), 1)]).unwrap().contains("#1 is being pushed"));
    let merge = EffectKind::Integrate { candidate: "A".into() };
    assert!(why_not(&state(), &[effect(merge, 1)]).unwrap().contains("#1 is being merged"));
    assert_eq!(why_not(&state(), &[effect(EffectKind::PauseAll, 1)]), None);

    let clone = |attempts| Effect {
        task: None,
        ..effect(EffectKind::PrepareRepository { repository: "payments".into() }, attempts)
    };
    assert_eq!(why_not(&state(), &[clone(0)]), None, "it has not begun");
    let cut_off = Effect { interrupted: true, ..clone(0) };
    for begun in [clone(1), cut_off] {
        let said = why_not(&state(), &[begun]).unwrap();
        assert_eq!(said, "The start can't be undone while payments is being prepared. Try again after that.");
    }
}

#[test]
fn the_private_folder_keeps_the_review_and_what_was_before() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path();
    for file in [
        "setup.json",
        LISTED,
        "sources.json",
        "landing-1-A.json",
        "made.json",
        "site-waits",
        "caches/x/y",
        "steps/1/log.jsonl",
        "steps/lead/1.json",
        "replaced/1/plan.md",
    ] {
        std::fs::create_dir_all(data.join(file).parent().unwrap()).unwrap();
        std::fs::write(data.join(file), "{}").unwrap();
    }
    for _ in 0..2 {
        clear_data(data).unwrap();
    }
    let mut left: Vec<String> =
        std::fs::read_dir(data).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    left.sort();
    assert_eq!(left, ["replaced", "setup.json"]);
}
