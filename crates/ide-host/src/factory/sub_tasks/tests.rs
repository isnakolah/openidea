//! Against a Jira on this machine that writes down everything that was sent to it. It can lose its
//! answer after it did what it was asked.

use super::super::on_word::tests::setup;
use super::*;
use ide_factory::{Brief, BriefRow, FactoryPaths, LandingWay, Mirror, MirrorKind, Verdict};
use ide_jira::{Auth, JiraSite};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};

const PARENT: &str = "CRT-820";

struct World {
    issues: BTreeMap<String, Value>,
    next: u32,
    /// Sub-task type of the project.
    has_type: bool,
    /// Jira's words for why it makes none.
    refuses: Option<Value>,
    /// The next answers to a new sub-task that get lost. It is made all the same.
    lost: u32,
    /// It is down: nothing is made either.
    down: bool,
    can_delete: bool,
    can_assign: bool,
    /// `make CRT-831 Points per guest`, in the order they came.
    writes: Vec<String>,
    /// Every search that was asked, and what it finds.
    searched: Vec<String>,
    finds: Vec<Value>,
}

impl World {
    fn issue(&self, key: &str) -> Value {
        let mut issue = self.issues[key].clone();
        let of = |v: &Value| v["fields"]["parent"]["key"].as_str() == Some(key);
        let subs = self.issues.values().filter(|v| of(v));
        issue["fields"]["subtasks"] = subs.map(|v| json!({ "key": v["key"], "fields": {} })).collect();
        issue
    }

    /// `None`: the connection is closed without an answer.
    fn answer(&mut self, method: &str, path: &str, body: &Value) -> Option<(u16, Value)> {
        let (path, query) = path.split_once('?').unwrap_or((path, ""));
        let path = path.trim_start_matches("/rest/api/2/");
        if path == "search" {
            self.searched.push(query.to_owned());
        }
        let parts: Vec<&str> = path.split('/').collect();
        if self.down {
            return Some((503, json!({ "message": "Jira is starting" })));
        }
        Some(match (method, parts.as_slice()) {
            ("GET", ["search"]) => (200, json!({ "issues": self.finds })),
            ("GET", ["myself"]) => (200, json!({ "name": "ida", "displayName": "Ida Holm" })),
            ("GET", ["project", "CRT"]) => {
                let mut types = vec![json!({ "id": "1", "name": "Story", "subtask": false })];
                if self.has_type {
                    types.push(json!({ "id": "5", "name": "Sub-task", "subtask": true }));
                }
                (200, json!({ "key": "CRT", "issueTypes": types }))
            }
            ("POST", ["issue"]) => {
                if let Some(why) = &self.refuses {
                    return Some((400, json!({ "errorMessages": [], "errors": why })));
                }
                let fields = &body["fields"];
                assert_eq!((&fields["project"]["key"], &fields["issuetype"]["id"]), (&json!("CRT"), &json!("5")));
                let key = format!("CRT-{}", self.next);
                self.next += 1;
                let parent = fields["parent"]["key"].as_str().unwrap();
                let made = sub_task(&key, parent, fields["summary"].as_str().unwrap(), &fields["description"], "ida");
                self.issues.insert(key.clone(), made);
                self.writes.push(format!("make {key} {}", fields["summary"].as_str().unwrap()));
                if self.lost > 0 {
                    self.lost -= 1;
                    return None;
                }
                (201, json!({ "id": "1", "key": key }))
            }
            (_, ["issue", key, ..]) if !self.issues.contains_key(*key) => {
                (404, json!({ "errorMessages": ["Issue Does Not Exist"], "errors": {} }))
            }
            ("GET", ["issue", key]) => (200, self.issue(key)),
            ("PUT", ["issue", key, "assignee"]) => {
                if !self.can_assign {
                    return Some((400, json!({ "errors": { "assignee": "You can't assign issues." } })));
                }
                self.writes.push(format!("assign {key} {}", body["name"].as_str().unwrap()));
                self.issues.get_mut(*key).unwrap()["fields"]["assignee"] =
                    json!({ "name": "ida", "displayName": "Ida Holm" });
                (204, Value::Null)
            }
            ("DELETE", ["issue", key]) => {
                if !self.can_delete {
                    return Some((403, json!({ "errorMessages": ["You do not have permission to delete issues."] })));
                }
                self.writes.push(format!("delete {key}"));
                self.issues.remove(*key);
                (204, Value::Null)
            }
            _ => panic!("{method} {path}"),
        })
    }
}

