use super::super::resources::{self, Places};
use super::super::{on_word, versions};
use super::*;
use ide_factory::state::TaskRecord;
use ide_factory::{
    CommitFileState, CommitState, FactoryPaths, LeftFile, LeftReason, ProofKind, SheetCommit, SheetFile, WorkspaceState,
};
use serde_json::json;
use std::sync::atomic::AtomicBool;

/// Made up, and put together only here.
fn token() -> String {
    ["ghp_", "4Kd9Xz2Lq7Rm5Tn8Vb3W"].concat()
}

/// A value that only its secret file tells.
const PHRASE: &str = "blue-kettle-song";

#[derive(Default)]
struct Kept {
    place: Option<PathBuf>,
    facts: Mutex<Facts>,
    not_ours: AtomicBool,
    finished: Vec<u32>,
}

impl Record for Kept {
    fn is_ours(&self) -> bool {
        !self.not_ours.load(Ordering::Acquire)
    }

    fn facts(&self, _: u32) -> Option<Facts> {
        Some(self.facts.lock().clone())
    }

    fn place(&self, _: u32) -> Option<PathBuf> {
        self.place.clone()
    }

    fn open(&self) -> Vec<u32> {
        (1..100).filter(|t| !self.finished.contains(t)).collect()
    }

    fn finished(&self) -> Vec<u32> {
        self.finished.clone()
    }
}

/// The tests tell the worker themselves what was read.
fn nobody() -> mpsc::WeakUnboundedSender<Said> {
    mpsc::unbounded_channel().0.downgrade()
}

struct Desk {
    dir: tempfile::TempDir,
    worker: Worker,
    /// Looks are paced; each one here comes a while after the last.
    later: Duration,
}

impl Desk {
    fn new(facts: Facts) -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("data")).unwrap();
        let worker = Self::worker(dir.path(), facts);
        Self { dir, worker, later: Duration::ZERO }
    }

    fn worker(base: &Path, facts: Facts) -> Worker {
        let mut worker = Worker::new(base.join("data"), Arc::new(Hub::new()), HiddenBy::default(), nobody());
        worker.since_ms = 0.0;
        let record = Arc::new(Kept { facts: Mutex::new(facts), ..Kept::default() });
        worker.hear(Said::Attached { record, agents: Weak::new() });
        worker
    }

    /// The host ends and another one goes on.
    fn restart(&mut self) {
        self.worker = Self::worker(self.dir.path(), Facts::default());
    }

    fn data(&self) -> PathBuf {
        self.dir.path().join("data")
    }

    /// A member sits down, in a folder of its own.
    fn sit(&mut self, member: &str, task: Of) -> PathBuf {
        let place = self.dir.path().join("worktrees").join(member);
        std::fs::create_dir_all(&place).unwrap();
        let session = Session {
            who: Who::of(&seat(member, task)).unwrap(),
            real: ide_core::canonicalize(&place).unwrap(),
            hidden: Hidden::of_folder(&place),
            unread: None,
            is_late: false,
            is_gone: false,
            place: place.clone(),
            said: None,
            next: None,
            tools: HashMap::new(),
            ended: HashSet::new(),
            page: None,
        };
        let folder = Folder {
            place: place.clone(),
            member: member.to_owned(),
            hidden: Some(session.hidden.clone()),
            again: false,
        };
        self.worker.hidden.lock().folders.insert(member.to_owned(), folder);
        self.worker.sessions.insert(member.to_owned(), session);
        place
    }

    /// `member`'s entry `index` is `entry` now.
    fn does(&mut self, member: &str, index: u32, entry: Value) {
        let entry = serde_json::from_value(entry).unwrap();
        let event = AgentEvent::Entry { task: member.to_owned(), subagent: None, index, entry };
        self.worker.hear(Said::Agent(Box::new(event)));
    }

    fn prints(&mut self, member: &str, index: u32, from: usize, text: &str) {
        let (task, from, text) = (member.to_owned(), from as u32, text.to_owned());
        self.worker.hear(Said::Agent(Box::new(AgentEvent::ToolOutput { task, subagent: None, index, from, text })));
    }

    fn look(&mut self) {
        self.later += LOOK * 2;
        self.worker.look(Instant::now() + self.later);
    }

    fn steps(&self, of: Of) -> Vec<WorkStep> {
        store::read(&self.data(), of).unwrap()
    }

    fn body(&self, of: Of, id: u32) -> StepBody {
        store::body(&self.data(), of, id).unwrap()
    }

    /// Everything that is stored, and everything a window could be told.
    fn all(&self) -> String {
        let mut out = String::new();
        for of in store::lists(&self.data()) {
            let name = of.map_or("lead".into(), |t| t.to_string());
            for entry in std::fs::read_dir(self.data().join(FOLDER).join(name)).unwrap() {
                out.push_str(&String::from_utf8_lossy(&std::fs::read(entry.unwrap().path()).unwrap()));
            }
            let target = of.map_or(FollowTarget::Lead, |task| FollowTarget::Task { task });
            let mut follower = Follower::new(target, 0);
            let due = follower.due(&self.worker.hub, &Team::default(), Instant::now());
            out.push_str(&serde_json::to_string(&due.events).unwrap());
            let first = follower.begin(&self.worker.hub, &self.data()).unwrap();
            out.push_str(&serde_json::to_string(&first).unwrap());
        }
        out
    }
}

fn seat(member: &str, task: Of) -> AgentTaskFactory {
    let role = member.split('-').next().unwrap().to_lowercase();
    AgentTaskFactory { project: "orders".into(), member: member.into(), role, task, candidate: None, rules: None }
}

/// A call of a tool as agents report it, with `more` in place of its usual parts.
fn tool(title: &str, kind: &str, status: &str, more: Value) -> Value {
    let mut entry = json!({
        "type": "tool", "id": "t", "title": title, "kind": kind, "status": status, "locations": [], "output": null,
        "diffs": [],
    });
    entry.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    entry
}

fn done(title: &str, kind: &str, more: Value) -> Value {
    tool(title, kind, "completed", more)
}

fn edited(path: &str, old: &str, new: &str, at: f64) -> Value {
    let diff = json!({
        "path": path, "added": 1, "removed": 1, "oldText": old, "newText": new,
        "preview": { "patch": format!("@@ -4,1 +4,1 @@\n-{old}\n+{new}\n"), "numbered": true, "truncated": false },
    });
    done("Edit", "edit", json!({ "diffs": [diff], "startedMs": at, "endedMs": at + 100.0 }))
}

fn step_of(entry: &Value, role: Role, facts: &Facts) -> Option<Draft> {
    let (place, hidden) = (PathBuf::from("/work/shop"), Hidden::default());
    let ground = Ground { place: &place, real: &place, hidden: &hidden, role, facts, page: None, now_ms: 10.0 };
    words::of_tool(&serde_json::from_value(entry.clone()).unwrap(), &ground)
}

fn board(name: &str, args: &Value) -> Option<Draft> {
    let (place, hidden, facts) = (PathBuf::from("/work/shop"), Hidden::default(), Facts::default());
    let ground = Ground {
        place: &place,
        real: &place,
        hidden: &hidden,
        role: Role::Lead,
        facts: &facts,
        page: None,
        now_ms: 1.0,
    };
    words::of_board(name, args, &ground)
}

/// No raw name of a tool: none with a server's prefix, none of the board, none joined by `_`.
fn is_plain(text: &str) -> bool {
    let is_name = |word: &str| {
        word.split_once('_').is_some_and(|(a, b)| {
            !a.is_empty() && !b.is_empty() && word.chars().all(|c| c.is_ascii_lowercase() || c == '_')
        })
    };
    !text.contains("mcp__")
        && !text.contains("board_")
        && !text.split(|c: char| !(c.is_alphanumeric() || c == '_')).any(is_name)
}

// ---------------------------------------------------------------------------------------------
// Words

