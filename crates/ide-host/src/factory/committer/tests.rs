use super::super::saved;
use super::*;
use ask::{Answer, Silence, Used};
use ide_factory::limits::SpendReport;
use ide_factory::usage::{NotedTurn, SessionNote};
use ide_factory::{
    Actor, EffectKind, EffectOutcome, FactoryAction, FactoryPaths, FactoryRequest, LeftFile, NewTask, TaskPriority,
    TaskSize, TokenUse, TurnUse,
};
use serde_json::json;
use std::process::Command;

/// Made up, and put together only here.
pub(super) fn fake_key() -> String {
    ["f2Lm9Pz4", "Rt8Wn3Vb"].concat()
}

fn with_key(name: &str) -> String {
    format!("const {name}: string = \"{}\";\n", fake_key())
}

pub(super) fn git_in(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git").current_dir(dir).args(args).output().unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim_end().to_owned()
}

pub(super) fn write(top: &Path, path: &str, text: &str) {
    std::fs::create_dir_all(top.join(path).parent().unwrap()).unwrap();
    std::fs::write(top.join(path), text).unwrap();
}

#[cfg(unix)]
pub(super) fn hook(dir: &Path, name: &str, script: &str) {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::create_dir_all(dir).unwrap();
    std::fs::write(dir.join(name), format!("#!/bin/sh\n{script}\n")).unwrap();
    std::fs::set_permissions(dir.join(name), std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// Answers in turn, then says that nobody answers. `!` before an answer makes it an error.
pub(super) struct Scripted {
    silent: CommitFallback,
    answers: Mutex<Vec<String>>,
    asked: Mutex<Vec<String>>,
}

impl Scripted {
    pub fn new(answers: &[&str]) -> Self {
        let answers = answers.iter().rev().map(|a| (*a).to_owned()).collect();
        Self { silent: CommitFallback::NoAnswer, answers: Mutex::new(answers), asked: Mutex::default() }
    }

    /// Never answers.
    pub fn silent(why: CommitFallback) -> Self {
        Self { silent: why, ..Self::new(&[]) }
    }

    fn next(&self, prompt: String) -> Answer {
        let n = {
            let mut asked = self.asked.lock();
            asked.push(prompt);
            asked.len() as u32
        };
        let answer = self.answers.lock().pop().unwrap_or_else(|| "!Nobody answers".to_owned());
        let said = match answer.strip_prefix('!') {
            Some(error) => Err(Silence { why: self.silent, error: IdeError::unavailable(error) }),
            None => Ok(answer),
        };
        let session = format!("sorting-{n}");
        let at = super::super::now_ms();
        let turn = TurnUse {
            number: 1,
            started_ms: at - 1000.0,
            ended_ms: Some(at),
            state: TaskState::Building,
            again: false,
            tokens: Some(TokenUse { fresh: 900, cached: 100, output: 50 }),
            cost_usd: None,
            model_ms: 1000.0,
            tool_ms: 0.0,
            wait_ms: 0.0,
            tools: vec![],
            calls: vec![],
            left_out: 0,
        };
        let note = SessionNote {
            session: session.clone(),
            member: "Committer".into(),
            role: Role::Committer,
            provider: "claude".into(),
            model: Some("sonnet".into()),
            task: Some(1),
            turns: vec![NotedTurn { turn, deliveries: vec![] }],
            context: None,
            loaded: Some(vec![]),
        };
        let spent = SpendReport {
            run: session.clone(),
            session,
            member: "Committer".into(),
            task: Some(1),
            model: Some("sonnet".into()),
            total_usd: Some(0.02),
        };
        Answer { said, used: vec![Used { note, spent }] }
    }
}

impl Ask for Scripted {
    fn ask<'a>(&'a self, prompt: String, _: &'a CancellationToken) -> BoxFuture<'a, Answer> {
        Box::pin(async move { self.next(prompt) })
    }
}

/// An answer that puts `commits` in and `out` out.
fn answer(commits: &[(&str, &[&str])], out: &[&str]) -> String {
    let commits: Vec<_> = commits.iter().map(|(s, files)| json!({ "subject": s, "files": files })).collect();
    let out: Vec<_> =
        out.iter().map(|f| json!({ "file": f, "reason": "notPartOfTask", "why": "Not needed here" })).collect();
    json!({ "commits": commits, "out": out }).to_string()
}

struct World {
    _dir: tempfile::TempDir,
    bench: Bench,
    ask: Arc<Scripted>,
    /// The task's folder.
    at: PathBuf,
    task: u32,
    by_hand: BTreeSet<String>,
}

const START: &[(&str, &str)] = &[
    ("src/order.ts", "one\ntwo\nthree\n"),
    ("src/menu.ts", "soup\n"),
    ("src/old.ts", "a\nb\nc\nd\ne\nf\n"),
    ("src/run.sh", "echo orders\n"),
    ("src/gone.ts", "no longer\n"),
];

impl World {
    async fn new(answers: &[&str]) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(dir.path()).unwrap();
        let (root, data, worktrees) = (base.join("orders"), base.join("data"), base.join("trees"));
        for dir in [&root, &data, &worktrees] {
            std::fs::create_dir_all(dir).unwrap();
        }
        let role = |role: &str| {
            json!({ "role": role, "count": 1, "provider": "test", "fallback": [], "when": "", "responsibility": "",
                    "tools": [] })
        };
        let setup = serde_json::from_value(json!({
            "id": "orders", "revision": 1, "reading": false, "sources": [], "found": [], "corrections": [],
            "questions": [], "kind": ide_factory::kinds::built_in()[0],
            "host": { "kind": "thisComputer", "name": "here", "connected": true, "asOfMs": 0.0, "enforcesLimits": false },
            "plan": { "revision": 1, "outcome": "Orders", "summary": "", "firstWorking": "", "riskiest": "",
                      "inScope": [], "later": [], "outOfScope": [], "text": "", "changes": [] },
            "delegation": { "goal": "Orders", "mayChange": ["**"], "byRequest": [], "protected": [],
                            "alwaysAsk": [], "autoLand": true, "branch": "main", "leadMayAddTasks": true,
                            "leadMayAddSpecialists": true },
            "team": [role("lead"), role("builder"), role("tester")],
            "limits": { "builders": 1, "testers": 1 },
            "files": [], "skills": [], "untouched": [], "external": "none"
        }))
        .unwrap();

        git_in(&root, &["init", "-q", "-b", "main"]);
        for (key, value) in [
            ("user.name", "Ida Holm"),
            ("user.email", "ida@orders.example"),
            ("commit.gpgSign", "false"),
            ("core.hooksPath", root.join(".git/hooks").to_str().unwrap()),
        ] {
            git_in(&root, &["config", key, value]);
        }
        for (path, text) in START {
            write(&root, path, text);
        }
        git_in(&root, &["add", "-A"]);
        git_in(&root, &["commit", "-q", "-m", "Start the orders"]);
        let at = worktrees.join("factory-1");
        git_in(&root, &["worktree", "add", "-q", "-b", "factory/1", at.to_str().unwrap(), "main"]);

        let factory = Factory::activate(FactoryPaths { root: root.clone(), data: data.clone() }, setup).await.unwrap();
        let task = NewTask {
            title: "Refuse orders after closing".into(),
            goal: "Nobody orders what is not cooked".into(),
            size: TaskSize::Small,
            priority: TaskPriority::Normal,
            checks: vec!["A late order is refused".into()],
            includes: vec![],
            excludes: vec![],
            may_touch: vec![],
            after: vec![],
            parent: None,
            from_message: None,
            findings: false,
            person_judges: vec![],
            fixes: vec![],
        };
        let lead = Actor::Member { name: "Lead".into(), role: Role::Lead };
        let request = FactoryRequest { id: "add".into(), action: FactoryAction::AddTask { task } };
        let task: u32 = factory.act(lead, request).await.unwrap().made.unwrap().parse().unwrap();
        let folder = at.clone();
        factory
            .record(move |c| {
                let record = c.state.tasks.get_mut(&task).unwrap();
                assert_eq!(record.card.state, TaskState::Building);
                record.workspace.path = Some(folder.into());
                Ok(())
            })
            .await
            .unwrap();

        let ask = Arc::new(Scripted::new(answers));
        let places = Places { root, data, worktrees };
        let bench = Bench { factory, places, ask: ask.clone(), watch: Arc::new(|_| Ok(())) };
        Self { _dir: dir, bench, ask, at, task, by_hand: BTreeSet::new() }
    }

    fn answers(&self, answers: &[&str]) {
        *self.ask.answers.lock() = answers.iter().rev().map(|a| (*a).to_owned()).collect();
    }

    /// What `hand_over` does once it knows the folder.
    async fn sort(&self) -> IdeResult<CandidateFacts> {
        let cancel = CancellationToken::new();
        let work = self.bench.hand_over(self.at.clone(), self.task, "Builder", self.by_hand.clone(), &cancel);
        work.await.map_err(told)
    }

    /// The whole hand-over: its commits are a candidate then.
    async fn hand_over(&self) -> CandidateFacts {
        let facts = self.sort().await.unwrap();
        let task = self.task;
        let name = self.read(|s| s.members.iter().find(|m| m.role == Role::Builder).unwrap().name.clone()).await;
        let action = FactoryAction::Handover { task, note: "Done".into(), tests: vec![], person: None };
        let request = FactoryRequest { id: format!("over-{}", facts.commit), action };
        self.bench
            .factory
            .hand_over(Actor::Member { name, role: Role::Builder }, request, facts.clone())
            .await
            .unwrap();
        facts
    }

    async fn read<R: Send>(&self, f: impl FnOnce(&State) -> R + Send) -> R {
        self.bench.factory.read(f).await.unwrap()
    }

    async fn sheet(&self) -> CommitSheet {
        let task = self.task;
        self.read(move |s| s.tasks[&task].sheet.clone().unwrap()).await
    }

    /// What the history of the task says besides its messages.
    async fn notices(&self) -> Vec<String> {
        let task = self.task;
        let is_one = move |m: &&Message| m.task == Some(task) && m.kind == MessageKind::Notice && m.author == "Factory";
        self.read(move |s| s.messages.iter().filter(is_one).map(|m| m.text.clone()).collect()).await
    }

    async fn left(&self, path: &str) -> LeftFile {
        self.sheet().await.left.into_iter().find(|f| f.file.path == path).unwrap()
    }

    async fn change(&self, f: impl FnOnce(&mut ide_factory::Change<'_>) -> IdeResult<()> + Send) {
        self.bench.factory.record(f).await.unwrap();
    }

    /// The id of the last move the person made.
    async fn last_move(&self) -> String {
        let task = self.task;
        self.read(move |s| s.tasks[&task].moves_wanted.last().unwrap().id.clone()).await
    }

    async fn recommit(&self, id: &str) -> IdeResult<()> {
        self.bench.recommit(self.task, id, self.by_hand.clone(), &CancellationToken::new()).await
    }

    /// Does what the runner does with the effect of a move.
    async fn carry_out(&self, id: &str) -> IdeResult<()> {
        self.bench.factory.take_effects().await.unwrap();
        let is_it = |k: &EffectKind| matches!(k, EffectKind::Recommit { move_id } if move_id == id);
        let open = self.bench.factory.unfinished().await.unwrap();
        let effect = open.into_iter().find(|e| is_it(&e.kind)).expect("the move waits for the Committer");
        self.recommit(id).await?;
        self.bench.factory.finish_effect(&effect.id, EffectOutcome::Done).await
    }

    /// Works up to `step` and never goes on: nothing after it runs, and nobody tidies up. Then
    /// everything is opened again from the disk. `id`: a move in place of a hand-over.
    async fn cut_off(mut self, step: Step, id: Option<&str>) -> Self {
        let reached = Arc::new(tokio::sync::Notify::new());
        let (caller, is_gone) = std::sync::mpsc::channel::<()>();
        let (told, is_gone) = (reached.clone(), Mutex::new(is_gone));
        self.bench.watch = Arc::new(move |now| {
            if now == step {
                told.notify_one();
                // Its caller is gone when this returns, and the panic ends the rest of the step.
                let _ = is_gone.lock().recv();
                panic!("cut off after {step:?}");
            }
            Ok(())
        });
        let work = async {
            match id {
                None => self.sort().await.map(drop),
                Some(id) => self.carry_out(id).await,
            }
        };
        tokio::select! {
            done = work => panic!("it did not stop after {step:?}: {done:?}"),
            () = reached.notified() => {}
        }
        drop(caller);
        self.restart().await
    }

    /// The same project in an IDE that was just started.
    async fn restart(self) -> Self {
        let Self { _dir, bench, ask, at, task, by_hand } = self;
        let places = bench.places.clone();
        drop(bench);
        let paths = FactoryPaths { root: places.root.clone(), data: places.data.clone() };
        let factory = Factory::open(paths).await.unwrap().expect("the record is on the disk");
        assert!(factory.is_writer().await, "nobody holds the old one any more");
        let bench = Bench { factory, places, ask: ask.clone(), watch: Arc::new(|_| Ok(())) };
        Self { _dir, bench, ask, at, task, by_hand }
    }

    /// The files of all commits of the task, each as often as it is in one.
    fn committed_files(&self) -> Vec<String> {
        let list = git_in(&self.at, &["log", "--format=", "--name-only", "main..HEAD"]);
        let mut files: Vec<String> = list.lines().filter(|l| !l.is_empty()).map(str::to_owned).collect();
        files.sort();
        files
    }

    fn head(&self) -> String {
        git_in(&self.at, &["rev-parse", "HEAD"])
    }

    fn text(&self, path: &str) -> String {
        std::fs::read_to_string(self.at.join(path)).unwrap()
    }

    /// Every file of the folder with its bytes.
    fn files(&self) -> BTreeMap<String, Vec<u8>> {
        fn walk(dir: &Path, top: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
            for entry in std::fs::read_dir(dir).unwrap().map(Result::unwrap) {
                let path = entry.path();
                if entry.file_name() == ".git" {
                    continue;
                }
                if entry.file_type().unwrap().is_dir() {
                    walk(&path, top, out);
                } else {
                    let bytes = std::fs::read(&path).unwrap_or_default();
                    out.insert(path.strip_prefix(top).unwrap().to_string_lossy().replace('\\', "/"), bytes);
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(&self.at, &self.at, &mut out);
        out
    }

    fn work_refs(&self) -> Vec<String> {
        let list = git_in(&self.at, &["for-each-ref", "--format=%(refname)", "refs/openidea/factory/work/"]);
        list.lines().map(str::to_owned).collect()
    }

    fn subjects(&self) -> Vec<String> {
        git_in(&self.at, &["log", "--format=%s", "main..HEAD"]).lines().map(str::to_owned).collect()
    }

    /// Whether anything the branch or a hidden ref leads to holds the value.
    fn history_holds(&self, value: &str) -> bool {
        let refs = git_in(&self.at, &["for-each-ref", "--format=%(refname)", "refs/openidea/"]);
        let mut args = vec!["rev-list", "--objects", "HEAD", "main"];
        args.extend(refs.lines());
        let list = git_in(&self.at, &args);
        list.lines().any(|line| {
            let object = line.split(' ').next().unwrap();
            let kind = git_in(&self.at, &["cat-file", "-t", object]);
            git_in(&self.at, &["cat-file", if kind == "tree" { "-p" } else { &kind }, object]).contains(value)
        })
    }
}

fn stops_at(step: Step, crash: bool) -> Watch {
    Arc::new(move |now| {
        if now != step {
            return Ok(());
        }
        // A panic skips what the step would put back, as a computer that stops does.
        assert!(!crash, "stopped after {step:?}");
        Err(IdeError::unavailable("stopped"))
    })
}

const STEPS: [Step; 8] =
    [Step::Saved, Step::Noted, Step::Sorted, Step::Staged, Step::Committed, Step::Moved, Step::Indexed, Step::Written];

// ---------------------------------------------------------------------------------------------
// Secrets

#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Log {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[test]
fn a_secret_reaches_nothing_that_is_kept() {
    let log = Log::default();
    let to = log.clone();
    let all = tracing_subscriber::fmt().with_ansi(false).with_max_level(tracing::Level::TRACE);
    let dispatch = tracing::Dispatch::new(all.with_writer(move || to.clone()).finish());
    let each = dispatch.clone();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .on_thread_start(move || std::mem::forget(tracing::dispatcher::set_default(&each)))
        .build()
        .unwrap();
    tracing::dispatcher::with_default(&dispatch, || {
        runtime.block_on(async {
            let key = fake_key();
            let w = World::new(&[&format!("!It said {}", with_key("token"))]).await;
            // A step the Builder committed on the way, with the key in a file and in the message.
            write(&w.at, "src/step.ts", &with_key("token"));
            git_in(&w.at, &["add", "-A"]);
            git_in(&w.at, &["commit", "-q", "-m", &format!("Try it with token = \"{key}\"")]);
            write(&w.at, "src/step.ts", "export const read = () => process.env.TOKEN;\n");
            write(&w.at, "docs/notes.txt", &with_key("token"));
            write(&w.at, "src/order.ts", &format!("one\n{}three\n", with_key("token")));
            write(&w.at, ".env.local", &format!("TOKEN={key}\n"));
            write(&w.at, "src/menu.ts", "soup\nsalad\n");

            // Nobody groups them, so the changed file goes in, and everything waits.
            let head = w.head();
            let error = w.sort().await.unwrap_err();
            assert!(error.message.starts_with("src/order.ts, line 2 holds a secret"), "{}", error.message);
            assert!(!error.message.contains(&key));
            assert_eq!(w.head(), head, "nothing new is committed");
            let sheet = w.sheet().await;
            assert!(sheet.state == CommitState::HeldBack && sheet.decision.is_some());
            assert!(!serde_json::to_string(&sheet).unwrap().contains(&key));
            assert_eq!(sheet.left[0].file.path, "src/order.ts", "the question is about the one that is needed");

            // The person leaves that file out, and the Builder hands over again.
            let asked = sheet.decision.unwrap();
            w.change(move |c| {
                let decision = c.state.decisions.iter().find(|d| d.id == asked).unwrap().clone();
                record::answered(c, &decision, "leaveOut").map(drop)
            })
            .await;
            let good = answer(&[("Read the token from outside", &["src/step.ts", "src/menu.ts"])], &[]);
            w.answers(&[&good]);
            let facts = w.sort().await.unwrap();
            assert_eq!(w.subjects(), ["Read the token from outside"]);
            assert_eq!(facts.uncommitted, Vec::<String>::new());
            for path in ["docs/notes.txt", "src/order.ts", ".env.local"] {
                assert!(!w.left(path).await.secrets.is_empty(), "{path}");
                assert!(w.text(path).contains(&key), "{path} stays in the folder");
            }

            assert!(!w.history_holds(&key));
            assert!(!w.ask.asked.lock().iter().any(|p| p.contains(&key)));
            assert!(!w.read(|s| serde_json::to_string(s).unwrap()).await.contains(&key));
            assert!(!w.bench.sheet_diff(w.task, None).await.unwrap().contains(&key));
            let steps = git_in(&w.at, &["for-each-ref", "refs/openidea/factory/steps/"]);
            assert_eq!(steps, "", "a step with a secret is not kept");
            assert!(w.sheet().await.note.unwrap().contains("Earlier commits hold a secret"));
        });
    });
    drop(runtime);
    let log = String::from_utf8_lossy(&log.0.lock()).into_owned();
    assert!(log.contains("the Committer's question"), "the log was read: {log}");
    assert!(!log.contains(&fake_key()));
}

#[tokio::test]
async fn a_large_or_binary_file_is_read_before_it_goes_in() {
    let w = World::new(&[]).await;
    let task = w.task;
    w.change(move |c| {
        c.state.delegation.commit.larger_than_kb = 1;
        let decided = &mut c.state.tasks.get_mut(&task).unwrap().sheet_decided;
        decided.insert("src/data.ts".into(), LeftDecision::Included);
        decided.insert("src/data.bin".into(), LeftDecision::Included);
        Ok(())
    })
    .await;
    write(&w.at, "src/data.ts", &format!("{}{}", "// orders\n".repeat(400), with_key("token")));
    let error = w.sort().await.unwrap_err();
    assert!(error.message.contains("src/data.ts, line 401 holds a secret"), "{}", error.message);
    assert!(!w.history_holds(&fake_key()));

    let w = World::new(&[]).await;
    w.change(move |c| {
        c.state.tasks.get_mut(&task).unwrap().sheet_decided.insert("src/data.bin".into(), LeftDecision::Included);
        Ok(())
    })
    .await;
    write(&w.at, "src/menu.ts", "salad\n");
    std::fs::write(w.at.join("src/data.bin"), [&[0, 1, 2, b'\n'], with_key("token").as_bytes()].concat()).unwrap();
    w.sort().await.unwrap();
    assert_eq!(w.left("src/data.bin").await.reason, LeftReason::Secret);
    assert!(!w.history_holds(&fake_key()));
}

/// What the runner does before a push, against a remote that is a folder.
#[tokio::test]
async fn a_push_is_refused_while_a_commit_holds_a_secret() {
    let w = World::new(&[]).await;
    let root = w.bench.places.root.clone();
    let remote = root.parent().unwrap().join("origin.git");
    git_in(&root, &["init", "-q", "--bare", remote.to_str().unwrap()]);
    git_in(&root, &["remote", "add", "origin", remote.to_str().unwrap()]);
    git_in(&root, &["push", "-q", "origin", "main"]);
    let there = || git_in(&remote, &["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/factory/"]);
    let push = |known: &BTreeSet<String>| {
        may_leave(&root, "main", false, &w.head(), known)?;
        review::push(&root, "factory/1", &w.head(), &CancellationToken::new())
    };
    let none = BTreeSet::new();

    write(&w.at, "src/step.ts", &with_key("token"));
    git_in(&w.at, &["add", "-A"]);
    git_in(&w.at, &["commit", "-q", "-m", "Try the token"]);
    write(&w.at, "src/step.ts", "export const read = () => process.env.TOKEN;\n");
    git_in(&w.at, &["commit", "-q", "-a", "-m", "Read it from outside"]);
    let error = push(&none).unwrap_err();
    assert_eq!(
        error.message,
        "An earlier commit on this branch holds a secret in src/step.ts, line 1. Nothing was pushed or merged. \
         Hand over again, so that the commits are made without it."
    );
    assert_eq!(there(), "");
    let print = secrets::scan("src/step.ts", &with_key("token")).remove(0).print;
    may_leave(&root, "main", false, &w.head(), &[print].into()).unwrap();

    // The next hand-over leaves these commits behind.
    w.sort().await.unwrap();
    push(&none).unwrap();
    assert_eq!(there(), format!("refs/heads/factory/1 {}", w.head()));

    git_in(&w.at, &["commit", "-q", "--allow-empty", "-m", &format!("Try it with token = \"{}\"", fake_key())]);
    let error = push(&none).unwrap_err();
    assert!(error.message.contains("holds a secret in its message") && !error.message.contains(&fake_key()));
    assert!(!there().contains(&w.head()));
}

// ---------------------------------------------------------------------------------------------
// Interruptions

#[tokio::test(flavor = "multi_thread")]
async fn nothing_is_lost_wherever_it_stops() {
    for crash in [true, false] {
        for step in STEPS {
            let mut w = World::new(&[]).await;
            write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
            write(&w.at, "src/new.ts", "fresh\n");
            std::fs::write(w.at.join("src/pie.bin"), [0, 159, 146, 150]).unwrap();
            write(&w.at, "docs/notes.txt", &with_key("token"));
            std::fs::remove_file(w.at.join("src/gone.ts")).unwrap();
            let (files, head) = (w.files(), w.head());
            let index = git_in(&w.at, &["ls-files", "-s"]);

            w.bench.watch = stops_at(step, crash);
            w.sort().await.unwrap_err();
            assert_eq!(w.files(), files, "{step:?}");
            let kept = w.work_refs().pop().expect("the copy is made first");
            for (path, bytes) in files.iter().filter(|(p, _)| *p != "docs/notes.txt") {
                let out =
                    Command::new("git").current_dir(&w.at).args(["show", &format!("{kept}:{path}")]).output().unwrap();
                assert_eq!(&out.stdout, bytes, "{path} after {step:?}");
            }
            if crash && matches!(step, Step::Moved | Step::Indexed) {
                assert_ne!(w.head(), head, "nobody was there to put it back");
            }
            if !crash && step != Step::Written {
                assert_eq!((w.head(), git_in(&w.at, &["ls-files", "-s"])), (head.clone(), index), "{step:?}");
            }

            w.bench.watch = Arc::new(|_| Ok(()));
            let facts = w.sort().await.unwrap();
            assert_eq!((w.subjects().len(), facts.uncommitted.len()), (1, 0), "{step:?}");
            assert_eq!(w.files(), files, "{step:?}");
            assert_eq!(git_in(&w.at, &["status", "--porcelain"]), "?? docs/", "{step:?}");
            assert!(!w.bench.places.worktrees.join(format!("commit-{}", w.task)).exists());
        }
    }
}

/// A task in test with one commit and a change that was left out.
async fn with_left_out() -> World {
    let w = World::new(&[]).await;
    write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
    write(&w.at, "src/menu.ts", "soup\nsalad\n");
    w.answers(&[&answer(&[("Refuse late orders", &["src/order.ts"])], &["src/menu.ts"])]);
    w.hand_over().await;
    w
}

#[tokio::test(flavor = "multi_thread")]
async fn a_move_that_stops_loses_nothing_and_doubles_nothing() {
    for crash in [true, false] {
        for step in [Step::Saved, Step::Kept, Step::Written] {
            let mut w = with_left_out().await;
            let (task, head) = (w.task, w.head());
            w.change(move |c| record::move_to_task(c, task, vec!["src/menu.ts".into()])).await;
            let id = w.last_move().await;
            let patch = w.bench.places.data.join(record::patch_file(&id));
            let new = w.left("src/menu.ts").await.moved_to.unwrap();

            w.bench.watch = stops_at(step, crash);
            w.carry_out(&id).await.unwrap_err();
            let there = w.text("src/menu.ts") == "soup\nsalad\n";
            assert!(there || std::fs::read_to_string(&patch).unwrap().contains("+salad"), "{step:?}");
            assert_eq!(w.read(move |s| s.tasks[&new].left_patch.clone()).await, None, "the record hears of it last");

            w.bench.watch = Arc::new(|_| Ok(()));
            w.carry_out(&id).await.unwrap();
            assert_eq!(w.text("src/menu.ts"), "soup\n", "it is in one place only");
            assert_eq!(std::fs::read_to_string(&patch).unwrap().matches("+salad").count(), 1);
            assert_eq!(w.read(move |s| s.tasks[&new].left_patch.clone()).await, Some(record::patch_file(&id)));
            assert_eq!(w.head(), head);
            let copies = w.work_refs().len();
            w.recommit(&id).await.unwrap();
            assert_eq!(w.work_refs().len(), copies, "once more changes nothing");

            // The patch is the whole change.
            git_in(&w.at, &["apply", patch.to_str().unwrap()]);
            assert_eq!(w.text("src/menu.ts"), "soup\nsalad\n");
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_hand_over_goes_on_from_what_is_on_the_disk() {
    let two =
        answer(&[("Refuse late orders", &["src/order.ts"]), ("Offer a salad", &["src/menu.ts", "src/new.ts"])], &[]);
    for step in STEPS {
        let w = World::new(&[&two, &two]).await;
        w.change(|c| {
            c.state.book.health.ignore = vec!["test-results/".into()];
            Ok(())
        })
        .await;
        write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
        write(&w.at, "src/menu.ts", "soup\nsalad\n");
        write(&w.at, "src/new.ts", "fresh\n");
        write(&w.at, "docs/notes.txt", &with_key("token"));
        let files = w.files();
        let same = |w: &World| {
            let mut now = w.files();
            now.remove(".gitignore");
            assert_eq!(now, files, "{step:?}");
        };

        let w = w.cut_off(step, None).await;
        same(&w);
        let kept = w.work_refs().pop().expect("the copy is made first");
        for path in ["src/order.ts", "src/menu.ts", "src/new.ts"] {
            assert_eq!(git_in(&w.at, &["show", &format!("{kept}:{path}")]), w.text(path).trim_end(), "{step:?}");
        }
        let copy = w.bench.places.worktrees.join(format!("commit-{}", w.task));
        assert_eq!(copy.exists(), matches!(step, Step::Staged | Step::Committed), "{step:?}");
        if copy.exists() {
            let made = super::super::made::read(&w.bench.places.data).unwrap();
            assert!(made.copies.iter().any(|c| c.path == copy), "undoing the start would find it");
        }
        let task = w.task;
        let none = w.read(move |s| s.tasks[&task].sheet.as_ref().is_none_or(|s| s.commits.is_empty())).await;
        assert!(none, "the record never names commits before they are there: {step:?}");

        let facts = w.sort().await.unwrap();
        assert_eq!(w.subjects(), ["Offer a salad", "Refuse late orders", "Ignore test-results/"], "{step:?}");
        assert_eq!(w.committed_files(), [".gitignore", "src/menu.ts", "src/new.ts", "src/order.ts"], "{step:?}");
        assert_eq!(facts.uncommitted, Vec::<String>::new(), "{step:?}");
        assert_eq!(git_in(&w.at, &["status", "--porcelain"]), "?? docs/", "{step:?}");
        same(&w);
        assert_eq!(w.text(".gitignore"), "test-results/\n", "{step:?}");
        let sheet = w.sheet().await;
        assert_eq!((sheet.state, sheet.commits.len(), sheet.left.len()), (CommitState::Ready, 3, 1), "{step:?}");
        assert!(!copy.exists() && !w.history_holds(&fake_key()), "{step:?}");

        // Cut off once more, now after the sheet was written.
        let w = w.restart().await;
        assert_eq!(w.sort().await.unwrap().commit, facts.commit, "{step:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_moved_file_goes_on_from_what_is_on_the_disk() {
    // `None`: everything is done, and only the end of the effect is missing.
    for step in [Some(Step::Saved), Some(Step::Kept), Some(Step::Written), None] {
        let w = with_left_out().await;
        let (task, head) = (w.task, w.head());
        w.change(move |c| record::move_to_task(c, task, vec!["src/menu.ts".into()])).await;
        let id = w.last_move().await;
        let new = w.left("src/menu.ts").await.moved_to.unwrap();
        let patch = w.bench.places.data.join(record::patch_file(&id));

        let w = match step {
            Some(step) => w.cut_off(step, Some(&id)).await,
            None => {
                w.bench.factory.take_effects().await.unwrap();
                w.recommit(&id).await.unwrap();
                w.restart().await
            }
        };
        let copy = snapshot::saved_before(&w.at, task, &id).unwrap().expect("the copy names the move");
        assert_eq!(git_in(&w.at, &["show", &format!("{copy}:src/menu.ts")]), "soup\nsalad", "{step:?}");
        let is_out = matches!(step, Some(Step::Written) | None);
        assert_eq!(w.text("src/menu.ts") == "soup\n", is_out, "{step:?}");
        assert_eq!(patch.exists(), step != Some(Step::Saved), "{step:?}");
        let told = w.read(move |s| s.tasks[&new].left_patch.clone()).await;
        assert_eq!(told.is_some(), step.is_none(), "{step:?}");

        w.carry_out(&id).await.unwrap();
        assert_eq!(w.text("src/menu.ts"), "soup\n", "{step:?}");
        assert_eq!(std::fs::read_to_string(&patch).unwrap().matches("+salad").count(), 1, "{step:?}");
        let (tasks, told) = w.read(move |s| (s.tasks.len(), s.tasks[&new].left_patch.clone())).await;
        assert_eq!((tasks, told), (2, Some(record::patch_file(&id))), "{step:?}");
        assert_eq!((w.head(), git_in(&w.at, &["status", "--porcelain"])), (head, String::new()), "{step:?}");
        git_in(&w.at, &["apply", patch.to_str().unwrap()]);
        assert_eq!(w.text("src/menu.ts"), "soup\nsalad\n", "{step:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_move_between_commits_goes_on_from_what_is_on_the_disk() {
    let steps = [Step::Saved, Step::Staged, Step::Committed, Step::Moved, Step::Indexed, Step::Written];
    for step in steps {
        let w = with_left_out().await;
        let (task, first) = (w.task, w.head());
        w.change(move |c| record::include(c, task, vec!["src/menu.ts".into()])).await;
        let id = w.last_move().await;
        let w = w.cut_off(step, Some(&id)).await;
        w.carry_out(&id).await.unwrap();
        assert_eq!(w.subjects(), ["Change menu.ts", "Refuse late orders"], "{step:?}");
        assert_eq!(git_in(&w.at, &["rev-parse", "HEAD^"]), first, "{step:?}");
        assert_eq!(git_in(&w.at, &["status", "--porcelain"]), "", "{step:?}");
        let last =
            w.read(move |s| s.tasks[&task].candidates.iter().map(|k| k.commit.clone()).collect::<Vec<_>>()).await;
        assert_eq!(last, [first, w.head()], "one new candidate: {step:?}");

        let two = answer(&[("Refuse late orders", &["src/order.ts"]), ("Offer a salad", &["src/menu.ts"])], &[]);
        let w = World::new(&[&two]).await;
        write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
        write(&w.at, "src/menu.ts", "salad\n");
        w.hand_over().await;
        w.change(move |c| record::leave_out(c, task, vec!["src/order.ts".into()])).await;
        let id = w.last_move().await;
        let w = w.cut_off(step, Some(&id)).await;
        w.carry_out(&id).await.unwrap();
        assert_eq!((w.subjects(), w.committed_files()), (vec!["Offer a salad".into()], vec!["src/menu.ts".into()]));
        assert_eq!(w.text("src/order.ts"), "ONE\ntwo\nthree\n", "{step:?}");
        assert_eq!(git_in(&w.at, &["status", "--porcelain"]), " M src/order.ts", "{step:?}");
        assert_eq!(w.left("src/order.ts").await.decision, Some(LeftDecision::LeftOut), "{step:?}");
        assert_eq!(w.read(move |s| s.tasks[&task].candidates.len()).await, 2, "{step:?}");
    }
}

#[tokio::test]
async fn a_discarded_file_comes_back_with_undo() {
    let w = with_left_out().await;
    let task = w.task;
    w.change(move |c| record::discard(c, task, vec!["src/menu.ts".into()])).await;
    let id = w.last_move().await;
    w.carry_out(&id).await.unwrap();
    assert_eq!(w.text("src/menu.ts"), "soup\n");
    assert_eq!(w.left("src/menu.ts").await.decision, Some(LeftDecision::Discarded));
    let undo = id.clone();
    w.change(move |c| record::undo(c, task, undo)).await;
    w.carry_out(&format!("undo-{id}")).await.unwrap();
    assert_eq!(w.text("src/menu.ts"), "soup\nsalad\n");
    assert_eq!(w.left("src/menu.ts").await.decision, None);
}

#[tokio::test]
async fn an_edit_by_hand_is_never_discarded() {
    let mut w = with_left_out().await;
    let task = w.task;
    w.change(move |c| record::discard(c, task, vec!["src/menu.ts".into()])).await;
    w.by_hand.insert("src/menu.ts".into());
    let id = w.last_move().await;
    w.carry_out(&id).await.unwrap();
    assert_eq!(w.text("src/menu.ts"), "soup\nsalad\n");
    assert!(w.sheet().await.note.unwrap().contains("The factory never discards that"));
}

// ---------------------------------------------------------------------------------------------
// Commits afterwards

#[tokio::test]
async fn a_file_goes_in_and_out_again() {
    let w = with_left_out().await;
    let (task, first) = (w.task, w.head());
    w.change(move |c| record::include(c, task, vec!["src/menu.ts".into()])).await;
    let id = w.last_move().await;
    w.carry_out(&id).await.unwrap();
    assert_eq!(w.subjects(), ["Change menu.ts", "Refuse late orders"]);
    assert_eq!(git_in(&w.at, &["rev-parse", "HEAD^"]), first, "the commits before it stay");
    assert_eq!(git_in(&w.at, &["status", "--porcelain"]), "");
    let candidates = w.read(move |s| s.tasks[&task].candidates.len()).await;
    assert_eq!((candidates, w.sheet().await.commits.len()), (2, 2));

    w.change(move |c| record::leave_out(c, task, vec!["src/order.ts".into()])).await;
    let id = w.last_move().await;
    w.carry_out(&id).await.unwrap();
    assert_eq!(w.subjects(), ["Change menu.ts"]);
    assert_eq!(w.text("src/order.ts"), "ONE\ntwo\nthree\n", "it stays in the folder");
    assert_eq!(w.left("src/order.ts").await.decision, Some(LeftDecision::LeftOut));
}

#[tokio::test]
async fn other_words_leave_the_files_alone() {
    let w = with_left_out().await;
    let (task, old) = (w.task, w.head());
    let tree = git_in(&w.at, &["rev-parse", "HEAD^{tree}"]);
    let commit = old.clone();
    w.change(move |c| record::message(c, task, commit, "Refuse orders after ten\n\nThe kitchen is cold.".into())).await;
    let id = w.last_move().await;
    w.carry_out(&id).await.unwrap();
    assert_eq!(git_in(&w.at, &["log", "-1", "--format=%B"]), "Refuse orders after ten\n\nThe kitchen is cold.");
    assert_eq!(git_in(&w.at, &["rev-parse", "HEAD^{tree}"]), tree);
    let candidates = w.read(move |s| s.tasks[&task].candidates.clone()).await;
    assert_eq!((candidates.len(), candidates[0].commit.clone()), (1, w.head()), "the same candidate");
    assert_ne!(w.head(), old);
}

#[tokio::test]
async fn a_pushed_commit_stays_as_it_is() {
    let w = with_left_out().await;
    let (task, pushed) = (w.task, w.head());
    // Each was asked for just before the push. Git's word counts, not the record's.
    let commit = pushed.clone();
    w.change(move |c| record::message(c, task, commit, "Other words".into())).await;
    let words = w.last_move().await;
    git_in(&w.at, &["update-ref", "refs/remotes/origin/factory/1", &pushed]);
    w.carry_out(&words).await.unwrap();
    assert_eq!(w.head(), pushed);
    assert!(w.sheet().await.note.unwrap().contains("This commit is pushed and stays as it is."));

    let case = w.bench.case(task, None, BTreeSet::new()).await.unwrap();
    let place = case.place(&w.bench.places, &w.at).unwrap();
    assert_eq!((place.fixed.as_str(), place.pushed.as_deref()), (pushed.as_str(), Some(pushed.as_str())));

    w.change(move |c| record::include(c, task, vec!["src/menu.ts".into()])).await;
    let id = w.last_move().await;
    w.carry_out(&id).await.unwrap();
    assert_eq!(git_in(&w.at, &["rev-parse", "HEAD^"]), pushed, "a new one goes on top");
    let sheet = w.sheet().await;
    assert_eq!(sheet.commits.iter().map(|k| k.pushed).collect::<Vec<_>>(), [true, false]);
}

#[tokio::test]
async fn a_file_of_a_pushed_commit_is_not_left_out() {
    let two = answer(&[("Refuse late orders", &["src/order.ts"]), ("Offer a salad", &["src/menu.ts"])], &[]);
    let w = World::new(&[&two]).await;
    write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
    write(&w.at, "src/menu.ts", "salad\n");
    w.hand_over().await;
    let (task, pushed) = (w.task, w.head());
    w.change(move |c| record::leave_out(c, task, vec!["src/menu.ts".into()])).await;
    let id = w.last_move().await;
    git_in(&w.at, &["update-ref", "refs/remotes/origin/factory/1", &pushed]);
    w.carry_out(&id).await.unwrap();
    assert_eq!(w.head(), pushed);
    assert!(w.sheet().await.note.unwrap().contains("menu.ts is in a pushed commit, which stays as it is."));
}

#[tokio::test]
async fn a_new_hand_over_keeps_what_was_pushed() {
    let w = with_left_out().await;
    let pushed = w.head();
    git_in(&w.at, &["update-ref", "refs/remotes/origin/factory/1", &pushed]);
    let task = w.task;
    w.change(move |c| record::leave_out(c, task, vec!["src/menu.ts".into()])).await;
    write(&w.at, "src/late.ts", "late\n");
    w.change(move |c| {
        let t = c.state.tasks.get_mut(&task).unwrap();
        t.card.state = TaskState::Building;
        t.candidates.clear();
        Ok(())
    })
    .await;
    w.sort().await.unwrap();
    assert_eq!(git_in(&w.at, &["rev-parse", "HEAD^"]), pushed);
    assert_eq!(git_in(&w.at, &["show", "--name-only", "--format=", "HEAD"]), "src/late.ts");
}

#[tokio::test]
async fn the_same_folder_twice_makes_nothing_new() {
    let w = World::new(&[]).await;
    write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
    write(&w.at, "test-results/late.png", "picture");
    let first = w.sort().await.unwrap();
    let (asked, refs) = (w.ask.asked.lock().len(), w.work_refs());
    let second = w.sort().await.unwrap();
    assert_eq!((second.commit, second.tree), (first.commit, first.tree));
    assert_eq!((w.ask.asked.lock().len(), w.work_refs()), (asked, refs));
}

#[tokio::test]
async fn one_commit_for_each_hand_over_is_not_two() {
    let two = answer(&[("Refuse late orders", &["src/order.ts"]), ("Offer a salad", &["src/menu.ts"])], &[]);
    let one = answer(&[("Refuse late orders", &["src/order.ts", "src/menu.ts"])], &[]);
    for (answers, subject) in
        [(vec![&two, &one], "Refuse late orders"), (vec![&two, &two], "Refuse orders after closing")]
    {
        let answers: Vec<&str> = answers.into_iter().map(String::as_str).collect();
        let w = World::new(&answers).await;
        w.change(|c| {
            c.state.delegation.commit.group = CommitGroup::HandOver;
            Ok(())
        })
        .await;
        write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
        write(&w.at, "src/menu.ts", "salad\n");
        w.sort().await.unwrap();
        assert_eq!(w.subjects(), [subject]);
        assert!(w.ask.asked.lock()[1].contains("exactly one commit."), "the retry says why");
    }
}

#[tokio::test]
async fn the_ticket_leads_when_the_history_does_that() {
    let good = answer(&[("Refuse late orders", &["src/order.ts"])], &[]);
    for answers in [vec![good.as_str()], vec![]] {
        let w = World::new(&answers).await;
        for subject in ["CRT-1 Print the bill", "CRT-2 Count the tables"] {
            git_in(&w.bench.places.root, &["commit", "-q", "--allow-empty", "-m", subject]);
        }
        git_in(&w.at, &["merge", "-q", "--ff-only", "main"]);
        let task = w.task;
        w.change(move |c| {
            let ticket = json!({ "key": "CRT-7", "title": "Late orders", "url": null });
            c.state.tasks.get_mut(&task).unwrap().ticket = serde_json::from_value(ticket).ok();
            Ok(())
        })
        .await;
        assert!(w.read(move |s| s.tasks[&task].ticket.is_some()).await, "the ticket can be read");
        write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
        w.sort().await.unwrap();
        assert!(w.subjects()[0].starts_with("CRT-7 Refuse "), "{:?}", w.subjects());
    }
}

#[tokio::test]
async fn what_sorting_uses_counts_for_the_task() {
    let good = answer(&[("Refuse late orders", &["src/order.ts"])], &[]);
    let w = World::new(&["no answer", &good]).await;
    write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
    w.sort().await.unwrap();
    assert_eq!((w.subjects(), w.ask.asked.lock().len()), (vec!["Refuse late orders".into()], 2));
    let task = w.task;
    let uses = w.read(move |s| s.tasks[&task].uses.clone()).await;
    let ours: Vec<_> = uses.iter().filter(|u| u.role == Role::Committer).collect();
    // The answer that could not be used was paid for too.
    assert_eq!(ours.len(), 2);
    assert_eq!((ours[0].member.as_str(), ours[0].turns[0].state), ("Committer", TaskState::Building));
    assert_eq!(ours[0].turns[0].tokens.as_ref().map(|t| t.fresh), Some(900));
}

// ---------------------------------------------------------------------------------------------
// Lines for .gitignore

#[tokio::test]
async fn a_line_is_ignored_with_one_commit_and_once() {
    let w = World::new(&[]).await;
    w.change(|c| {
        c.state.book.health.ignore = vec!["test-results/".into()];
        Ok(())
    })
    .await;
    write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
    let facts = w.sort().await.unwrap();
    assert_eq!(w.subjects(), ["Refuse orders after closing", "Ignore test-results/"]);
    assert_eq!(w.sheet().await.commits[0].subject, "Ignore test-results/");
    assert_eq!(w.text(".gitignore"), "test-results/\n");
    assert_eq!(facts.files.len(), 1, "it is not what the Builder changed");
    assert_eq!(facts.uncommitted, Vec::<String>::new());

    // Until the task is done the line is still wanted.
    write(&w.at, "src/menu.ts", "salad\n");
    w.sort().await.unwrap();
    assert_eq!(w.subjects().iter().filter(|s| s.ends_with("Ignore test-results/")).count(), 1);
    assert_eq!(w.text(".gitignore"), "test-results/\n");
    git_in(&w.at, &["update-ref", "refs/remotes/origin/factory/1", "HEAD"]);
    write(&w.at, "src/menu.ts", "bread\n");
    w.sort().await.unwrap();
    assert_eq!(w.subjects().iter().filter(|s| s.ends_with("Ignore test-results/")).count(), 1);
}

#[tokio::test]
async fn a_line_that_is_there_already_needs_no_commit() {
    let w = World::new(&[]).await;
    write(&w.bench.places.root, ".gitignore", "test-results/\n");
    git_in(&w.bench.places.root, &["add", ".gitignore"]);
    git_in(&w.bench.places.root, &["commit", "-q", "-m", "Keep results out"]);
    git_in(&w.at, &["merge", "-q", "--ff-only", "main"]);
    w.change(|c| {
        c.state.book.health.ignore = vec!["test-results/".into()];
        Ok(())
    })
    .await;
    write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
    w.sort().await.unwrap();
    assert_eq!(w.subjects(), ["Refuse orders after closing"]);
}

// ---------------------------------------------------------------------------------------------
// Refusals

#[tokio::test]
async fn the_projects_own_folder_is_not_handed_over() {
    let mut w = World::new(&[]).await;
    w.at = w.bench.places.root.clone();
    write(&w.at, "src/order.ts", "ONE\n");
    let error = w.sort().await.unwrap_err();
    assert_eq!(error.message, "This session has no workspace of its own, so there is nothing to hand over.");
    assert!(w.work_refs().is_empty());
}

#[test]
fn only_a_hooks_error_begins_with_a_hook() {
    let hook = told(IdeError::invalid("The project's pre-commit hook refused the commit:\nno tabs"));
    assert!(hook.message.lines().next().unwrap().contains("hook"));
    let other = told(IdeError::invalid("src/webhook.ts, line 3 holds a secret."));
    assert!(!other.message.lines().next().unwrap().contains("hook"));
    assert!(other.message.contains("src/webhook.ts"));
}

#[cfg(unix)]
#[tokio::test]
async fn a_hook_that_refuses_leaves_everything_as_it_was() {
    let w = World::new(&[]).await;
    let hooks = w.bench.places.root.join(".git/hooks");
    hook(&hooks, "pre-commit", &format!("echo 'Tabs are wrong'; echo '{}'; exit 1", with_key("token").trim()));
    write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
    write(&w.at, "src/new.ts", "new\n");
    git_in(&w.at, &["add", "src/new.ts"]);
    let before = (w.head(), git_in(&w.at, &["ls-files", "-s"]), w.files());
    let error = w.sort().await.unwrap_err();
    assert!(error.message.starts_with("The project's pre-commit hook refused the commit:\n"), "{}", error.message);
    assert!(error.message.contains("Tabs are wrong") && !error.message.contains(&fake_key()));
    assert_eq!((w.head(), git_in(&w.at, &["ls-files", "-s"]), w.files()), before);
    let task = w.task;
    assert!(w.read(move |s| s.tasks[&task].sheet.is_none()).await, "nothing is being sorted any more");
    assert!(!w.bench.places.data.join(saved::FOLDER).exists(), "the work itself is not kept twice");
    assert!(!w.bench.places.worktrees.join(format!("commit-{task}")).exists());
}

#[cfg(unix)]
#[tokio::test]
async fn what_a_hook_formats_is_in_the_commit_and_in_the_folder() {
    let mut w = World::new(&[]).await;
    let hooks = w.bench.places.root.join(".git/hooks");
    let format = "for f in src/order.ts src/menu.ts; do tr a-z A-Z < $f > $f.new && cat $f.new > $f && rm $f.new; done";
    hook(&hooks, "pre-commit", format);
    write(&w.at, "src/order.ts", "one!\n");
    write(&w.at, "src/menu.ts", "salad!\n");
    // The Builder goes on with one of them while the commits are made.
    let at = w.at.clone();
    w.bench.watch = Arc::new(move |step| {
        if step == Step::Committed {
            write(&at, "src/menu.ts", "salad and bread\n");
        }
        Ok(())
    });
    let facts = w.sort().await.unwrap();
    assert_eq!(git_in(&w.at, &["show", "HEAD:src/order.ts"]), "ONE!");
    assert_eq!(git_in(&w.at, &["show", "HEAD:src/menu.ts"]), "SALAD!");
    assert_eq!(w.text("src/order.ts"), "ONE!\n");
    assert_eq!(w.text("src/menu.ts"), "salad and bread\n");
    assert_eq!(facts.uncommitted, ["src/menu.ts"]);
}

#[tokio::test]
async fn an_edit_made_meanwhile_is_still_there() {
    for step in STEPS {
        let mut w = World::new(&[]).await;
        write(&w.at, "src/order.ts", "ONE\ntwo\nthree\n");
        let at = w.at.clone();
        w.bench.watch = Arc::new(move |now| {
            if now == step {
                write(&at, "src/order.ts", "ONE\ntwo\nthree\nfour\n");
            }
            Ok(())
        });
        let facts = w.sort().await.unwrap();
        assert_eq!(w.text("src/order.ts"), "ONE\ntwo\nthree\nfour\n", "{step:?}");
        assert_eq!(git_in(&w.at, &["show", "HEAD:src/order.ts"]), "ONE\ntwo\nthree", "{step:?}");
        assert_eq!(facts.uncommitted, ["src/order.ts"], "{step:?}");
    }
}

// ---------------------------------------------------------------------------------------------
// Kinds of files

#[cfg(unix)]
#[tokio::test]
async fn every_kind_of_file_arrives_as_it_is() {
    use std::os::unix::fs::PermissionsExt as _;
    let w = World::new(&[]).await;
    std::fs::rename(w.at.join("src/old.ts"), w.at.join("src/neu und schön.ts")).unwrap();
    std::fs::remove_file(w.at.join("src/gone.ts")).unwrap();
    std::fs::set_permissions(w.at.join("src/run.sh"), std::fs::Permissions::from_mode(0o755)).unwrap();
    std::os::unix::fs::symlink("order.ts", w.at.join("src/link.ts")).unwrap();
    std::fs::write(w.at.join("src/pie.bin"), [0, 159, 146, 150, 13, 10]).unwrap();
    let module = w.at.join("vendor/kitchen");
    std::fs::create_dir_all(&module).unwrap();
    git_in(&module, &["init", "-q", "-b", "main"]);
    git_in(&module, &["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "x"]);

    let facts = w.sort().await.unwrap();
    assert_eq!(facts.uncommitted, Vec::<String>::new());
    let tree = git_in(&w.at, &["-c", "core.quotePath=false", "ls-tree", "-r", "HEAD"]);
    assert!(
        tree.contains("100755 blob") && tree.lines().any(|l| l.starts_with("120000") && l.ends_with("src/link.ts"))
    );
    assert!(tree.contains("src/neu und schön.ts") && !tree.contains("src/old.ts") && !tree.contains("src/gone.ts"));
    assert!(!tree.contains("vendor"), "a repository in the folder is left alone");
    assert!(module.join(".git").exists());
    assert_eq!(git_in(&w.at, &["cat-file", "-s", "HEAD:src/pie.bin"]), "6");
    let sheet = w.sheet().await;
    let renamed = sheet.commits[0].files.iter().find(|f| f.path == "src/neu und schön.ts").unwrap();
    assert_eq!(renamed.from.as_deref(), Some("src/old.ts"));
    assert!(sheet.note.unwrap().contains("vendor/kitchen is a repository of its own"));
}

#[tokio::test]
async fn the_page_reads_what_is_in_and_what_is_out() {
    let w = with_left_out().await;
    let out = w.bench.sheet_diff(w.task, None).await.unwrap();
    assert!(out.contains("+salad") && !out.contains("+ONE"), "{out}");
    let commit = w.sheet().await.commits[0].commit.clone();
    let commit = w.bench.sheet_diff(w.task, Some(commit)).await.unwrap();
    assert!(commit.contains("+ONE") && !commit.contains("+salad"), "{commit}");
    w.bench.sheet_diff(w.task, Some("main".into())).await.unwrap_err();
}

#[tokio::test(flavor = "multi_thread")]
async fn what_somebody_wrote_beside_the_commits_is_saved_first() {
    let mut w = World::new(&[]).await;
    write(&w.at, "src/menu.ts", "soup\nsalad\n");
    let copy = w.bench.places.worktrees.join(format!("commit-{}", w.task));
    let recovered = w.bench.places.data.join(saved::FOLDER);
    let saved =
        |folder: &str, path: &str| std::fs::read_to_string(recovered.join(folder).join("files").join(path)).unwrap();
    let name = format!("commit-{}", w.task);

    // While the commits are made.
    let at = copy.clone();
    w.bench.watch = Arc::new(move |step| {
        match step {
            Step::Staged => write(&at, "src/order.ts", "one\nbefore the commit\n"),
            Step::Committed => write(&at, "notes.txt", "after the commit\n"),
            _ => {}
        }
        Ok(())
    });
    w.sort().await.unwrap();
    assert_eq!(saved(&name, "src/order.ts"), "one\nbefore the commit\n");
    assert_eq!(saved(&format!("{name}-2"), "notes.txt"), "after the commit\n");
    assert!(!copy.exists());
    assert_eq!(w.committed_files(), ["src/menu.ts"], "it is in no commit");

    // In one that an interruption left.
    w.bench.watch = Arc::new(|_| Ok(()));
    write(&w.at, "src/menu.ts", "soup\nbread\n");
    let w = w.cut_off(Step::Staged, None).await;
    write(&copy, "later.txt", "after the crash\n");
    w.sort().await.unwrap();
    assert_eq!(saved(&format!("{name}-3"), "later.txt"), "after the crash\n");
    assert!(!copy.exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_folder_a_crash_left_is_moved_and_the_hand_over_goes_on() {
    let w = World::new(&[]).await;
    write(&w.at, "src/menu.ts", "soup\nsalad\n");
    let w = w.cut_off(Step::Staged, None).await;
    let name = format!("commit-{}", w.task);
    let copy = w.bench.places.worktrees.join(&name);
    write(&copy, "notes.txt", "mine\n");
    // Not complete: Git still has it locked, and it is no checkout.
    git_in(&w.bench.places.root, &["worktree", "lock", copy.to_str().unwrap()]);
    std::fs::remove_file(copy.join(".git")).unwrap();

    w.sort().await.unwrap();
    assert_eq!(w.committed_files(), ["src/menu.ts"]);
    let moved = w.bench.places.data.join(saved::FOLDER).join(&name);
    assert_eq!(std::fs::read_to_string(moved.join("notes.txt")).unwrap(), "mine\n");
    assert!(moved.join("src/order.ts").is_file(), "all of it is there");
    assert!(!copy.exists());
    assert!(!git_in(&w.bench.places.root, &["worktree", "list"]).contains(&name));
    let said = w.notices().await;
    assert_eq!(said.len(), 1, "{said:?}");
    assert!(said[0].ends_with(&format!("moved to {}.", moved.display())), "{said:?}");

    // Nothing is in the way any more.
    write(&w.at, "src/menu.ts", "soup\nbread\n");
    w.sort().await.unwrap();
    assert_eq!(w.notices().await.len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_folder_that_cannot_be_moved_refuses_the_hand_over() {
    let w = World::new(&[]).await;
    write(&w.at, "src/menu.ts", "soup\nsalad\n");
    let w = w.cut_off(Step::Staged, None).await;
    let copy = w.bench.places.worktrees.join(format!("commit-{}", w.task));
    write(&copy, "notes.txt", "mine\n");
    let recovered = w.bench.places.data.join(saved::FOLDER);
    std::fs::write(&recovered, "in the way").unwrap();
    let (head, files) = (w.head(), w.files());

    let error = w.sort().await.unwrap_err().message;
    assert!(error.contains(&*copy.to_string_lossy()) && error.contains("Move it somewhere else"), "{error}");
    assert_eq!(std::fs::read_to_string(copy.join("notes.txt")).unwrap(), "mine\n");
    assert_eq!((w.head(), w.files()), (head, files));
    assert!(w.notices().await.is_empty());

    std::fs::remove_file(&recovered).unwrap();
    w.sort().await.unwrap();
    assert!(!copy.exists() && recovered.join(format!("commit-{}", w.task)).join("files/notes.txt").is_file());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_that_cannot_be_saved_does_not_stop_its_commits() {
    let mut w = World::new(&[]).await;
    write(&w.at, "src/menu.ts", "soup\nsalad\n");
    let name = format!("commit-{}", w.task);
    let at = w.bench.places.worktrees.join(&name);
    w.bench.watch = Arc::new(move |step| {
        if step == Step::Staged {
            git_in(&at, &["update-index", "--skip-worktree", "src/order.ts"]);
            write(&at, "src/order.ts", "mine\n");
        }
        Ok(())
    });
    w.sort().await.unwrap();
    assert_eq!(w.committed_files(), ["src/menu.ts"]);
    let kept = w.bench.places.data.join(saved::FOLDER).join(&name);
    assert_eq!(std::fs::read_to_string(kept.join("src/order.ts")).unwrap(), "mine\n");
}

#[tokio::test]
async fn nothing_is_kept_of_a_folder_that_is_cleaned_up() {
    let w = with_left_out().await;
    assert!(!w.work_refs().is_empty());
    forget(&w.bench.places, w.task).unwrap();
    assert_eq!(git_in(&w.at, &["for-each-ref", "refs/openidea/factory/"]), "");
}