fn sub_task(key: &str, parent: &str, summary: &str, description: &Value, by: &str) -> Value {
    json!({ "id": "1", "key": key, "fields": {
        "summary": summary, "description": description, "parent": { "key": parent },
        "issuetype": { "id": "5", "name": "Sub-task", "subtask": true },
        "status": { "name": "To Do", "statusCategory": { "key": "new" } },
        "reporter": { "name": by, "displayName": by }, "assignee": null,
        "comment": { "comments": [] }, "attachment": [], "issuelinks": [], "worklog": { "worklogs": [] },
    } })
}

fn serve(mut stream: TcpStream, world: &Mutex<World>) -> std::io::Result<()> {
    let mut read = Vec::new();
    let (head, body) = loop {
        let mut part = [0u8; 4096];
        let n = stream.read(&mut part)?;
        read.extend_from_slice(&part[..n]);
        let text = String::from_utf8_lossy(&read).into_owned();
        if let Some((head, body)) = text.split_once("\r\n\r\n") {
            let lines = head.to_ascii_lowercase();
            let length = lines.lines().find_map(|l| l.strip_prefix("content-length:")?.trim().parse().ok());
            if n == 0 || body.len() >= length.unwrap_or(0) {
                break (head.to_owned(), body.to_owned());
            }
        }
        if n == 0 {
            return Ok(());
        }
    };
    let mut first = head.split(' ');
    let (method, path) = (first.next().unwrap_or_default(), first.next().unwrap_or_default());
    let body = serde_json::from_str(&body).unwrap_or(Value::Null);
    let Some((code, answer)) = world.lock().answer(method, path, &body) else { return Ok(()) };
    let answer = if code == 204 { String::new() } else { answer.to_string() };
    let kind = "Content-Type: application/json\r\nConnection: close";
    write!(stream, "HTTP/1.1 {code} X\r\n{kind}\r\nContent-Length: {}\r\n\r\n{answer}", answer.len())
}

struct Place {
    _dir: tempfile::TempDir,
    factory: Factory,
    world: Arc<Mutex<World>>,
    client: JiraClient,
}

fn row(repository: &str, name: &str, title: &str) -> BriefRow {
    BriefRow {
        repository: repository.into(),
        name: name.into(),
        verdict: Verdict::Changes,
        text: String::new(),
        title: Some(title.into()),
        goal: Some(format!("{title}, for **every** guest. Ask [~noor].")),
        evidence: vec![],
        needed: true,
        without: false,
        by_you: false,
    }
}

fn ticket(key: &str) -> Ticket {
    Ticket { key: key.into(), title: "Guests collect points".into(), kind: None, url: None }
}

impl Place {
    /// CRT-820, approved, with the parts #61 in `shared-contracts` and #62 in home.
    async fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let (root, data) = (dir.path().join("root"), dir.path().join("data"));
        std::fs::create_dir_all(&root).unwrap();
        let factory = Factory::activate(FactoryPaths { root, data }, setup()).await.unwrap();
        let made = factory.record(|c| {
            let mut whole = TaskRecord::new(57, "Guests collect points", c.now_ms);
            whole.ticket = Some(ticket(PARENT));
            whole.parts = vec![61, 62];
            whole.brief = Some(Brief {
                state: BriefState::Approved,
                rows: vec![
                    row("shared-contracts", "shared-contracts", "Points per guest"),
                    row(HOME, "orders", "Points per guest"),
                ],
                questions: vec![],
                landing: LandingWay::OnTheirOwn,
                steps: vec![],
                why: None,
                kept: vec![],
                read: 2,
                took_ms: 0.0,
                at_ms: 0.0,
                approved_ms: Some(1.0),
                trouble: None,
                revision: 1,
            });
            c.state.tasks.insert(57, whole);
            for (id, repository) in [(61, Some("shared-contracts")), (62, None)] {
                let mut part = TaskRecord::new(id, "Points per guest", c.now_ms);
                part.card.part_of = Some(57);
                part.card.repository = repository.map(str::to_owned);
                c.state.tasks.insert(id, part);
            }
            Ok(())
        });
        made.await.unwrap();