#[test]
fn every_call_has_its_step() {
    use StepVerb as V;
    use WorkStepKind as K;
    let facts = Facts { build: Some("pnpm build".into()), tests: Some("pnpm test".into()), ..Facts::default() };
    let at = |path: &str| json!({ "locations": [path] });
    let run = |command: &str, output: &str| json!({ "command": command, "output": output });
    let diff = |added: u32, removed: u32, old: &str, new: &str| {
        let preview = json!({ "patch": "@@ -1,1 +1,1 @@\n", "numbered": true, "truncated": false });
        json!({ "diffs": [{ "path": "/work/shop/src/order.ts", "added": added, "removed": removed,
                            "oldText": old, "newText": new, "preview": preview }] })
    };
    let ide = |tool: &str| {
        json!({ "attribution": { "rawName": format!("mcp__openidea__{tool}"), "category": "mcp",
                                 "mcpServer": "openidea", "mcpTool": tool } })
    };
    let rows: Vec<(Value, K, V, Option<&str>, &str)> = vec![
        (done("Read", "read", at("/work/shop/src/order.ts")), K::Read, V::Read, Some("order.ts"), "Reads order.ts"),
        (done("Grep", "search", json!({})), K::Read, V::Search, None, "Looks around"),
        (done("Edit", "edit", diff(2, 1, "a", "b")), K::Edit, V::Edit, Some("order.ts"), "Edits order.ts"),
        (done("Write", "edit", diff(2, 0, "", "b")), K::Edit, V::Write, Some("order.ts"), "Edits order.ts"),
        (done("Edit", "edit", diff(0, 2, "a", "")), K::Edit, V::Delete, Some("order.ts"), "Edits order.ts"),
        (done("rm", "delete", at("/work/shop/old.ts")), K::Edit, V::Delete, Some("old.ts"), "Edits old.ts"),
        (done("ls", "execute", run("ls -la", "a.txt")), K::Run, V::Run, Some("ls -la"), "Runs ls -la"),
        (
            done("x", "execute", run("node check.js", "3 passed, 1 failed\nTests  1 failed | 3 passed (4)")),
            K::Tests,
            V::Test,
            Some("node check.js"),
            "Runs the tests",
        ),
        (tool("x", "execute", "running", run("pnpm test", "")), K::Tests, V::Test, Some("pnpm test"), "Runs the tests"),
        (done("x", "execute", run("cd web && pnpm build", "")), K::Build, V::Build, None, "Builds the project"),
        (done("Build project", "execute", ide("build_project")), K::Build, V::Build, None, "Builds the project"),
        (done("Run shop", "execute", ide("execute_run_configuration")), K::Run, V::Run, None, ""),
        (
            done("Opened http://localhost:5174/checkout?x=1", "fetch", ide("browser_navigate")),
            K::Page,
            V::Open,
            Some("localhost:5174/checkout"),
            "Opens localhost:5174/checkout",
        ),
        (done("Screenshot", "read", ide("browser_screenshot")), K::Page, V::Look, None, "Looks around"),
        (done("Open editors", "read", ide("get_all_open_file_paths")), K::Read, V::Look, None, "Looks around"),
        (done("mcp__openidea__problems_of_file", "other", json!({})), K::Other, V::Use, Some("OpenIDEA"), ""),
        (done("mcp__my_tracker__list_open_tickets", "other", json!({})), K::Other, V::Use, Some("my tracker"), ""),
        (done("some_new_tool", "other", json!({})), K::Other, V::Use, None, ""),
    ];
    for (entry, kind, verb, object, doing) in rows {
        let step = step_of(&entry, Role::Builder, &facts).unwrap_or_else(|| panic!("no step: {entry}")).step;
        let shown = step.object.as_ref().map(MaskedText::as_str);
        assert_eq!((step.kind, step.verb, shown), (kind, verb, object), "{entry}");
        assert_eq!(words::doing(&step), doing, "{entry}");
        assert!(is_plain(&format!("{} {doing}", shown.unwrap_or_default())), "{entry}");
    }
    for entry in [
        done("Thinking", "think", json!({})),
        done("mcp__OpenIDEAFactory__board_built", "other", json!({})),
        done("OpenIDEAFactory: board_read", "other", json!({})),
        json!({ "type": "agent", "text": "Hello" }),
    ] {
        assert!(step_of(&entry, Role::Builder, &facts).is_none(), "{entry}");
    }
}

#[test]
fn every_tool_of_the_board_has_its_step_or_none() {
    use StepVerb as V;
    use WorkStepKind as K;
    let rows = [
        ("board_check", json!({}), K::Criteria, V::Check, None),
        ("board_result", json!({ "results": [] }), K::Criteria, V::Check, None),
        ("board_built", json!({ "note": "done" }), K::Talk, V::HandOver, None),
        ("board_push", json!({ "command": "git push origin main" }), K::Run, V::Run, Some("git push origin main")),
        ("board_review", json!({ "findings": [] }), K::Review, V::Review, None),
        (
            "board_comment",
            json!({ "file": "src/order.ts", "line": 3, "text": "x" }),
            K::Review,
            V::Note,
            Some("order.ts"),
        ),
        ("board_comment", json!({ "comment": "c1", "text": "x" }), K::Talk, V::Answer, None),
        ("board_propose", json!({ "title": "Refuse late orders" }), K::Plan, V::Plan, Some("Refuse late orders")),
        ("board_assign", json!({ "task": 57 }), K::Plan, V::Assign, Some("#57")),
        ("board_land", json!({ "task": 57 }), K::Plan, V::Plan, Some("#57")),
        ("board_rule", json!({}), K::Plan, V::Plan, None),
        ("board_repository", json!({ "name": "payments" }), K::Plan, V::Repository, Some("payments")),
        ("board_wrong_repository", json!({ "repository": "payments" }), K::Talk, V::Ask, None),
        ("board_learned", json!({}), K::Plan, V::Brief, None),
        ("board_brief", json!({}), K::Plan, V::Brief, None),
        ("board_ask", json!({ "to": "person", "question": "?" }), K::Talk, V::Ask, None),
        ("board_ask", json!({ "question": "?" }), K::Talk, V::Ask, Some("Lead")),
        ("board_access", json!({ "action": "Run", "target": "x" }), K::Talk, V::Ask, Some("Lead")),
        ("board_stuck", json!({ "reason": "x" }), K::Talk, V::Ask, Some("Lead")),
        ("design_comment", json!({}), K::Review, V::Note, None),
        ("design_read", json!({ "at": "work-board/bar" }), K::Read, V::Read, Some("the design")),
        (
            "design_draw",
            json!({ "copy": "work-board/order-bar", "page": "Refunds" }),
            K::Other,
            V::Write,
            Some("order bar"),
        ),
        ("design_draw", json!({ "copy": "a/b", "page": "c", "title": "Bar" }), K::Other, V::Write, Some("Bar")),
        ("design_draw", json!({ "new": "Refund twice", "page": "c" }), K::Other, V::Write, Some("Refund twice")),
        ("design_draw", json!({ "at": "refunds/bar/usual", "as": "Narrow" }), K::Other, V::Write, Some("Narrow")),
        ("design_draw", json!({ "at": "refunds/bar/usual", "edits": [] }), K::Other, V::Edit, Some("bar")),
        ("design_page", json!({ "page": "refunds" }), K::Other, V::Edit, Some("the design")),
        ("design_offer", json!({}), K::Other, V::Use, Some("Designs")),
        ("design_compare", json!({}), K::Review, V::Review, Some("the design")),
        ("design_capture", json!({ "screens": ["orders/order-list"] }), K::Other, V::Write, Some("order list")),
        (
            "design_capture",
            json!({ "screens": ["orders/list", "orders/detail"] }),
            K::Other,
            V::Write,
            Some("the design"),
        ),
        (
            "design_capture",
            json!({ "add": { "screen": "orders/list", "title": "Orders" } }),
            K::Other,
            V::Write,
            Some("Orders"),
        ),
        (
            "design_capture",
            json!({ "screens": ["orders/list"], "check": true }),
            K::Review,
            V::Review,
            Some("the design"),
        ),
        (
            "design_capture",
            json!({ "screen": "inventory/bag", "title": "Bag", "picture": "p1" }),
            K::Other,
            V::Write,
            Some("Bag"),
        ),
    ];
    for (name, args, kind, verb, object) in rows {
        let step = board(name, &args).unwrap_or_else(|| panic!("no step: {name}")).step;
        let shown = step.object.as_ref().map(MaskedText::as_str);
        assert_eq!((step.kind, step.verb, shown), (kind, verb, object), "{name}");
        assert!(is_plain(&format!("{} {}", shown.unwrap_or_default(), words::doing(&step))), "{name}");
    }
    let quiet = "board_read board_overview board_note board_pickup board_take board_proof board_standup board_lead \
                 board_of_tomorrow";
    for name in quiet.split_whitespace() {
        assert!(board(name, &json!({ "task": 1, "text": "x" })).is_none(), "{name}");
    }
}

#[test]
fn a_tester_that_captures_only_looks() {
    let (place, hidden, facts) = (PathBuf::from("/work/shop"), Hidden::default(), Facts::default());
    let ground = Ground {
        place: &place,
        real: &place,
        hidden: &hidden,
        role: Role::Tester,
        facts: &facts,
        page: None,
        now_ms: 1.0,
    };
    let verb = |args: Value| words::of_board("design_capture", &args, &ground).unwrap().step.verb;
    assert_eq!(verb(json!({ "screens": ["orders/list"] })), StepVerb::Review);
    assert_eq!(verb(json!({ "screen": "inventory/bag", "title": "Bag", "picture": "p1" })), StepVerb::Write);
}