        let parent = json!({ "id": "1", "key": PARENT, "fields": {
            "summary": "Guests collect points", "status": { "name": "To Do", "statusCategory": { "key": "new" } },
        } });
        let world = Arc::new(Mutex::new(World {
            issues: BTreeMap::from([(PARENT.to_owned(), parent)]),
            next: 831,
            has_type: true,
            refuses: None,
            lost: 0,
            down: false,
            can_delete: true,
            can_assign: true,
            writes: vec![],
            searched: vec![],
            finds: vec![],
        }));
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let site = JiraSite::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let answers = world.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let _ = serve(stream, &answers);
            }
        });
        let client = JiraClient::new(site, Auth::only_pat("made-up".into()));
        Self { _dir: dir, factory, world, client }
    }

    async fn change(&self, f: impl FnOnce(&mut State) + Send) {
        let done = self.factory.record(|c| {
            f(c.state);
            Ok(())
        });
        done.await.unwrap();
    }

    async fn make(&self, task: u32) -> IdeResult<EffectOutcome> {
        let Asked::For(part) = self.factory.read(|s| asked(s, task)).await.unwrap() else { panic!("no part") };
        make_in(&self.client, &self.factory, task, &part, &CancellationToken::new()).await
    }

    async fn remove(&self, key: &str) -> EffectOutcome {
        let of = self.factory.read(|s| s.book.sub_tasks.iter().find(|(_, k)| *k == key).map(|(id, _)| *id));
        let task = of.await.unwrap().or(Some(61));
        remove_in(&self.client, &self.factory, task, key, &CancellationToken::new()).await.unwrap()
    }

    /// The answer reaches the record, as the engine takes it in.
    async fn told(&self, task: u32, key: &str) {
        let key = key.to_owned();
        self.change(move |s| {
            s.book.sub_task_tries.remove(&task);
            s.book.sub_tasks.insert(task, key);
        })
        .await;
    }

    async fn tried(&self, task: u32) -> Option<SubTaskTry> {
        self.factory.read(move |s| s.book.sub_task_tries.get(&task).cloned()).await.unwrap()
    }

    /// What was sent as the description of `key`.
    fn description(&self, key: &str) -> String {
        self.world.lock().issues[key]["fields"]["description"].as_str().unwrap().to_owned()
    }

    fn by_hand(&self, key: &str, by: &str) {
        let made = sub_task(key, PARENT, "Points per guest", &json!("Written by hand"), by);
        self.world.lock().issues.insert(key.into(), made);
    }

    fn writes(&self) -> Vec<String> {
        self.world.lock().writes.clone()
    }

    fn made(&self) -> usize {
        self.writes().iter().filter(|w| w.starts_with("make")).count()
    }
}

fn key(outcome: IdeResult<EffectOutcome>) -> String {
    match outcome.unwrap() {
        EffectOutcome::SubTaskMade { ticket } => ticket.key,
        other => panic!("{other:?}"),
    }
}

fn reason(outcome: IdeResult<EffectOutcome>) -> String {
    match outcome.unwrap() {
        EffectOutcome::SubTaskRefused { reason } => reason,
        other => panic!("{other:?}"),
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn each_part_gets_one_that_says_what_was_approved_and_nothing_else() {
    let p = Place::new().await;
    // Two parts of the same title: one is made after the other, so each knows the other's.
    assert_eq!(key(p.make(61).await), "CRT-831");
    p.told(61, "CRT-831").await;
    assert_eq!(key(p.make(62).await), "CRT-832");
    let all =
        ["make CRT-831 Points per guest", "assign CRT-831 ida", "make CRT-832 Points per guest", "assign CRT-832 ida"];
    assert_eq!(p.writes(), all);
    for key in ["CRT-831", "CRT-832"] {
        assert_eq!(p.description(key), "Points per guest, for *every* guest. Ask [noor].");
    }
    let sent = p.world.lock().issues["CRT-832"].to_string().to_lowercase();
    for word in ["openidea", "factory", "agent", "architect"] {
        assert!(!sent.contains(word), "{word}: {sent}");
    }
    let tried = p.tried(62).await.unwrap();
    assert_eq!((tried.parent.as_str(), tried.summary.as_str()), (PARENT, "Points per guest"));
    assert_eq!(tried.known, ["CRT-831".to_owned()].into());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_whose_answer_was_lost_is_found_and_not_made_again() {
    let p = Place::new().await;
    p.world.lock().lost = 1;
    assert_eq!(key(p.make(61).await), "CRT-831");
    assert_eq!(p.made(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn after_a_restart_between_the_request_and_its_answer_it_is_found() {
    let p = Place::new().await;
    let Asked::For(part) = p.factory.read(|s| asked(s, 61)).await.unwrap() else { panic!("no part") };
    // The app ended as the request was on its way: the record has it, and nobody heard the answer.
    let tried = SubTaskTry {
        parent: PARENT.into(),
        summary: part.summary.clone(),
        description: part.description.clone(),
        at_ms: 1.0,
        known: BTreeSet::new(),
    };
    p.change(|s| drop(s.book.sub_task_tries.insert(61, tried))).await;
    p.world.lock().lost = 1;
    let cancel = CancellationToken::new();
    let made = api::create_sub_task(&p.client, PARENT, "CRT", "5", &part.summary, &part.description, &cancel);
    assert!(!is_refusal(&made.await.unwrap_err()), "nobody knows whether it was made");
    // A card of the ticket may be on the board by now.
    p.change(|s| {
        let mut card = TaskRecord::new(70, "Points per guest", 0.0);
        card.card.mirror = Some(Mirror {
            kind: MirrorKind::Following,
            key: "CRT-831".into(),
            status: "To Do".into(),
            category: None,
            issue_type: None,
            assignee: None,
            updated: None,
            pull_requests: vec![],
            comments: None,
            gone: false,
            parent: Some(PARENT.into()),
        });
        s.tasks.insert(70, card);
    })
    .await;
    assert_eq!(key(p.make(61).await), "CRT-831");
    assert_eq!(p.made(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_second_try_sends_what_was_approved() {
    let p = Place::new().await;
    // It came to nothing: the record has the request, and Jira has no sub-task.
    p.world.lock().down = true;
    assert!(p.make(61).await.is_err());
    p.world.lock().down = false;
    let Asked::For(part) = p.factory.read(|s| asked(s, 61)).await.unwrap() else { panic!("no part") };
    let tried = SubTaskTry {
        parent: PARENT.into(),
        summary: part.summary.clone(),
        description: part.description.clone(),
        ..SubTaskTry::default()
    };
    p.change(|s| {
        s.book.sub_task_tries.insert(61, tried);
        // The card is written anew meanwhile, and so is where it belongs.
        let t = s.tasks.get_mut(&61).unwrap();
        (t.card.title, t.goal) = ("Another title".into(), "Another goal".into());
        t.card.repository = Some("payments".into());
    })
    .await;
    assert_eq!(key(p.make(61).await), "CRT-831");
    assert_eq!(p.writes()[0], "make CRT-831 Points per guest");
    assert_eq!(p.description("CRT-831"), "Points per guest, for *every* guest. Ask [noor].");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_the_person_wrote_with_the_same_title_is_left_alone() {
    let p = Place::new().await;
    p.by_hand("CRT-801", "ida");
    p.world.lock().lost = 1;
    assert_eq!(key(p.make(61).await), "CRT-831", "not the one that was there before");
    p.told(61, "CRT-831").await;

    // The answer of the second part is lost, and somebody else writes one meanwhile.
    p.world.lock().lost = 1;
    p.by_hand("CRT-802", "ida");
    assert_eq!(key(p.make(62).await), "CRT-832");
    assert_eq!(p.made(), 2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn two_that_could_be_it_are_the_persons_to_settle() {
    let p = Place::new().await;
    p.change(|s| {
        let tried = SubTaskTry { parent: PARENT.into(), summary: "Points per guest".into(), ..SubTaskTry::default() };
        s.book.sub_task_tries.insert(61, tried);
    })
    .await;
    // Somebody else's with these words is none of them.
    for (key, by) in [("CRT-801", "ida"), ("CRT-802", "ida"), ("CRT-803", "noor")] {
        p.by_hand(key, by);
    }
    let why = "It may be there already, as CRT-801 or CRT-802. Delete what is too much there, then try again";
    assert_eq!(reason(p.make(61).await), why);
    assert!(p.writes().is_empty() && p.tried(61).await.is_some());
    // The person deletes one, and "Try Again" takes the other.
    p.world.lock().issues.remove("CRT-802");
    assert_eq!(key(p.make(61).await), "CRT-801");
    assert_eq!(p.made(), 0);

    // Nobody can tell who wrote this one.
    let p = Place::new().await;
    p.change(|s| {
        let tried = SubTaskTry { parent: PARENT.into(), summary: "Points per guest".into(), ..SubTaskTry::default() };
        s.book.sub_task_tries.insert(61, tried);
    })
    .await;
    p.by_hand("CRT-801", "ida");
    p.world.lock().issues.get_mut("CRT-801").unwrap()["fields"]["reporter"] = Value::Null;
    assert!(reason(p.make(61).await).starts_with("It may be there already, as CRT-801."));
    assert_eq!(p.made(), 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn when_the_look_fails_nothing_is_made() {
    let p = Place::new().await;
    p.change(|s| {
        let tried = SubTaskTry { parent: PARENT.into(), summary: "Points per guest".into(), ..SubTaskTry::default() };
        s.book.sub_task_tries.insert(61, tried);
    })
    .await;
    p.world.lock().down = true;
    let failed = p.make(61).await.unwrap_err().message;
    assert!(failed.starts_with("Jira does not say whether it is there already"), "{failed}");
    p.world.lock().down = false;
    assert!(p.writes().is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn earlier_tickets_are_read_for_how_they_are_written() {
    let p = Place::new().await;
    let cancel = CancellationToken::new();
    let read = || api::recent_texts(&p.client, "CRT", PARENT, 5, &cancel);
    assert!(read().await.unwrap().is_empty());
    let searched = std::mem::take(&mut p.world.lock().searched);
    // No sub-tasks: ordinary ones are looked for.
    assert_eq!(searched.len(), 2, "{searched:?}");
    assert!(!searched[0].contains("not+in") && !searched[0].contains("not%20in"), "{searched:?}");
    p.world.lock().finds = (0..7)
        .map(|n| json!({ "fields": { "summary": format!("Add {n}"), "description": "h3. Why\n* It is slow" } }))
        .chain([json!({ "fields": { "summary": "Bare", "description": null } })])
        .collect();
    let texts = read().await.unwrap();
    assert_eq!(texts.len(), 5);
    assert_eq!((texts[0].0.as_str(), texts[0].1.starts_with("### Why")), ("Add 0", true), "{texts:?}");
    assert!(p.writes().is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_jira_that_is_down_is_asked_again_later() {
    let p = Place::new().await;
    p.world.lock().down = true;
    assert_eq!(p.make(61).await.unwrap_err().kind, ErrorKind::Io);
    p.world.lock().down = false;
    assert_eq!(key(p.make(61).await), "CRT-831");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn what_jira_refuses_comes_with_its_words() {
    let p = Place::new().await;
    p.world.lock().refuses = Some(json!({ "customfield_10001": "Team is required." }));
    assert_eq!(reason(p.make(61).await), "Team is required");
    assert!(p.tried(61).await.is_none(), "nothing was made, so nothing is looked for");
    p.world.lock().has_type = false;
    assert_eq!(reason(p.make(61).await), "CRT has no sub-tasks in Jira");
    p.world.lock().has_type = true;
    p.world.lock().issues.clear();
    assert_eq!(reason(p.make(61).await), "Issue Does Not Exist");
    assert!(p.writes().is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_that_can_not_be_assigned_is_made_all_the_same() {
    let p = Place::new().await;
    p.world.lock().can_assign = false;
    assert_eq!(key(p.make(61).await), "CRT-831");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn nothing_is_made_before_the_person_approved() {
    let p = Place::new().await;
    p.change(|s| {
        let brief = s.tasks.get_mut(&57).unwrap().brief.as_mut().unwrap();
        (brief.state, brief.approved_ms) = (BriefState::Waits, None);
    })
    .await;
    assert_eq!(p.make(61).await.unwrap(), EffectOutcome::Done);
    p.change(|s| s.tasks.get_mut(&57).unwrap().brief = None).await;
    assert_eq!(p.make(61).await.unwrap(), EffectOutcome::Done);
    assert!(p.writes().is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_that_was_made_before_the_approval_was_taken_back_is_told() {
    let p = Place::new().await;
    assert_eq!(key(p.make(61).await), "CRT-831");
    p.change(|s| s.tasks.get_mut(&57).unwrap().brief.as_mut().unwrap().state = BriefState::Waits).await;
    assert_eq!(key(p.make(61).await), "CRT-831", "or nobody would delete it");
    assert_eq!(p.made(), 1);
    // And when there is none, none is made.
    p.world.lock().issues.remove("CRT-831");
    assert_eq!(p.make(61).await.unwrap(), EffectOutcome::Done);
    assert_eq!(p.made(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_task_that_is_no_part_or_has_a_ticket_asks_nothing_of_jira() {
    let p = Place::new().await;
    p.change(|s| {
        s.tasks.get_mut(&61).unwrap().ticket = Some(ticket("CRT-840"));
        s.tasks.insert(47, TaskRecord::new(47, "Refuse late orders", 0.0));
        s.tasks.get_mut(&57).unwrap().ticket = None;
    })
    .await;
    let all = p.factory.read(|s| [61, 47, 99, 62].map(|id| asked(s, id))).await.unwrap();
    assert_eq!(all, [Asked::Nothing, Asked::Nothing, Asked::Nothing, Asked::NoParent]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn only_an_unused_one_on_record_is_deleted() {
    let p = Place::new().await;
    assert_eq!(key(p.make(61).await), "CRT-831");
    p.told(61, "CRT-831").await;
    assert_eq!(key(p.make(62).await), "CRT-832");
    p.told(62, "CRT-832").await;
    // It looks just like ours, and the record knows nothing of it.
    p.by_hand("CRT-801", "ida");
    assert_eq!(reason(Ok(p.remove("CRT-801").await)), "CRT-801 was not made here, so it was not deleted.");
    let said = json!({ "comments": [{ "id": "1" }] });
    p.world.lock().issues.get_mut("CRT-832").unwrap()["fields"]["comment"] = said;
    let why = "CRT-832 is in use in Jira, so it was not deleted. Close it there.";
    assert_eq!(reason(Ok(p.remove("CRT-832").await)), why);

    p.world.lock().can_delete = false;
    let why = "Jira did not let CRT-831 be deleted. Close it there.";
    assert_eq!(reason(Ok(p.remove("CRT-831").await)), why);
    p.world.lock().can_delete = true;
    assert_eq!(p.remove("CRT-831").await, EffectOutcome::Done);
    // The answer was lost: it is gone, and that is what was wanted.
    assert_eq!(p.remove("CRT-831").await, EffectOutcome::Done);
    let gone: Vec<_> = p.writes().into_iter().filter(|w| w.starts_with("delete")).collect();
    assert_eq!(gone, ["delete CRT-831"]);

    // Without a record of it nothing is deleted.
    p.change(|s| s.book.sub_tasks.clear()).await;
    assert_eq!(reason(Ok(p.remove("CRT-832").await)), "CRT-832 was not made here, so it was not deleted.");
    assert!(p.world.lock().issues.contains_key("CRT-832"));
}