#[test]
fn a_card_says_it_in_plain_words() {
    let said = |entry: Value| words::activity(&serde_json::from_value(entry).unwrap());
    let built = done("mcp__OpenIDEAFactory__board_built", "other", json!({}));
    assert_eq!(said(built).as_deref(), Some("Hands over"));
    assert_eq!(said(done("OpenIDEAFactory: board_check", "other", json!({}))).as_deref(), Some("Checks the criteria"));
    // Nobody can tell from here whether it asks the person.
    assert_eq!(said(done("mcp__OpenIDEAFactory__board_ask", "other", json!({}))), None);
    assert_eq!(said(done("mcp__my_tracker__list_tickets", "other", json!({}))), None);
    let run = said(done("x", "execute", json!({ "command": format!("fetch --key {}", token()) }))).unwrap();
    assert!(run.starts_with("Runs fetch") && !run.contains(&token()[..8]), "{run}");
    let long = said(done("x", "execute", json!({ "command": "echo ".repeat(100) }))).unwrap();
    assert!(long.chars().count() <= 80, "{long}");
}

#[test]
fn a_path_from_outside_is_its_last_part() {
    let read = |path: &str| {
        step_of(&done("Read", "read", json!({ "locations": [path] })), Role::Builder, &Facts::default())
            .unwrap()
            .step
            .path
    };
    assert_eq!(read("/work/shop/src/order.ts").as_deref(), Some("src/order.ts"));
    assert_eq!(read("/home/ida/notes/today.md").as_deref(), Some("today.md"));
    assert_eq!(read("/work/shop/../other/a.ts").as_deref(), Some("a.ts"));
}

#[test]
fn a_run_keeps_its_end_its_code_and_its_failing_tests() {
    let output = format!("{}Exit code 101\n", "a line\n".repeat(900));
    let ran = tool("x", "execute", "failed", json!({ "command": "cargo run", "output": output }));
    let draft = step_of(&ran, Role::Builder, &Facts::default()).unwrap();
    assert_eq!((draft.step.exit, draft.step.end), (Some(101), Some(StepEnd::Failed)));
    let kept = draft.body.output.unwrap();
    assert_eq!(kept.as_str().lines().count(), store::OUTPUT_LINES);
    assert_eq!(draft.body.earlier_lines as usize, 901 - store::OUTPUT_LINES);

    let output =
        "test menu::lists ... ok\ntest totals::rounds ... FAILED\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored";
    let ran = tool("x", "execute", "failed", json!({ "command": "cargo test", "output": output }));
    let draft = step_of(&ran, Role::Builder, &Facts::default()).unwrap();
    assert_eq!(draft.step.tests, Some(StepTests { passed: 1, failed: 1, total: Some(2) }));
    assert!(draft.body.rows.iter().any(|r| r.name.as_str().contains("rounds") && r.state == StepRowState::Failed));

    let facts = Facts { build: Some("dotnet build".into()), ..Facts::default() };
    let output = "Cart.cs(3,1): error CS0103: no such name\nCart.cs(3,1): error CS0103: no such name\nMenu.cs(1,2): error CS1002: ;";
    let ran = tool("x", "execute", "failed", json!({ "command": "dotnet build", "output": output }));
    assert_eq!(step_of(&ran, Role::Builder, &facts).unwrap().step.count, Some(2));
}

#[test]
fn only_pictures_of_the_testers_browser_are_kept() {
    let png = "iVBORw0KGgoAAAANSUhEUg==";
    let image = json!([{ "mimeType": "image/png", "data": png, "name": null }]);
    let shot = |title: &str, kind: &str, tool: &str| {
        done(
            title,
            kind,
            json!({
                "images": image,
                "attribution": { "rawName": "x", "category": "mcp", "mcpServer": "openidea", "mcpTool": tool },
            }),
        )
    };
    let facts = Facts::default();
    let screen = shot("Screenshot", "read", "browser_screenshot");
    assert!(step_of(&screen, Role::Tester, &facts).unwrap().picture.is_some());
    assert!(step_of(&screen, Role::Builder, &facts).unwrap().picture.is_none());
    assert!(
        step_of(&shot("Game screenshot", "read", "game_screenshot"), Role::Tester, &facts).unwrap().picture.is_none()
    );
    let secret =
        step_of(&shot("Opened file:///work/shop/.env.test", "fetch", "browser_navigate"), Role::Tester, &facts);
    let secret = secret.unwrap();
    assert!(secret.picture.is_none() && secret.step.hidden && secret.body == StepBody::default());
}

// ---------------------------------------------------------------------------------------------
// Joining

#[test]
fn edits_of_one_file_soon_after_each_other_are_one_step() {
    let mut desk = Desk::new(Facts::default());
    let at = desk.sit("Builder-1", Some(1));
    desk.sit("Builder-2", Some(1));
    let (order, menu) = (at.join("order.ts"), at.join("menu.ts"));
    let (order, menu) = (order.to_str().unwrap(), menu.to_str().unwrap());
    desk.does("Builder-1", 1, edited(order, "a", "b", 1_000.0));
    desk.does("Builder-1", 2, edited(order, "b", "c", 40_000.0));
    let steps = desk.steps(Some(1));
    let [one] = steps.as_slice() else { panic!("{steps:?}") };
    assert_eq!((one.joined, one.added, one.removed), (2, Some(2), Some(2)));
    let diff = desk.body(Some(1), 1).diff.unwrap();
    assert_eq!(diff.as_str().matches("@@ -4,1").count(), 2, "{diff:?}");
    assert_eq!(diff.as_str().matches("+++ ").count(), 1, "{diff:?}");

    desk.does("Builder-1", 3, edited(order, "c", "d", 40_100.0 + 45_001.0));
    assert_eq!(desk.steps(Some(1)).len(), 2, "too late");
    desk.does("Builder-1", 4, edited(menu, "a", "b", 86_000.0));
    assert_eq!(desk.steps(Some(1)).len(), 3, "another file");
    desk.does(
        "Builder-1",
        5,
        done("x", "execute", json!({ "command": "ls", "startedMs": 86_200.0, "endedMs": 86_300.0 })),
    );
    desk.does("Builder-1", 6, edited(menu, "b", "c", 86_400.0));
    assert_eq!(desk.steps(Some(1)).len(), 5, "something else came between");
    desk.does("Builder-2", 1, edited(menu, "c", "d", 86_600.0));
    let steps = desk.steps(Some(1));
    assert_eq!(steps.len(), 6, "another member");
    assert_eq!(steps.iter().map(|s| s.id).collect::<Vec<_>>(), [1, 2, 3, 4, 5, 6]);
}

#[test]
fn reads_in_a_row_are_one_step() {
    let mut desk = Desk::new(Facts::default());
    let at = desk.sit("Builder-1", Some(1));
    for (n, name) in ["a.ts", "b.ts", "a.ts", "c.ts"].iter().enumerate() {
        desk.does("Builder-1", n as u32, done("Read", "read", json!({ "locations": [at.join(name)] })));
    }
    let steps = desk.steps(Some(1));
    assert_eq!((steps.len(), steps[0].count, steps[0].joined), (1, Some(3), 4));
    assert_eq!(words::doing(&steps[0]), "Reads 3 files");
    assert_eq!(desk.body(Some(1), 1).files.len(), 3);
}

#[test]
fn what_a_member_says_and_plans_stands_with_the_step() {
    let mut desk = Desk::new(Facts::default());
    desk.sit("Builder-1", Some(1));
    desk.does("Builder-1", 0, json!({ "type": "plan", "items": [
        { "content": "Read the orders", "status": "completed" }, { "content": "Refuse late ones", "status": "in_progress" },
        { "content": "Test it", "status": "pending" },
    ] }));
    desk.does("Builder-1", 1, json!({ "type": "agent", "text": "Now the" }));
    let more = AgentEvent::Append {
        task: "Builder-1".into(),
        subagent: None,
        index: 1,
        from: 7,
        text: " shop's clock.".into(),
    };
    desk.worker.hear(Said::Agent(Box::new(more)));
    desk.does("Builder-1", 2, done("x", "execute", json!({ "command": "ls" })));
    let step = &desk.steps(Some(1))[0];
    assert_eq!(step.say.as_ref().map(MaskedText::as_str), Some("Now the shop's clock."));
    assert_eq!(step.next.as_ref().map(MaskedText::as_str), Some("Test it"));
}

// ---------------------------------------------------------------------------------------------
// The list of a task

fn run_of(check: &str, passed: bool) -> checks::Run {
    checks::Run {
        digest: "d".into(),
        task: 1,
        candidate: "A".into(),
        commit: "c".into(),
        by: "Tester-1".into(),
        checks: vec![check.into()],
        kind: ProofKind::Log,
        title: "pnpm test".into(),
        command: None,
        passed: Some(passed),
        at_ms: 2_000.0,
        duration_ms: 500.0,
        bytes: 1.0,
        tree: String::new(),
        coverage: None,
    }
}

fn sheet(subject: &str) -> CommitSheet {
    let file = |path: &str| SheetFile {
        path: path.into(),
        from: None,
        state: CommitFileState::Modified,
        added: 3,
        removed: 1,
    };
    CommitSheet {
        state: CommitState::Ready,
        candidate: None,
        commits: vec![SheetCommit {
            commit: "abc".into(),
            subject: subject.into(),
            body: None,
            files: vec![file("src/order.ts"), file("src/menu.ts")],
            pushed: false,
        }],
        left: vec![LeftFile {
            file: file("notes.txt"),
            reason: LeftReason::NotPartOfTask,
            why: "It is not needed.".into(),
            by: None,
            secrets: vec![],
            decision: None,
            can_discard: true,
            moved_to: None,
        }],
        sorting: vec![],
        adding: vec![],
        decision: None,
        note: None,
        undo: None,
        pushed: false,
        at_ms: 1.0,
    }
}

impl Desk {
    fn calls(&mut self, call: u64, member: &str, task: Of, name: &str, args: Value) {
        let (session, seat) = (member.to_owned(), seat(member, task));
        self.worker.hear(Said::Called { call, session, seat, name: name.into(), args });
    }
}

#[test]
fn a_hand_over_goes_on_in_the_same_list() {
    let checks =
        vec![("k1".to_owned(), "Late orders are refused".to_owned()), ("k2".to_owned(), "It says why".to_owned())];
    let mut desk = Desk::new(Facts { checks, ..Facts::default() });
    desk.sit("Builder-1", Some(1));
    desk.sit("Tester-1", Some(1));
    desk.does("Builder-1", 1, done("x", "execute", json!({ "command": "ls" })));
    desk.calls(1, "Builder-1", Some(1), "board_built", json!({ "note": "done" }));
    desk.worker.hear(Said::Sorted { task: 1, sheet: Box::new(sheet("Refuse late orders")) });
    desk.worker.hear(Said::Ended { call: 1, error: None });
    desk.calls(2, "Tester-1", Some(1), "board_check", json!({ "checks": ["k1"] }));
    desk.worker.hear(Said::Checked { task: 1, runs: vec![run_of("k1", true)] });
    desk.worker.hear(Said::Ended { call: 2, error: None });
    desk.restart();
    desk.sit("Builder-1", Some(1));
    desk.does("Builder-1", 1, done("x", "execute", json!({ "command": "ls" })));

    let steps = desk.steps(Some(1));
    let told: Vec<(u32, &str, StepVerb)> = steps.iter().map(|s| (s.id, s.member.as_str(), s.verb)).collect();
    assert_eq!(
        told,
        [
            (1, "Builder-1", StepVerb::Run),
            (2, "Builder-1", StepVerb::HandOver),
            (3, "Committer", StepVerb::Sort),
            (4, "Tester-1", StepVerb::Check),
            (5, "Builder-1", StepVerb::Run),
        ]
    );
    assert!(steps.iter().all(|s| s.end == Some(StepEnd::Done)), "{steps:?}");
    assert_eq!((steps[2].count, steps[2].of), (Some(1), Some(StepOf { done: 2, all: 3 })), "one file was left out");
    assert_eq!(desk.body(Some(1), 3).left[0].path, "notes.txt");
    assert_eq!(steps[3].of, Some(StepOf { done: 1, all: 2 }));
    assert_eq!(steps[3].tests, Some(StepTests { passed: 1, failed: 0, total: Some(2) }));
    let rows = desk.body(Some(1), 4).rows;
    assert_eq!(rows.iter().map(|r| r.state).collect::<Vec<_>>(), [StepRowState::Passed, StepRowState::Waiting]);
}

#[test]
fn a_call_without_an_answer_is_stopped() {
    let mut desk = Desk::new(Facts::default());
    desk.sit("Builder-1", Some(1));
    desk.calls(1, "Builder-1", Some(1), "board_built", json!({}));
    desk.worker.hear(Said::Dropped { call: 1 });
    desk.calls(2, "Builder-1", Some(1), "board_built", json!({}));
    desk.worker.hear(Said::Ended { call: 2, error: Some("A hook refused it".into()) });
    let ends: Vec<_> = desk.steps(Some(1)).iter().map(|s| s.end).collect();
    assert_eq!(ends, [Some(StepEnd::Stopped), Some(StepEnd::Failed)]);
    assert_eq!(desk.body(Some(1), 2).output.unwrap().as_str(), "A hook refused it");
}

#[test]
fn a_running_step_is_stopped_by_a_restart_and_by_the_end_of_a_turn() {
    let mut desk = Desk::new(Facts::default());
    desk.sit("Builder-1", Some(1));
    desk.does(
        "Builder-1",
        1,
        done("x", "execute", json!({ "command": "ls", "startedMs": 1_000.0, "endedMs": 2_000.0 })),
    );
    desk.does("Builder-1", 2, tool("x", "execute", "running", json!({ "command": "sleep 9", "startedMs": 3_000.0 })));
    assert_eq!(desk.steps(Some(1))[1].end, None);
    desk.restart();
    let step = &desk.steps(Some(1))[1];
    assert_eq!((step.end, step.ended_ms), (Some(StepEnd::Stopped), Some(3_000.0)), "the time of the last line");

    desk.sit("Builder-1", Some(1));
    desk.does("Builder-1", 1, tool("x", "execute", "running", json!({ "command": "sleep 9" })));
    desk.worker.hear(Said::Detached);
    assert_eq!(desk.steps(Some(1))[2].end, Some(StepEnd::Stopped));
}

#[test]
fn a_process_without_the_record_writes_nothing() {
    let mut desk = Desk::new(Facts::default());
    desk.sit("Builder-1", Some(1));
    desk.does("Builder-1", 1, tool("x", "execute", "running", json!({ "command": "sleep 9" })));
    let mut other = Worker::new(desk.data(), Arc::new(Hub::new()), HiddenBy::default(), nobody());
    let record = Arc::new(Kept { not_ours: AtomicBool::new(true), ..Kept::default() });
    other.hear(Said::Attached { record, agents: Weak::new() });
    assert!(!other.hub.is_own());
    assert_eq!(desk.steps(Some(1))[0].end, None, "it runs in the other process");

    // It reads what the first one writes.
    let target = FollowTarget::Task { task: 1 };
    let mut follower = Follower::new(target, other.hub.at());
    let first = follower.begin(&other.hub, &desk.data()).unwrap().unwrap();
    assert!(matches!(&first, FollowEvent::Steps { page, .. } if page.steps.len() == 1 && !page.more));
    desk.does("Builder-1", 1, done("x", "execute", json!({ "command": "sleep 9", "output": "awake" })));
    other.hub.read(&desk.data(), target).unwrap();
    let due = follower.due(&other.hub, &Team::default(), Instant::now());
    let told = |e: &FollowEvent| matches!(e, FollowEvent::Step { step } if step.end == Some(StepEnd::Done));
    assert!(due.events.iter().any(told), "{:?}", due.events);
}

#[test]
fn a_task_elsewhere_has_its_steps_in_the_private_folder_of_home() {
    let mut desk = Desk::new(Facts { repository: Some("payments".into()), ..Facts::default() });
    let place = desk.sit("Builder-1", Some(4));
    desk.does("Builder-1", 1, done("Read", "read", json!({ "locations": [place.join("src/refund.ts")] })));
    let step = &desk.steps(Some(4))[0];
    assert_eq!(step.repository.as_deref(), Some("payments"));
    assert_eq!(step.place, Some(IpcPath(place.clone())));
    assert_eq!(step.path.as_deref(), Some("src/refund.ts"));
    assert!(desk.data().join("steps/4/log.jsonl").is_file());
    assert_eq!(std::fs::read_dir(&place).unwrap().count(), 0, "nothing is written where it works");
}

#[test]
fn a_reviewer_sees_how_much_of_the_change_it_has_read() {
    let files = vec!["src/menu.ts".to_owned(), "src/order.ts".to_owned()];
    let mut desk = Desk::new(Facts { files, ..Facts::default() });
    let at = desk.sit("Reviewer-1", Some(1));
    desk.does("Reviewer-1", 1, done("Read", "read", json!({ "locations": [at.join("src/order.ts")] })));
    desk.does("Reviewer-1", 2, done("Read", "read", json!({ "locations": [at.join("README.md")] })));
    let steps = desk.steps(Some(1));
    assert_eq!((steps[0].kind, steps[0].of), (WorkStepKind::Review, Some(StepOf { done: 1, all: 2 })));
    assert_eq!((steps[1].kind, steps[1].of), (WorkStepKind::Read, None));
}

// ---------------------------------------------------------------------------------------------
// Secrets

#[test]
fn a_planted_secret_is_in_no_file_and_in_no_event() {
    let mut desk =
        Desk::new(Facts { checks: vec![("k1".into(), format!("It shows {}", token()))], ..Facts::default() });
    let secrets = [token(), PHRASE.to_owned()];
    let both = format!("{} and {PHRASE}", token());
    let place = desk.dir.path().join("worktrees");
    for member in ["Builder-1", "Tester-1", "Reviewer-1", "Lead"] {
        std::fs::create_dir_all(place.join(member)).unwrap();
        std::fs::write(place.join(member).join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
        desk.sit(member, if member == "Lead" { None } else { Some(1) });
    }
    let at = place.join("Builder-1");
    let file = |name: &str| at.join(name).to_str().unwrap().to_owned();
    desk.does("Builder-1", 0, json!({ "type": "plan", "items": [{ "content": both, "status": "pending" }] }));
    desk.does("Builder-1", 1, json!({ "type": "agent", "text": both }));
    let failing = format!("test {} ... FAILED\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored\n{both}", token());
    let calls = [
        edited(&file("order.ts"), &both, "x", 1.0),
        edited(&file(".env.test"), &both, "plain-words-too", 2.0),
        done("Read", "read", json!({ "locations": [file("order.ts")], "output": both })),
        done("Read", "read", json!({ "locations": [file(".env.test")], "output": "SHOP_WORD=plain-words-too" })),
        done("Grep", "search", json!({ "output": both })),
        done(&both, "execute", json!({ "command": both, "output": both })),
        tool("x", "execute", "failed", json!({ "command": "cargo test", "output": failing })),
        done(&format!("Opened http://ida:{PHRASE}@localhost/{}", token()), "fetch", json!({ "output": both })),
        done(&format!("mcp__{}__x", token()), "other", json!({ "output": both })),
    ];
    for (n, call) in calls.into_iter().enumerate() {
        desk.does("Builder-1", n as u32 + 2, call);
    }
    let notes = json!({ "summary": both, "findings": [{ "path": both, "line": 1, "text": both, "tag": "question" }] });
    let results = json!({ "results": [{ "check": "k1", "state": "failed", "note": both }] });
    let calls = [
        ("Builder-1", "board_built", json!({ "note": both })),
        ("Builder-1", "board_push", json!({ "command": both })),
        ("Builder-1", "board_stuck", json!({ "reason": both })),
        ("Tester-1", "board_check", json!({ "checks": ["k1"], "command": both })),
        ("Tester-1", "board_result", results),
        ("Reviewer-1", "board_review", notes),
        ("Reviewer-1", "board_comment", json!({ "file": both, "line": 2, "text": both })),
        ("Lead", "board_propose", json!({ "title": both })),
        ("Lead", "board_ask", json!({ "to": both, "question": both })),
    ];
    for (n, (member, name, args)) in calls.into_iter().enumerate() {
        let task = if member == "Lead" { None } else { Some(1) };
        desk.calls(n as u64, member, task, name, args);
        if name == "board_check" {
            let run = checks::Run { title: both.clone(), ..run_of("k1", false) };
            desk.worker.hear(Said::Checked { task: 1, runs: vec![run] });
        }
        desk.worker.hear(Said::Ended { call: n as u64, error: Some(both.clone()) });
    }
    let mut sorted = sheet(&both);
    sorted.left[0].why.clone_from(&both);
    desk.worker.hear(Said::Sorted { task: 1, sheet: Box::new(sorted) });

    assert!(desk.steps(Some(1)).len() > 12 && desk.steps(None).len() == 2, "every call left its step");
    let all = desk.all();
    for secret in &secrets {
        assert!(!all.contains(&secret[..8]), "{secret} is in what is stored or sent");
    }
    assert!(!all.contains("plain-words-too"), "a secret file shows none of its lines");
    let secret_file = desk.steps(Some(1)).into_iter().find(|s| s.path.as_deref() == Some(".env.test")).unwrap();
    assert!(secret_file.hidden && desk.body(Some(1), secret_file.id) == StepBody::default());
}

/// The rule of a text that grows: only what is settled is masked, so half a secret is never shown.
#[test]
fn a_secret_cut_at_any_place_of_a_running_output_is_in_no_file_and_in_no_event() {
    for (secret, line) in [
        (token(), format!("cloning with {} now\ndone\n", token())),
        (token(), format!("GH_TOKEN={}\ndone\n", token())),
        (PHRASE.to_owned(), format!("it said {PHRASE} twice\ndone\n")),
    ] {
        for cut in 1..line.len() {
            let mut desk = Desk::new(Facts::default());
            let place = desk.dir.path().join("worktrees/Builder-1");
            std::fs::create_dir_all(&place).unwrap();
            std::fs::write(place.join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
            desk.sit("Builder-1", Some(1));
            // Half of it is there when the step begins, the rest comes in one piece.
            let started = json!({ "command": "sh clone.sh", "output": &line[..cut] });
            desk.does("Builder-1", 1, tool("x", "execute", "running", started));
            let shown = desk.all();
            // Four characters of a long value are shown.
            assert!(!shown.contains(&secret[..5]), "cut at {cut} of {line:?}: {shown}");
            desk.prints("Builder-1", 1, cut, &line[cut..]);
            for open in desk.worker.lists.values_mut().flat_map(|l| &mut l.open) {
                open.stored = None;
            }
            desk.look();
            let shown = desk.all();
            assert!(!shown.contains(&secret[..5]), "after the cut at {cut} of {line:?}: {shown}");
            assert!(shown.contains("••••"), "{shown}");
            assert!(shown.contains("done"), "the whole output is there: {shown}");
        }
    }
}

/// The first step can end before the secret files of its session were read.
#[test]
fn a_step_says_nothing_until_the_secret_files_are_read() {
    let mut desk = Desk::new(Facts::default());
    let place = desk.dir.path().join("worktrees/Builder-1");
    std::fs::create_dir_all(&place).unwrap();
    std::fs::write(place.join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
    let hidden = Hidden::of_folder(&place);
    let unread = |desk: &mut Desk, since: Instant| {
        desk.sit("Builder-1", Some(1));
        let session = desk.worker.sessions.get_mut("Builder-1").unwrap();
        (session.hidden, session.unread) = (Hidden::default(), Some(since));
    };
    unread(&mut desk, Instant::now());
    desk.does("Builder-1", 1, json!({ "type": "agent", "text": format!("I say {PHRASE}.") }));
    let command = format!("echo {PHRASE}");
    let ran =
        |status: &str| tool("x", "execute", status, json!({ "command": command, "output": format!("{PHRASE}\nbye") }));
    desk.does("Builder-1", 2, ran("completed"));
    desk.does("Builder-1", 3, edited(place.join("a.ts").to_str().unwrap(), PHRASE, "x", 1.0));
    desk.calls(1, "Builder-1", Some(1), "board_push", json!({ "command": command }));
    desk.worker.hear(Said::Ended { call: 1, error: Some(PHRASE.into()) });
    desk.look();
    assert!(!desk.all().contains(PHRASE));
    let steps = desk.steps(Some(1));
    assert_eq!(steps.len(), 2, "what was done is shown, the board's call waits");
    assert_eq!((steps[0].verb, steps[0].end), (StepVerb::Run, Some(StepEnd::Done)));
    assert!(steps[0].hidden && steps[0].object.is_none() && steps[0].body == StepBodyState::None);
    assert!(steps.iter().all(|s| s.texts == StepTexts::Waiting));

    let read = Said::Secrets { session: "Builder-1".into(), place: place.clone(), hidden: hidden.clone() };
    desk.worker.hear(read);
    assert!(!desk.all().contains(PHRASE));
    let steps = desk.steps(Some(1));
    assert_eq!((steps.len(), steps[0].id, steps[2].verb), (3, 1, StepVerb::Run));
    assert!(steps.iter().all(|s| s.object.is_some() && s.body == StepBodyState::Kept), "{steps:?}");
    assert!(steps.iter().all(|s| s.texts == StepTexts::Shown));
    assert!(desk.body(Some(1), 1).output.unwrap().as_str().ends_with("bye"), "now the rest of it can be read");
    assert!(desk.worker.sessions["Builder-1"].tools.is_empty(), "its raw text is kept no longer");

    // Reading takes too long: the content is given up, never shown by the patterns alone.
    let mut desk = Desk::new(Facts::default());
    unread(&mut desk, Instant::now());
    desk.does("Builder-1", 1, ran("completed"));
    desk.does("Builder-1", 2, ran("running"));
    desk.calls(1, "Builder-1", Some(1), "board_push", json!({ "command": command }));
    desk.worker.sessions.get_mut("Builder-1").unwrap().unread = Instant::now().checked_sub(SECRETS);
    desk.look();
    desk.does("Builder-1", 3, ran("completed"));
    assert!(!desk.all().contains(PHRASE));
    let steps = desk.steps(Some(1));
    assert_eq!(steps.len(), 4);
    assert!(steps.iter().all(|s| s.hidden && s.object.is_none() && s.body == StepBodyState::None), "{steps:?}");
    use StepTexts::{NotKept, Shown, Waiting};
    let texts = |desk: &Desk| desk.steps(Some(1)).iter().map(|s| s.texts).collect::<Vec<_>>();
    assert_eq!(texts(&desk), [NotKept, Waiting, NotKept, NotKept], "the window can say which will never come");
    // What still runs, and what comes later, is shown once they were read after all.
    desk.worker.hear(Said::Secrets {
        session: "Builder-1".into(),
        place: desk.dir.path().join("worktrees/Builder-1"),
        hidden,
    });
    desk.does("Builder-1", 2, ran("completed"));
    let steps = desk.steps(Some(1));
    assert!(steps[0].object.is_none() && steps[1].object.is_some());
    assert_eq!(texts(&desk), [NotKept, Shown, NotKept, NotKept]);
    assert!(!desk.all().contains(PHRASE));
}

#[test]
fn a_session_that_ends_before_its_secret_files_are_read_tells_none_of_them() {
    let mut desk = Desk::new(Facts::default());
    let place = desk.sit("Builder-1", Some(1));
    desk.worker.sessions.get_mut("Builder-1").unwrap().unread = Some(Instant::now());
    desk.calls(1, "Builder-1", Some(1), "board_push", json!({ "command": format!("echo {PHRASE}") }));
    // The file comes while the folder is read: what was read may not have it.
    std::fs::write(place.join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
    let again = |desk: &Desk| desk.worker.hidden.lock().folders["Builder-1"].again;
    desk.worker.hidden.lock().folders.get_mut("Builder-1").unwrap().hidden = None;
    desk.does("Builder-1", 1, edited(place.join(".env.test").to_str().unwrap(), "a", "b", 1.0));
    assert!(again(&desk), "it is read once more");
    desk.worker.hear(Said::Agent(Box::new(AgentEvent::Removed { id: "Builder-1".into() })));
    desk.look();
    assert_eq!(desk.steps(Some(1)).len(), 1, "the call still waits");
    let hidden = Hidden::of_folder(&place);
    desk.worker.hear(Said::Secrets { session: "Builder-1".into(), place, hidden });
    assert_eq!(desk.steps(Some(1)).len(), 2);
    assert!(!desk.all().contains(PHRASE) && desk.worker.sessions.is_empty());
}

/// Conversations ask before the worker has heard of the session.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn conversations_are_told_when_the_values_are_known() {
    let dir = tempfile::tempdir().unwrap();
    let place = dir.path().join("w");
    std::fs::create_dir_all(&place).unwrap();
    std::fs::write(place.join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
    let at = dir.path().to_path_buf();
    let places = Places { root: at.clone(), data: at.join("data"), worktrees: at.clone(), tag: String::new() };
    let steps = Steps::open(&tokio::runtime::Handle::current(), &places);
    let seat = seat("Builder-1", Some(1));
    let known = async |session: &str, cwd: &Path| {
        for _ in 0..500 {
            if steps.knows(session, &seat, cwd) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("never read");
    };
    assert!(!steps.knows("s1", &seat, &place), "it is asked for with this");
    known("s1", &place).await;
    assert!(!steps.hide(&seat, PHRASE).unwrap().contains(PHRASE));
    assert!(!steps.knows("s2", &seat, &place), "another session reads them anew");
    // A folder that can't be read holds nobody up.
    known("s3", &at.join("gone")).await;
    // More than are read at once.
    for n in 0..20 {
        steps.knows(&format!("old-{n}"), &seat, &place);
    }
    for n in 0..20 {
        known(&format!("old-{n}"), &place).await;
    }
    for _ in 0..500 {
        if steps.hidden.lock().readers == 0 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("a reader never ends");
}

/// After a restart the person has the commits sorted again, and no member sits there.
#[test]
fn a_sheet_without_a_session_waits_for_the_secret_files_of_its_task() {
    let mut desk = Desk::new(Facts::default());
    let place = desk.dir.path().join("worktrees/t-1");
    std::fs::create_dir_all(&place).unwrap();
    std::fs::write(place.join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
    let record = Arc::new(Kept { place: Some(place.clone()), ..Kept::default() });
    desk.worker.hear(Said::Attached { record, agents: Weak::new() });
    let mut sorted = sheet(&format!("Say {PHRASE} at the door"));
    sorted.left[0].why = format!("It holds {PHRASE}.");
    desk.worker.hear(Said::Sorted { task: 1, sheet: Box::new(sorted.clone()) });
    assert!(desk.steps(Some(1)).is_empty(), "it waits");
    let hidden = Hidden::of_folder(&place);
    desk.worker.hear(Said::Secrets { session: "__folder__1".into(), place, hidden });
    let step = &desk.steps(Some(1))[0];
    assert_eq!((step.verb, step.texts, step.count), (StepVerb::Sort, StepTexts::Shown, Some(1)));
    let subject = desk.body(Some(1), 1).commits[0].subject.clone();
    assert!(subject.as_str().starts_with("Say ") && !desk.all().contains(PHRASE), "{subject:?}");
    assert!(desk.worker.sessions.is_empty() && desk.worker.hidden.lock().folders.is_empty());

    // Nobody knows where the task is worked on: only the numbers are told.
    desk.worker.hear(Said::Attached { record: Arc::new(Kept::default()), agents: Weak::new() });
    desk.worker.hear(Said::Sorted { task: 1, sheet: Box::new(sorted) });
    let step = &desk.steps(Some(1))[1];
    assert_eq!((step.texts, step.count, step.body), (StepTexts::NotKept, Some(1), StepBodyState::None));
    assert!(!desk.all().contains(PHRASE));
}

/// The end of the turn comes before the secret files were read.
#[test]
fn a_short_turn_keeps_its_steps_for_their_texts() {
    let mut desk = Desk::new(Facts::default());
    let place = desk.sit("Builder-1", Some(1));
    desk.worker.sessions.get_mut("Builder-1").unwrap().unread = Some(Instant::now());
    // As the agents send it meanwhile.
    let blank = |status: &str| tool(ide_agent::WITHHELD, "execute", status, json!({ "command": ide_agent::WITHHELD }));
    desk.does("Builder-1", 1, blank("completed"));
    desk.does("Builder-1", 2, blank("running"));
    desk.does("Builder-1", 3, done(ide_agent::WITHHELD, "other", json!({})));
    assert_eq!(desk.steps(Some(1)).len(), 2, "nobody knows yet what the third one is");
    desk.worker.stop_tools("Builder-1", |index| index == 2);
    let read = Said::Secrets { session: "Builder-1".into(), place, hidden: Hidden::default() };
    desk.worker.hear(read);
    let steps = desk.steps(Some(1));
    assert_eq!((steps[1].end, steps[1].texts), (Some(StepEnd::Stopped), StepTexts::NotKept));
    assert_eq!(steps[0].texts, StepTexts::Shown);
    // Sent before they were read, heard after it: the one with its texts follows.
    desk.does("Builder-1", 4, blank("completed"));
    assert!(!desk.worker.sessions["Builder-1"].tools.contains_key(&4));
}

#[test]
fn texts_that_waited_when_the_host_ended_are_not_kept() {
    let dir = tempfile::tempdir().unwrap();
    let mut log = Log::open(dir.path(), Some(1), 0.0).unwrap();
    log.append(&WorkStep { texts: StepTexts::Waiting, ..numbered(1, Some(1)) }, 0.0).unwrap();
    drop(log);
    Log::open(dir.path(), Some(1), 0.0).unwrap();
    let step = &store::read(dir.path(), Some(1)).unwrap()[0];
    assert_eq!((step.texts, step.end, step.ended_ms), (StepTexts::NotKept, Some(StepEnd::Done), Some(1.5)));
}

#[test]
fn an_output_that_was_cut_loses_its_first_line() {
    // The beginning of a token is missing, so nobody can tell that it is one.
    let rest = &token()[6..];
    for output in [format!("…{rest}\nnext line"), format!("{rest}\n{}", "a line of it\n".repeat(words::RAW / 13))] {
        let ran = done("x", "execute", json!({ "command": "sh clone.sh", "output": output }));
        let draft = step_of(&ran, Role::Builder, &Facts::default()).unwrap();
        let shown = draft.body.output.unwrap();
        assert!(!shown.as_str().contains(rest) && draft.body.earlier_lines > 0);
    }
}

#[test]
fn an_output_that_grows_past_its_limit_keeps_whole_lines() {
    let entry = tool("x", "execute", "running", json!({ "output": "" }));
    let who = Who::of(&seat("Builder-1", Some(1))).unwrap();
    let mut one = Tool { entry: serde_json::from_value(entry).unwrap(), cut: 0, is_new: false, who };
    let mut units = 0;
    for n in 0..9_000 {
        let line = format!("{n}: a größer line 😀\n");
        one.append(units, &line);
        units += line.encode_utf16().count();
    }
    let AgentEntry::Tool { output: Some(output), .. } = &one.entry else { panic!() };
    assert!(output.len() <= words::RAW && output.ends_with("8999: a größer line 😀\n"));
    assert!(output.lines().all(|l| l.ends_with("a größer line 😀") && !l.starts_with(':')));
}

#[test]
fn values_of_a_new_secret_file_are_hidden_from_then_on() {
    let mut desk = Desk::new(Facts::default());
    let at = desk.sit("Builder-1", Some(1));
    std::fs::write(at.join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
    desk.does("Builder-1", 1, edited(at.join(".env.test").to_str().unwrap(), "a", "b", 1.0));
    desk.does("Builder-1", 2, done("x", "execute", json!({ "command": "ls", "output": PHRASE })));
    assert!(!desk.all().contains(PHRASE));
    let known = desk.worker.hidden.lock().folders["Builder-1"].hidden.clone().unwrap();
    assert!(secrets::hide(PHRASE, &known).is_some(), "conversations hide them too");
}

// ---------------------------------------------------------------------------------------------
// The store

fn numbered(id: u32, task: Of) -> WorkStep {
    let mut step = WorkStep::new(WorkStepKind::Run, StepVerb::Run);
    (step.id, step.task, step.end) = (id, task, Some(StepEnd::Done));
    (step.started_ms, step.ended_ms) = (f64::from(id), Some(f64::from(id) + 0.5));
    step
}

#[test]
fn a_line_cut_off_by_a_crash_is_skipped() {
    let dir = tempfile::tempdir().unwrap();
    let mut log = Log::open(dir.path(), Some(1), 0.0).unwrap();
    log.append(&numbered(1, Some(1)), 0.0).unwrap();
    log.append(&numbered(2, Some(1)), 0.0).unwrap();
    drop(log);
    let path = dir.path().join("steps/1/log.jsonl");
    let text = std::fs::read_to_string(&path).unwrap();
    std::fs::write(&path, &text[..text.len() - 40]).unwrap();
    assert_eq!(store::read(dir.path(), Some(1)).unwrap().len(), 1);
    let mut log = Log::open(dir.path(), Some(1), 0.0).unwrap();
    assert_eq!(log.next_id(), 2);
    log.append(&numbered(2, Some(1)), 0.0).unwrap();
    assert_eq!(store::read(dir.path(), Some(1)).unwrap().len(), 2, "the next line begins on its own");
}

#[cfg(unix)]
#[test]
fn only_the_user_can_read_the_steps() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let mut log = Log::open(dir.path(), Some(1), 0.0).unwrap();
    log.append(&numbered(1, Some(1)), 0.0).unwrap();
    log.put_body(1, &StepBody::default()).unwrap();
    let mode = |path: &str| std::fs::metadata(dir.path().join(path)).unwrap().permissions().mode() & 0o777;
    assert_eq!(
        [mode("steps"), mode("steps/1"), mode("steps/1/log.jsonl"), mode("steps/1/1.json")],
        [0o700, 0o700, 0o600, 0o600]
    );
}

#[test]
fn a_list_stays_within_its_limits() {
    let dir = tempfile::tempdir().unwrap();
    let mut log = Log::open(dir.path(), Some(1), 0.0).unwrap();
    for id in 1..=store::STEPS as u32 + 10 {
        for _ in 0..3 {
            log.append(&numbered(id, Some(1)), 0.0).unwrap();
        }
    }
    let steps = store::read(dir.path(), Some(1)).unwrap();
    assert_eq!((steps.len(), steps[0].id), (store::STEPS, 11));
    assert_eq!(log.next_id(), store::STEPS as u32 + 11, "a number is never given again");
    let lines = std::fs::read_to_string(dir.path().join("steps/1/log.jsonl")).unwrap().lines().count();
    assert!(lines <= 2 * store::STEPS + 33, "it was written anew: {lines}");

    let page = store::page(dir.path(), Some(1), Some(100), 20).unwrap();
    assert_eq!((page.steps[0].id, page.steps.len(), page.total, page.more), (80, 20, store::STEPS as u32, true));
    let first = store::page(dir.path(), Some(1), Some(13), 20).unwrap();
    assert_eq!((first.steps.len(), first.more), (2, false));
    let none = store::page(dir.path(), Some(9), None, 20).unwrap();
    assert_eq!((none.steps.len(), none.total, none.more), (0, 0, false), "a task without steps");
}

#[test]
fn the_leads_list_ends_by_age_and_number() {
    let dir = tempfile::tempdir().unwrap();
    let mut log = Log::open(dir.path(), None, 0.0).unwrap();
    for id in 1..=store::LEAD_STEPS as u32 + 5 {
        log.append(&numbered(id, None), 0.0).unwrap();
    }
    assert_eq!(log.last(usize::MAX).count(), store::LEAD_STEPS);
    let now = store::LEAD_AGE_MS + 10_000.0;
    log.append(&WorkStep { started_ms: now, ..numbered(900, None) }, now).unwrap();
    assert_eq!(log.last(usize::MAX).map(|s| s.id).collect::<Vec<_>>(), [900]);
}

#[test]
fn bodies_make_room_for_newer_ones() {
    let dir = tempfile::tempdir().unwrap();
    let body =
        StepBody { output: Some(MaskedText::of(&"word ".repeat(1_000), &Hidden::default())), ..StepBody::default() };
    let fill = |task: u32| {
        let mut log = Log::open(dir.path(), Some(task), 0.0).unwrap();
        for id in 1..=4 {
            log.append(&WorkStep { body: StepBodyState::Kept, ..numbered(id, Some(task)) }, 0.0).unwrap();
            log.put_body(id, &body).unwrap();
        }
        log
    };
    let mut log = fill(1);
    let one = log.size() / 4;
    let changed = log.drop_bodies(one * 2, Some(1), 0.0).unwrap();
    assert_eq!(
        changed.iter().map(|s| (s.id, s.body)).collect::<Vec<_>>(),
        [(2, StepBodyState::Dropped), (3, StepBodyState::Dropped)]
    );
    assert!(dir.path().join("steps/1/1.json").is_file() && !dir.path().join("steps/1/2.json").exists());
    assert_eq!(store::body(dir.path(), Some(1), 2).unwrap(), StepBody::default());
    assert!(store::body(dir.path(), Some(1), 99).is_err());

    fill(2);
    fill(3);
    let open = BTreeSet::from([2]);
    // Task 2 was finished first, and somebody is at work on it again.
    store::make_room(dir.path(), &[2, 3], &open, one * 6, 0.0).unwrap();
    let kept = |task| (1..=4).filter(|id| dir.path().join(format!("steps/{task}/{id}.json")).exists()).count();
    assert_eq!((kept(1), kept(2), kept(3)), (2, 4, 0), "a task that is not finished keeps its own");
    assert_eq!(store::read(dir.path(), Some(3)).unwrap().len(), 4, "the steps themselves stay");
}

#[test]
fn a_body_and_a_step_are_never_too_large() {
    let hidden = Hidden::default();
    let text = |n: usize| Some(MaskedText::of(&"\"a\" word of it\n".repeat(n), &hidden));
    let diff = format!("--- a/a.ts\n+++ b/a.ts\n{}", "@@ -1,1 +1,1 @@\n-a\n+b\n".repeat(3_000));
    let row = StepRow { state: StepRowState::Failed, name: text(20).unwrap(), message: text(20), ms: None };
    let mut body = StepBody {
        diff: Some(MaskedText::of(&diff, &hidden)),
        output: text(4_000),
        rows: vec![row; 200],
        ..StepBody::default()
    };
    store::fit(&mut body);
    assert!(serde_json::to_vec(&body).unwrap().len() <= store::BODY);

    let cut = store::cut_diff(&diff, 1_000);
    assert!(cut.len() <= 1_000 && cut.ends_with("@@ -1,1 +1,1 @@\n-a\n+b\n"), "between two hunks");
    let long = text(4_000).unwrap();
    let (end, before) = store::cut_output(long.as_str());
    assert!(end.lines().count() <= store::OUTPUT_LINES && before > 3_000);

    let wide = MaskedText::of(&"注文を受け付ける ".repeat(40), &hidden);
    let mut step = numbered(1, Some(1));
    (step.say, step.next, step.object) = (Some(wide.short(240)), Some(wide.short(120)), Some(wide.short(200)));
    step.path = Some("deep/".repeat(500));
    store::light(&mut step);
    assert!(serde_json::to_vec(&step).unwrap().len() <= store::LIGHT);
}

#[test]
fn forgetting_takes_one_task_and_follows_no_link() {
    let dir = tempfile::tempdir().unwrap();
    for task in [1, 12] {
        Log::open(dir.path(), Some(task), 0.0).unwrap();
    }
    forget(dir.path(), 1).unwrap();
    forget(dir.path(), 1).unwrap();
    assert!(!dir.path().join("steps/1").exists() && dir.path().join("steps/12").is_dir());

    #[cfg(unix)]
    {
        let own = dir.path().join("own");
        std::fs::create_dir(&own).unwrap();
        std::fs::write(own.join("log.jsonl"), "mine").unwrap();
        std::os::unix::fs::symlink(&own, dir.path().join("steps/3")).unwrap();
        assert!(forget(dir.path(), 3).is_err());
        assert!(Log::open(dir.path(), Some(3), 0.0).is_err() && store::read(dir.path(), Some(3)).is_err());
        assert_eq!(std::fs::read_to_string(own.join("log.jsonl")).unwrap(), "mine");
        assert!(dir.path().join("steps/3").symlink_metadata().is_ok());
    }
}

/// The steps go with the worktree, only then, and never because a worktree could not be looked at.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cleanup_takes_the_steps_of_tasks_whose_worktree_is_gone() {
    let p = versions::tests::project();
    let base = p.root.parent().unwrap().to_path_buf();
    let host = crate::Host::new(crate::HostConfig::for_test(&base)).shared();
    let places =
        Places { root: p.root.clone(), data: base.join("private"), worktrees: p.worktrees.clone(), tag: String::new() };
    std::fs::create_dir_all(p.worktrees.join("t-2")).unwrap();
    let paths = FactoryPaths { root: places.root.clone(), data: places.data.clone() };
    let factory = Factory::activate(paths, on_word::tests::setup()).await.unwrap();
    let worktrees = p.worktrees.clone();
    let made = factory.record(move |c| {
        for id in 1..=2 {
            let mut task = TaskRecord::new(id, "Refuse late orders", 0.0);
            task.card.state = TaskState::Done;
            task.workspace.state = WorkspaceState::Ready;
            task.workspace.path = Some(IpcPath(worktrees.join(format!("t-{id}"))));
            c.state.tasks.insert(id, task);
        }
        Ok(())
    });
    made.await.unwrap();
    for task in [1, 2] {
        Log::open(&places.data, Some(task), 0.0).unwrap();
    }
    let has = |task: u32| places.data.join(FOLDER).join(task.to_string()).is_dir();
    // The disk with the worktrees is not connected.
    let away = Places { worktrees: base.join("disk/shop.worktrees"), ..places.clone() };
    super::super::erase(resources::clean_up(&host, &factory, &away, None::<u32>, "e1")).await.unwrap();
    assert!(has(1) && has(2), "a worktree that can't be looked at may be there");

    super::super::erase(resources::clean_up(&host, &factory, &places, None::<u32>, "e2")).await.unwrap();
    assert!(!has(1), "its worktree is gone");
    let state = factory.read(|s| s.tasks[&2].workspace.state).await.unwrap();
    assert_eq!(has(2), state != WorkspaceState::Reclaimed);
}

// ---------------------------------------------------------------------------------------------
// Followers

#[test]
fn a_slow_follower_hears_how_it_is_now() {
    let dir = tempfile::tempdir().unwrap();
    let hub = Hub::new();
    let target = FollowTarget::Task { task: 1 };
    let mut follower = Follower::new(target, hub.at());
    let start = Instant::now();
    let team = Team::default();
    let running = |n: u32| WorkStep { count: Some(n), end: None, ended_ms: None, ..numbered(1, Some(1)) };
    let body = |n: usize| StepBody {
        output: Some(MaskedText::of(&"x\n".repeat(n), &Hidden::default())),
        ..StepBody::default()
    };
    for n in 1..=500 {
        hub.step(&running(n));
        hub.body(Some(1), 1, &body(n as usize));
    }
    let due = follower.due(&hub, &team, start);
    assert_eq!(due.events.len(), 2, "no queue: {:?}", due.events);
    assert!(matches!(&due.events[0], FollowEvent::Step { step } if step.count == Some(500)));

    // Four times a second at most, and what was held back is told then.
    hub.step(&running(501));
    hub.body(Some(1), 1, &body(501));
    let due = follower.due(&hub, &team, start + Duration::from_millis(100));
    assert!(due.events.is_empty() && due.wait.is_some_and(|w| w <= Duration::from_millis(150)));
    let due = follower.due(&hub, &team, start + Duration::from_millis(260));
    assert_eq!(due.events.len(), 2);
    assert!(follower.due(&hub, &team, start + Duration::from_secs(9)).events.is_empty(), "nothing is told twice");

    // A large body takes its share of the second.
    hub.body(Some(1), 1, &body(32 * 1024));
    let at = start + Duration::from_secs(10);
    assert_eq!(follower.due(&hub, &team, at).events.len(), 1);
    hub.body(Some(1), 1, &body(5));
    assert!(follower.due(&hub, &team, at + Duration::from_millis(900)).events.is_empty());

    // Too much was missed: the list is told anew.
    for id in 2..200 {
        hub.step(&numbered(id, Some(1)));
    }
    assert!(follower.due(&hub, &team, at + Duration::from_secs(5)).gap);
    assert!(matches!(follower.begin(&hub, dir.path()).unwrap(), Some(FollowEvent::Steps { .. })));
    assert!(!follower.due(&hub, &team, at + Duration::from_secs(6)).gap);
}

#[test]
fn everyone_is_told_once_a_second() {
    let hub = Hub::new();
    let mut follower = Follower::new(FollowTarget::Everyone, hub.at());
    let start = Instant::now();
    let mut team = Team::default();
    let of = |n: u32, id: u32| WorkStep { member: format!("Builder-{n}"), ..numbered(id, Some(n)) };
    let mut told = 0;
    for tick in 0..50_u32 {
        for n in 1..=6 {
            hub.step(&of(n, tick + 1));
        }
        for event in follower.due(&hub, &team, start + Duration::from_millis(100) * tick).events {
            let FollowEvent::Now { steps } = event else { panic!("only the newest steps") };
            assert_eq!(steps.len(), 6);
            told += 1;
        }
    }
    assert_eq!(told, 5, "in five seconds");
    let last = start + Duration::from_secs(20);
    follower.due(&hub, &team, last);
    assert!(follower.due(&hub, &team, last + Duration::from_secs(2)).events.is_empty(), "nothing changed");

    team.finished.insert(1);
    team.members.insert("Builder-2".into(), Some(9));
    let events = follower.due(&hub, &team, last + Duration::from_secs(4)).events;
    let [FollowEvent::Now { steps }] = events.as_slice() else { panic!("{events:?}") };
    assert_eq!(
        steps.iter().map(|s| s.member.as_str()).collect::<Vec<_>>(),
        ["Builder-3", "Builder-4", "Builder-5", "Builder-6"]
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn cancelling_ends_it_and_frees_the_follower() {
    let dir = tempfile::tempdir().unwrap();
    let hub = Arc::new(Hub::new());
    hub.set_own();
    let (cancel, heard) = (CancellationToken::new(), Arc::new(Mutex::new(Vec::new())));
    let (told, held) = (heard.clone(), Arc::downgrade(&heard));
    let target = FollowTarget::Task { task: 1 };
    let team = || async { Ok(Team::default()) };
    let (h, data, token) = (hub.clone(), dir.path().to_path_buf(), cancel.clone());
    let followed =
        tokio::spawn(async move { follow(h, data, target, token, || false, team, move |e| told.lock().push(e)).await });
    let wait = |n: usize| {
        let heard = heard.clone();
        async move {
            for _ in 0..500 {
                if heard.lock().len() >= n {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("only {:?}", heard.lock());
        }
    };
    wait(1).await;
    assert!(matches!(&heard.lock()[0], FollowEvent::Steps { page, body: None } if page.steps.is_empty()));
    hub.step(&numbered(1, Some(1)));
    wait(2).await;
    cancel.cancel();
    let ended = tokio::time::timeout(Duration::from_secs(5), followed).await.unwrap().unwrap();
    assert_eq!(ended.unwrap_err().kind, ide_core::error::ErrorKind::Cancelled);
    assert_eq!(held.strong_count(), 1, "only this test has it");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_worker_that_hangs_holds_nobody_up() {
    struct Stuck(Mutex<std::sync::mpsc::Receiver<()>>);
    impl Record for Stuck {
        fn is_ours(&self) -> bool {
            let _ = self.0.lock().recv();
            false
        }
        fn facts(&self, _: u32) -> Option<Facts> {
            None
        }
        fn place(&self, _: u32) -> Option<PathBuf> {
            None
        }
        fn open(&self) -> Vec<u32> {
            Vec::new()
        }
        fn finished(&self) -> Vec<u32> {
            Vec::new()
        }
    }
    let dir = tempfile::tempdir().unwrap();
    let at = dir.path().to_path_buf();
    let places = Places { root: at.clone(), data: at.join("data"), worktrees: at.join("w"), tag: String::new() };
    let steps = Steps::open(&tokio::runtime::Handle::current(), &places);
    let (go_on, waits) = std::sync::mpsc::channel();
    let _ = steps.said.send(Said::Attached { record: Arc::new(Stuck(Mutex::new(waits))), agents: Weak::new() });
    let sink = steps.sink();
    let began = Instant::now();
    for n in 0..10_000 {
        let text = "a line\n".to_owned();
        sink(AgentEvent::ToolOutput { task: "s".into(), subagent: None, index: 1, from: n * 7, text });
        steps.checked(1, &[]);
    }
    let call = steps.called("s", &seat("Builder-1", Some(1)), "board_built", &json!({}));
    call.ended(&Ok("done".into()));
    assert!(steps.hide(&seat("Builder-1", Some(1)), &token()).is_some_and(|t| !t.contains(&token())));
    assert!(began.elapsed() < Duration::from_secs(5));
    drop(go_on);
}
