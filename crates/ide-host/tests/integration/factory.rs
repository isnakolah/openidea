//! A software factory at work, with an agent that follows the prompts and the board like a real
//! one but answers at once.

use crate::common;
use ide_agent::CustomAgentInput;
use ide_factory::{
    Actor, CandidateState, DesignBuiltBy, Factory, FactoryAction, FactoryRequest, GrantState, NewTask, Role, Setup,
    State, TaskPriority, TaskSize, TaskState, TaskWay,
};
use ide_host::Host;
use serde_json::json;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

/// Builders write what the title of their task says (`write <file> <text>`), Testers look for it,
/// the Lead answers what it is asked. Every turn is one line in `$TURNS`.
const AGENT_JS: &str = r##"
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";

const sessions = new Map();
const pending = new Map();
let next = 100;
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const ask = (method, params) => new Promise((resolve) => {
  const id = next++;
  pending.set(id, resolve);
  send({ jsonrpc: "2.0", id, method, params });
});

async function board(s, name, args) {
  const server = s.servers.find((m) => m.name === "OpenIDEAFactory");
  if (!server) throw new Error("no board");
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  for (const h of server.headers) headers[h.name] = h.value;
  const post = async (body) => {
    const res = await fetch(server.url, { method: "POST", headers, body: JSON.stringify(body) });
    const id = res.headers.get("mcp-session-id");
    if (id) headers["mcp-session-id"] = id;
    const text = await res.text();
    const data = text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("");
    return text ? JSON.parse(data || text) : null;
  };
  await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  const out = await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
  const text = (out.result?.content || []).map((c) => c.text || "").join("\n") || JSON.stringify(out.error || out);
  fs.appendFileSync(process.env.TURNS, `${s.role} ${name}: ${text.split("\n")[0]}\n`);
  return { text, failed: Boolean(out.error || out.result?.isError) };
}

const git = (s, ...args) => execFileSync("git", args, { cwd: s.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

async function mayWrite(s, id, file) {
  const answer = await ask("session/request_permission", {
    sessionId: id,
    toolCall: { toolCallId: "w" + next, title: "Write " + file, kind: "edit", locations: [{ path: path.join(s.cwd, file) }], rawInput: {} },
    options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }],
  });
  return answer?.outcome?.optionId === "yes";
}

async function build(s, id, text) {
  const [, task, , file, content] = text.match(/#(\d+) (write) (\S+) (\S+)/) || [];
  if (!task) return;
  if (process.env.HOLD && fs.existsSync(process.env.HOLD)) {
    const ends = fs.readFileSync(process.env.HOLD, "utf8") === "ends by itself";
    fs.appendFileSync(process.env.TURNS, `Builder held #${task}\n`);
    if (!ends) return new Promise((resolve) => { s.release = resolve; });
    while (fs.existsSync(process.env.HOLD)) await new Promise((r) => setTimeout(r, 50));
    return;
  }
  for (let i = 0; !(await mayWrite(s, id, file)); i++) {
    fs.appendFileSync(process.env.TURNS, `Builder refused ${file}\n`);
    if (i === 0) await board(s, "board_access", { task: Number(task), action: "Edit", target: file, why: "The task is about it" });
    if (i > 100) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (text.includes("landed first")) {
    try { git(s, "merge", "-q", "-X", "ours", "main"); } catch {}
  }
  const bad = file.startsWith("src/twice") && !text.includes("came back");
  fs.mkdirSync(path.dirname(path.join(s.cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(s.cwd, file), (bad ? "wrong" : content) + "\n");
  // Its test comes with it, and runs with the project's own.
  const name = "src/" + path.basename(file) + ".test.sh";
  fs.writeFileSync(path.join(s.cwd, name), `grep -qx ${content} ${file}\n`);
  const checks = [...text.matchAll(/^- \[(\S+)\]/gm)].map((m) => m[1]);
  if (!checks.length) {
    // A quick task: nothing is asked of it but the work.
    await board(s, "board_built", { note: "Wrote " + file });
    return;
  }
  const bare = await board(s, "board_built", { note: "Wrote " + file });
  if (!bare.failed) throw new Error("handed over without naming its tests");
  await board(s, "board_built", { note: "Wrote " + file, person: "The word is there.", tests: checks.map((check) => ({ check, test: name })) });
}

async function test(s, text) {
  const whole = text.includes("try the whole product");
  const [, file, word] = text.match(/#\d+ write (\S+) (\S+)/) || [];
  const checks = [...text.matchAll(/^- \[(\S+)\]/gm)].map((m) => m[1]);
  if (!file && !whole) return;
  // The project's own tests, among them the ones the Builder committed.
  const ran = await board(s, "board_check", { checks });
  const proof = [...ran.text.matchAll(/^Proof (\w+)/gm)].map((m) => m[1]);
  const ok = ran.text.startsWith("It passed");
  const results = checks.map((check) => ({ check, state: ok ? "passed" : "failed", note: ok ? undefined : `Expected ${word} in ${file}`, proof }));
  await board(s, "board_result", { results, note: "Looked for the word", person: "It isn't there yet. I'm fixing it." });
}

async function lead(s, text) {
  const all = await board(s, "board_read", {});
  for (const m of all.text.matchAll(/^Access asked: (\S+) \(revision (\d+)\)/gm)) {
    await board(s, "board_lead", { action: { type: "answerAccess", grant: m[1], revision: Number(m[2]), answer: "approveForTask", note: "Needed" } });
  }
  if (process.env.CLOSE && fs.existsSync(process.env.CLOSE) && text.includes("Nothing is planned or being built")) {
    await board(s, "board_lead", { action: { type: "finishGoal", items: [{ text: "1", tasks: [1] }], note: "Open the file." } });
  }
  for (const m of text.matchAll(/^Message (\S+) from/gm)) {
    await board(s, "board_note", { text: "Seen.", reply_to: m[1] });
  }
}

readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  const { id, method, params, result } = JSON.parse(line);
  if (id !== undefined && !method) {
    pending.get(id)?.(result);
    pending.delete(id);
    return;
  }
  const ok = (result) => send({ jsonrpc: "2.0", id, result });
  if (method === "initialize") {
    ok({ protocolVersion: 1, authMethods: [], agentInfo: { name: "factory-test", version: "1" },
      agentCapabilities: { loadSession: true, mcpCapabilities: { http: true }, sessionCapabilities: { resume: {} } } });
  } else if (method === "session/new" || method === "session/load" || method === "session/resume") {
    const session = params.sessionId || "s" + process.pid + "-" + next++;
    sessions.set(session, { cwd: params.cwd, servers: params.mcpServers || [], role: "?" });
    ok({ sessionId: session });
  } else if (method === "session/prompt") {
    const s = sessions.get(params.sessionId);
    const text = params.prompt.map((p) => p.text || "").join("\n");
    const names = path.basename(s.cwd);
    s.role = names.startsWith("check-") ? "Tester" : names.startsWith("factory-") ? "Builder" : "Lead";
    if (process.env.DOWN && fs.existsSync(process.env.DOWN)) {
      fs.appendFileSync(process.env.TURNS, `${s.role} down\n`);
      send({ jsonrpc: "2.0", id, error: { code: -32603, message: "The provider is overloaded" } });
      return;
    }
    try {
      if (s.role === "Tester") await test(s, text);
      else if (s.role === "Builder") await build(s, params.sessionId, text);
      else await lead(s, text);
    } catch (e) {
      fs.appendFileSync(process.env.TURNS, `${s.role} error: ${e.stack}\n`);
    }
    ok({ stopReason: s.cancelled ? "cancelled" : "end_turn" });
    s.cancelled = false;
  } else if (method === "session/cancel") {
    const s = sessions.get(params.sessionId);
    if (s?.release) {
      s.cancelled = true;
      s.release();
      s.release = undefined;
    }
  } else if (id !== undefined) {
    ok({});
  }
});
"##;

struct Shop {
    base: PathBuf,
    root: PathBuf,
    /// The last host with a window, to say what its agents did when a test fails.
    last: std::sync::Mutex<std::sync::Weak<Host>>,
}

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git").args(args).current_dir(root).output().expect("git installed");
    assert!(out.status.success(), "git {args:?} failed: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

impl Shop {
    fn new(dir: &Path) -> Self {
        let base = ide_core::canonicalize(dir).unwrap();
        let root = base.join("shop");
        std::fs::create_dir_all(root.join("src")).unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        git(&root, &["config", "user.email", "test@example.com"]);
        git(&root, &["config", "user.name", "Test User"]);
        std::fs::write(root.join("README.md"), "# Shop\n").unwrap();
        std::fs::write(root.join("src/shared.txt"), "one\n").unwrap();
        let all = "for t in src/*.test.sh; do [ ! -e \"$t\" ] || sh \"$t\" || exit 1; done\n";
        std::fs::write(root.join("test.sh"), all).unwrap();
        git(&root, &["add", "-A"]);
        git(&root, &["commit", "-q", "-m", "initial"]);
        std::fs::write(base.join("agent.mjs"), AGENT_JS).unwrap();
        Self { base, root, last: Default::default() }
    }

    fn hold(&self) -> PathBuf {
        self.base.join("hold")
    }

    /// While it exists the Lead closes the goal as soon as it is asked for more.
    fn close(&self) -> PathBuf {
        self.base.join("close")
    }

    fn down(&self) -> PathBuf {
        self.base.join("down")
    }

    fn turns(&self) -> String {
        std::fs::read_to_string(self.base.join("turns.log")).unwrap_or_default()
    }

    /// A host as it is after its process started, with the project open.
    async fn host(&self) -> Arc<Host> {
        // The test agent's variables are secrets: they stay in memory, out of the person's keychain.
        ide_ssh::secrets::testing::use_memory_store();
        let host = Host::new(common::host_config(&self.base)).shared();
        host.automations.boot.set_override_dir(Some(self.base.join("boot-services")));
        host.automations.boot.set_executable_override(Some(self.base.join("fake-openidea-bin")));
        host.trust.decide(&self.root, true, false).unwrap();
        let project = host.open_project("main", &self.root).unwrap();
        let env = [
            ("TURNS".to_owned(), self.base.join("turns.log").to_string_lossy().into_owned()),
            ("HOLD".to_owned(), self.hold().to_string_lossy().into_owned()),
            ("CLOSE".to_owned(), self.close().to_string_lossy().into_owned()),
            ("DOWN".to_owned(), self.down().to_string_lossy().into_owned()),
        ];
        let saved = project.agents.save_custom_agent(CustomAgentInput {
            id: "factory-test".into(),
            name: "Factory test".into(),
            base: None,
            command: "node".into(),
            args: vec![self.base.join("agent.mjs").to_string_lossy().into_owned()],
            env: env.into_iter().collect(),
            icon: None,
            icon_dark: None,
        });
        // The host before it saved the agent already.
        assert!(saved.is_ok() || saved.as_ref().is_err_and(|e| e.message.contains("already")), "{saved:?}");
        // The Committer asks Claude Code how to group a hand-over when it is installed here. What a
        // model answers is no part of these tests: they group as on a computer without it.
        let no_claude = self.base.join("no-claude").to_string_lossy().into_owned();
        project.agents.set_builtin_command("claude", Some(no_claude)).unwrap();
        project.agents.reload_providers();
        *self.last.lock().unwrap() = Arc::downgrade(&host);
        host
    }

    fn sessions(&self) -> String {
        let Some(host) = self.last.lock().unwrap().upgrade() else { return "no host".into() };
        let Ok(project) = host.project("main") else { return "no window".into() };
        let one = |t: ide_agent::AgentTask| {
            let seat = t.factory.as_ref().map(|f| f.member.clone()).unwrap_or_default();
            let said = project.agents.entries(&t.id, None).unwrap_or_default();
            let said: Vec<String> = said.iter().map(|e| format!("    {:.300}", format!("{e:?}"))).collect();
            format!("{seat} {} {:?} queue {} error {:?}\n{}", t.id, t.status, t.queue.len(), t.error, said.join("\n"))
        };
        project.agents.factory_members().into_iter().map(one).collect::<Vec<_>>().join("\n")
    }

    async fn activate(&self, host: &Arc<Host>) {
        let paths = host.factory.paths(host, "main").unwrap();
        drop(Factory::activate(paths, Self::setup(json!([]))).await.unwrap());
    }

    /// The review the person has open, with these cards.
    fn review(&self, host: &Arc<Host>, found: serde_json::Value) {
        use ide_factory::setup::Review;
        let paths = host.factory.paths(host, "main").unwrap();
        let mut setup = Self::setup(found);
        setup.delegation.own_files = ide_factory::OwnFiles::KeptOut;
        let start = serde_json::from_value(json!({ "idea": null, "kind": null, "sources": null })).unwrap();
        let kinds = ide_factory::kinds::built_in();
        let mut review = Review::new(&start, setup.host.clone(), Default::default(), &kinds).unwrap();
        review.setup = setup;
        review.save(&paths.data.join("setup.json")).unwrap();
    }

    fn setup(found: serde_json::Value) -> Setup {
        let role = |role: &str, count: u32| {
            json!({ "role": role, "count": count, "provider": "factory-test", "fallback": [], "when": "", "responsibility": "",
                    "tools": [] })
        };
        serde_json::from_value(json!({
            "id": "shop", "revision": 1, "reading": false, "sources": [], "found": found, "corrections": [], "questions": [],
            "kind": ide_factory::kinds::built_in()[0],
            "host": { "kind": "thisComputer", "name": "here", "connected": true, "asOfMs": 0.0, "enforcesLimits": false },
            "plan": { "revision": 1, "outcome": "A shop", "summary": "", "firstWorking": "", "riskiest": "", "inScope": [], "later": [],
                      "outOfScope": [], "text": "", "changes": [] },
            "delegation": { "goal": "A shop", "mayChange": ["src/**"], "byRequest": ["config.txt"], "protected": [],
                            "alwaysAsk": [], "autoLand": true, "branch": "main", "leadMayAddTasks": true,
                            "leadMayAddSpecialists": true },
            "team": [role("lead", 1), role("builder", 2), role("tester", 1)],
            "limits": { "builders": 2, "testers": 1 },
            "files": [], "skills": [], "untouched": [], "external": "none"
        }))
        .unwrap()
    }
}

/// The host's process ends; `kill` leaves no time for goodbyes.
async fn end(host: Arc<Host>) {
    host.automations.stop();
    host.shutdown().await;
}

async fn add(factory: &Factory, title: &str) -> u32 {
    let task = NewTask {
        title: title.into(),
        goal: "The file says so".into(),
        size: TaskSize::Small,
        priority: TaskPriority::Normal,
        checks: vec!["The file has the word".into()],
        includes: vec![],
        excludes: vec![],
        may_touch: vec!["src/**".into()],
        after: vec![],
        parent: None,
        from_message: None,
        findings: false,
        person_judges: vec![],
        fixes: vec![],
        repository: None,
        way: None,
    };
    let request = FactoryRequest { id: format!("add {title}"), action: FactoryAction::AddTask { task } };
    let receipt = factory.act(Actor::Person, request).await.unwrap();
    receipt.task.expect("the new card's number")
}

async fn add_quick(factory: &Factory, title: &str) -> u32 {
    let task = NewTask {
        title: title.into(),
        goal: "The file says so".into(),
        size: TaskSize::Small,
        priority: TaskPriority::Normal,
        checks: vec![],
        includes: vec![],
        excludes: vec![],
        may_touch: vec!["src/**".into()],
        after: vec![],
        parent: None,
        from_message: None,
        findings: false,
        person_judges: vec![],
        fixes: vec![],
        repository: None,
        way: Some(TaskWay::Quick),
    };
    let request = FactoryRequest { id: format!("add {title}"), action: FactoryAction::AddTask { task } };
    let receipt = factory.act(Actor::Person, request).await.unwrap();
    receipt.task.expect("the new card's number")
}

/// Gives the answer `option` to what `task` asks.
async fn decide(shop: &Shop, factory: &Factory, task: u32, option: &str) {
    let asks = move |s: &State| s.waiting().any(|d| d.task == Some(task));
    let state = until(shop, factory, "the question", asks).await;
    let asked = state.waiting().find(|d| d.task == Some(task)).unwrap();
    let action = FactoryAction::Decide {
        decision: asked.id.clone(),
        revision: asked.revision,
        option: option.into(),
        note: None,
    };
    let request = FactoryRequest { id: format!("{option} {}", asked.id), action };
    factory.act(Actor::Person, request).await.unwrap();
}

async fn until(shop: &Shop, factory: &Factory, what: &str, mut f: impl FnMut(&State) -> bool + Send) -> State {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(90);
    loop {
        let state = factory.read(State::clone).await.unwrap();
        if f(&state) {
            return state;
        }
        if tokio::time::Instant::now() > deadline {
            let cards: Vec<String> = state
                .tasks
                .values()
                .map(|t| format!("#{} {:?} {:?} {:?}", t.card.id, t.card.state, t.card.hold, t.candidates))
                .collect();
            let said: Vec<String> = state.messages.iter().map(|m| format!("{}: {}", m.author, m.text)).collect();
            let members: Vec<String> = state
                .members
                .iter()
                .map(|m| format!("{} {:?} {:?} {:?}", m.name, m.state, m.task, m.session))
                .collect();
            panic!(
                "waiting for {what} (writer: {}, paused: {})\n{}\n{}\n--- said\n{}\n--- turns\n{}\n--- sessions\n{}",
                factory.is_writer().await,
                state.paused,
                cards.join("\n"),
                members.join("\n"),
                said.join("\n"),
                shop.turns(),
                shop.sessions()
            );
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

fn done(id: u32) -> impl FnMut(&State) -> bool + Send {
    move |s| s.tasks[&id].card.state == TaskState::Done
}

fn role_of(state: &State, member: &str) -> Role {
    state.member(member).unwrap().role
}

fn landings(shop: &Shop) -> usize {
    git(&shop.root, &["log", "main", "--format=%B"]).lines().filter(|l| l.starts_with("Factory-Landing:")).count()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn work_becomes_a_version_without_the_person() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    // The person's own open edit stays theirs.
    std::fs::write(shop.root.join("README.md"), "# Mine\n").unwrap();

    let first = add(&factory, "write src/a.txt good").await;
    let state = until(&shop, &factory, "the version", done(first)).await;

    let card = &state.tasks[&first];
    let candidate = card.candidates.last().unwrap();
    assert_eq!((candidate.state, card.candidates.len()), (CandidateState::Integrated, 1));
    assert_eq!(role_of(&state, &candidate.by), Role::Builder);
    assert_eq!(card.checks[0].proof.len(), 1);
    assert_eq!(state.versions.len(), 1);
    let landing = card.landing.as_ref().unwrap();
    assert_eq!((landing.version, landing.rechecked), (1, 1));
    assert_eq!(git(&shop.root, &["rev-parse", "main"]), landing.commit);
    assert_eq!(std::fs::read_to_string(shop.root.join("src/a.txt")).unwrap(), "good\n");
    assert_eq!(std::fs::read_to_string(shop.root.join("README.md")).unwrap(), "# Mine\n");
    assert!(state.decisions.is_empty(), "{:?}", state.decisions);

    // A failed check goes back to its Builder and comes round again.
    let second = add(&factory, "write src/twice.txt good").await;
    let state = until(&shop, &factory, "the second round", done(second)).await;
    let letters: Vec<_> = state.tasks[&second].candidates.iter().map(|c| c.letter.as_str()).collect();
    assert_eq!((letters, state.tasks[&second].card.returns), (vec!["A", "B"], 1));

    // The person tries either version in a copy of its own; the next one takes the place of one nobody uses.
    let copy = async |letter: &str, in_use: bool| {
        host.factory.try_candidate(&host, "main", second, letter, move |_| in_use).await.unwrap();
        host.factory.trial(&host, "main", second, letter).await.unwrap()
    };
    let main = git(&shop.root, &["rev-parse", "main"]);
    let a = copy("A", false).await;
    std::fs::write(a.join("src/shared.txt"), "played with\n").unwrap();
    assert_eq!(copy("A", false).await, a);
    assert_eq!(std::fs::read_to_string(a.join("src/shared.txt")).unwrap(), "one\n");
    let b = copy("B", true).await;
    for (at, candidate) in [&a, &b].into_iter().zip(&state.tasks[&second].candidates) {
        assert_eq!(git(at, &["rev-parse", "HEAD"]), candidate.commit);
        assert!(!at.starts_with(&shop.root) && git(at, &["branch", "--show-current"]).is_empty());
    }
    let twice = |at: &Path| std::fs::read_to_string(at.join("src/twice.txt")).unwrap();
    assert_ne!(twice(&a), twice(&b));
    copy("B", false).await;
    assert!(!a.exists() && b.exists());
    assert_eq!(git(&shop.root, &["rev-parse", "main"]), main);
    assert!(host.factory.trial(&host, "main", second, "../x").await.is_err());

    // Access is asked for, given by the Lead, and over with the task.
    let third = add(&factory, "write config.txt good").await;
    let state = until(&shop, &factory, "the config", done(third)).await;
    assert!(shop.turns().contains("Builder refused config.txt"), "{}", shop.turns());
    let grant = state.grants.iter().find(|g| g.task == third).unwrap();
    assert!(!matches!(grant.state, GrantState::Active | GrantState::Waiting), "{grant:?}");
    assert_eq!(state.versions.len(), 3);
    let files = git(&shop.root, &["ls-tree", "-r", "--name-only", "main"]);
    assert!(files.lines().any(|f| f.starts_with(".openidea/factory/")), "{files}");
    let commits = git(&shop.root, &["log", "main", "--first-parent", "--format=%s"]);
    assert_eq!(commits.lines().count(), 4, "one commit for each version and no other: {commits}");
    assert!(state.decisions.is_empty(), "{:?}", state.decisions);
    end(host).await;
}

/// From the box to the product with one Builder and one look of the person.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_quick_task_lands_once_the_person_keeps_it() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    let main = git(&shop.root, &["rev-parse", "main"]);

    let title = "write src/a.txt good";
    let task = add_quick(&factory, title).await;
    until(&shop, &factory, "the look", |s| s.tasks[&task].card.state == TaskState::NeedsYou).await;
    assert_eq!(git(&shop.root, &["rev-parse", "main"]), main, "nothing lands before the person has seen it");
    let turns = shop.turns();
    assert!(turns.contains("Builder board_built") && !turns.contains("Tester"), "{turns}");

    decide(&shop, &factory, task, "keep").await;
    let state = until(&shop, &factory, "the version", done(task)).await;
    let card = &state.tasks[&task];
    let candidate = card.candidates.last().unwrap();
    assert_eq!((candidate.state, card.candidates.len()), (CandidateState::Integrated, 1));
    let made = git(&shop.root, &["log", "--format=%s", &format!("{}..{}", candidate.base, candidate.commit)]);
    assert_eq!(made, title);
    assert_eq!(std::fs::read_to_string(shop.root.join("src/a.txt")).unwrap(), "good\n");
    assert!(card.uses.iter().all(|s| s.role == Role::Builder), "{:?}", card.uses);
    assert!(!shop.turns().contains("Tester"), "{}", shop.turns());
    end(host).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_dropped_quick_task_comes_back_with_undo() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    let task = add_quick(&factory, "write src/a.txt good").await;
    let asks = |s: &State| s.tasks[&task].card.state == TaskState::NeedsYou;
    let state = until(&shop, &factory, "the look", asks).await;
    let commit = state.tasks[&task].candidates[0].commit.clone();
    let workspace = state.tasks[&task].workspace.clone();
    let (folder, branch) = (workspace.path.unwrap().0, workspace.branch.unwrap());

    decide(&shop, &factory, task, "drop").await;
    let kept = |s: &State| {
        let quick = s.tasks[&task].quick.as_ref().unwrap();
        quick.dropped.as_ref().is_some_and(|d| d.tip.is_some())
    };
    let state = until(&shop, &factory, "the drop", kept).await;
    assert!(!folder.exists());
    assert_eq!(git(&shop.root, &["for-each-ref", &format!("refs/heads/{branch}")]), "");
    let change = state.changes.iter().rev().find(|c| c.task == Some(task) && c.undoable).unwrap().id.clone();
    let undo = FactoryRequest { id: "undo".into(), action: FactoryAction::UndoChange { change } };
    factory.act(Actor::Person, undo).await.unwrap();

    let is_back = |s: &State| {
        let task = &s.tasks[&task];
        task.card.state == TaskState::NeedsYou && task.quick.as_ref().unwrap().dropped.is_none()
    };
    until(&shop, &factory, "the undo", is_back).await;
    assert_eq!(git(&folder, &["rev-parse", "HEAD"]), commit);
    assert_eq!(git(&folder, &["branch", "--show-current"]), branch);
    decide(&shop, &factory, task, "keep").await;
    until(&shop, &factory, "the version", done(task)).await;
    end(host).await;
}

/// The Lead's word closes nothing: the factory tries the product, the person tries it, and then it
/// is met.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_goal_is_tried_and_then_given_to_the_person() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    std::fs::write(shop.close(), "").unwrap();
    let task = add(&factory, "write src/a.txt good").await;
    let state = until(&shop, &factory, "the question", |s| s.waiting().next().is_some()).await;
    assert_eq!(state.tasks[&task].card.state, TaskState::Done);
    assert_eq!(state.tasks.values().filter(|t| t.trial && t.card.state == TaskState::Done).count(), 1);
    assert!(state.plan.met.is_none());

    let asked = state.waiting().next().unwrap().clone();
    let why = asked.why.clone().unwrap();
    let folder = PathBuf::from(why.split('`').nth(1).expect("where to start it"));
    assert_eq!(std::fs::read_to_string(folder.join("src/a.txt")).unwrap(), "good\n");
    assert!(why.starts_with("Open the file."), "{why}");
    let keep = FactoryAction::Decide {
        decision: asked.id,
        revision: asked.revision,
        option: asked.options[0].id.clone(),
        note: None,
    };
    factory.act(Actor::Person, FactoryRequest { id: "keep".into(), action: keep }).await.unwrap();
    let state = factory.read(State::clone).await.unwrap();
    assert_eq!(state.plan.met.as_ref().and_then(|m| m.version), Some(1));
    end(host).await;
}

/// A command line opens and closes a window on the project just as the factory begins.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_window_that_closes_at_the_start_takes_no_agents_away() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    std::fs::write(shop.hold(), "").unwrap();
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    let agents = host.project("main").unwrap().agents.clone();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    while !host.factory.uses(&shop.root, &agents) {
        assert!(tokio::time::Instant::now() < deadline, "the factory has no agents");
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    host.close_project("main");
    assert!(!agents.is_shut(), "the factory's agents went with a window");
    let task = add(&factory, "write src/a.txt good").await;
    std::fs::remove_file(shop.hold()).unwrap();
    let state = until(&shop, &factory, "the version", done(task)).await;
    assert_eq!(state.versions.len(), 1);
    assert!(!shop.turns().contains("seat"), "{}", shop.turns());
    end(host).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_merge_that_fails_goes_back_and_lands_later() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    std::fs::write(shop.hold(), "").unwrap();
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    let task = add(&factory, "write src/shared.txt good").await;
    until(&shop, &factory, "the workspace", |s| s.tasks[&task].workspace.path.is_some()).await;

    // Meanwhile somebody changes the same line on the branch.
    std::fs::write(shop.root.join("src/shared.txt"), "other\n").unwrap();
    git(&shop.root, &["commit", "-q", "-am", "meanwhile"]);
    std::fs::remove_file(shop.hold()).unwrap();
    drop(factory);
    end(host).await;

    let host = shop.host().await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    let state = until(&shop, &factory, "the landing", done(task)).await;
    let card = &state.tasks[&task];
    assert_eq!((card.candidates[0].state, card.card.returns), (CandidateState::Returned, 0), "{:?}", card.candidates);
    assert_eq!(git(&shop.root, &["show", "main:src/shared.txt"]), "good");
    assert_eq!(landings(&shop), 1);
    end(host).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_restart_at_any_point_repeats_nothing() {
    type At = fn(&State) -> bool;
    let points: [(&str, At); 5] = [
        ("before the start", |_| true),
        ("the workspace", |s| s.tasks[&1].workspace.path.is_some()),
        ("the candidate", |s| !s.tasks[&1].candidates.is_empty()),
        ("the test", |s| s.tasks[&1].checks.iter().any(|c| c.state == ide_factory::CheckState::Passed)),
        ("the version", |s| !s.versions.is_empty()),
    ];
    for (what, at) in points {
        let dir = tempfile::tempdir().unwrap();
        let shop = Shop::new(dir.path());
        let host = shop.host().await;
        shop.activate(&host).await;
        host.automations.start(&host);
        let factory = host.factory.required(&host, "main").await.unwrap();
        let task = add(&factory, "write src/a.txt good").await;
        assert_eq!(task, 1);
        until(&shop, &factory, what, at).await;
        drop(factory);
        end(host).await;

        let host = shop.host().await;
        host.automations.start(&host);
        let factory = host.factory.required(&host, "main").await.unwrap();
        let state = until(&shop, &factory, &format!("the version after a restart at {what}"), done(task)).await;
        assert_eq!((state.versions.len(), landings(&shop)), (1, 1), "{what}");
        assert_eq!(state.tasks[&task].candidates.len(), 1, "{what}: {:?}", state.tasks[&task].candidates);
        end(host).await;
    }
}

/// No copy of a record from the version before can be made. The factory says so, and the project is
/// one like any other meanwhile.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_project_opens_although_its_factory_can_not_be_updated() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let host = shop.host().await;
    shop.activate(&host).await;
    let data = host.factory.paths(&host, "main").unwrap().data;
    end(host).await;
    let (record, journal) = (data.join("factory.sqlite3"), data.join("factory.sqlite3-wal"));
    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    while journal.exists() {
        assert!(tokio::time::Instant::now() < deadline, "the record is still open");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    // The header of the file has the number of the format.
    let mut bytes = std::fs::read(&record).unwrap();
    assert_eq!(bytes[60..64], [0, 0, 0, 4]);
    bytes[63] = 1;
    std::fs::write(&record, &bytes).unwrap();
    let obstacle = data.join("factory.format1.sqlite3.part");
    std::fs::create_dir(&obstacle).unwrap();

    let host = shop.host().await;
    host.automations.start(&host);
    for _ in 0..2 {
        let error = host.factory.of(&host, "main").await.err().unwrap();
        assert!(error.message.contains(&data.display().to_string()), "{}", error.message);
        let project = host.project("main").unwrap();
        assert_eq!(project.documents.open(&shop.root.join("src/shared.txt")).unwrap().text, "one\n");
    }
    assert_eq!(std::fs::read(&record).unwrap()[60..64], [0, 0, 0, 1]);

    std::fs::remove_dir(&obstacle).unwrap();
    assert!(host.factory.of(&host, "main").await.unwrap().is_some(), "the next try works");
    assert!(data.join("factory.format1.sqlite3").is_file());
    end(host).await;
}

/// The app quits and a scheduler without windows goes on; the next app takes the factory back.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_background_host_goes_on_and_gives_the_factory_back() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    std::fs::write(shop.hold(), "").unwrap();
    let app = shop.host().await;
    shop.activate(&app).await;
    app.automations.start(&app);
    let factory = app.factory.required(&app, "main").await.unwrap();
    let first = add(&factory, "write src/a.txt good").await;
    until(&shop, &factory, "the workspace", |s| s.tasks[&first].workspace.path.is_some()).await;

    // What the app writes before it starts one ("Keep it running in the background").
    std::fs::write(app.factory.paths(&app, "main").unwrap().data.join("keep"), "").unwrap();
    let background = Host::new(common::host_config(&shop.base)).shared();
    background.automations.boot.set_override_dir(Some(shop.base.join("boot-services")));
    background.automations.set_headless_worker_mode(true);
    background.automations.start(&background);
    let standby = app.factory.paths(&app, "main").unwrap().data.join("standby");
    let wait = async |what: &str, f: &dyn Fn() -> bool| {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(90);
        while !f() {
            assert!(tokio::time::Instant::now() < deadline, "waiting for {what}\n{}", shop.turns());
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    wait("the background host", &|| standby.exists()).await;
    assert!(factory.is_writer().await, "the app has the factory until it ends");
    assert!(background.automations.has_running_runs(), "it stays to take over");

    std::fs::remove_file(shop.hold()).unwrap();
    drop(factory);
    end(app).await;
    wait("the landing without a window", &|| landings(&shop) == 1).await;

    let app = shop.host().await;
    app.automations.start(&app);
    let factory = app.factory.required(&app, "main").await.unwrap();
    // It is the background host's until that has let go.
    let deadline = tokio::time::Instant::now() + Duration::from_secs(60);
    while !factory.is_writer().await {
        assert!(tokio::time::Instant::now() < deadline, "the app did not get the factory back");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let second = add(&factory, "write src/b.txt good").await;
    let state = until(&shop, &factory, "the second version", done(second)).await;
    assert_eq!((state.versions.len(), landings(&shop)), (2, 2));
    end(app).await;
    end(background).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn turned_off_it_keeps_its_record_and_goes_on_when_turned_on() {
    use ide_host::ops::factory as ops;
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    std::fs::write(shop.hold(), "").unwrap();
    let app = shop.host().await;
    shop.activate(&app).await;
    app.automations.start(&app);
    let factory = app.factory.required(&app, "main").await.unwrap();
    let task = add(&factory, "write src/a.txt good").await;
    let state = until(&shop, &factory, "the workspace", |s| {
        s.tasks[&task].workspace.path.is_some() && shop.turns().contains("Builder held")
    })
    .await;

    // A window on the task's worktree shows the project's factory.
    let worktree = &state.tasks[&task].workspace.path.as_ref().unwrap().0;
    app.trust.decide(worktree, true, false).unwrap();
    app.open_project("worktree", worktree).unwrap();
    let there = app.factory.paths(&app, "worktree").unwrap();
    let here = app.factory.paths(&app, "main").unwrap();
    assert_eq!((there.root, there.data), (here.root, here.data));

    let picture = ops::factory_attach(&app, "main", "C:\\shots\\wide.png".into(), "iVBORw0KGgo=".into()).await.unwrap();
    assert_eq!((picture.title.as_str(), picture.bytes), ("wide.png", 8.0));
    assert!(ops::factory_attach(&app, "main", "a.txt".into(), "not base64!".into()).await.is_err());
    assert!(ops::factory_attach(&app, "main", "a.bin".into(), "A".repeat(36 << 20)).await.is_err());

    drop(factory);
    assert!(!ops::factory_kept(&app, "main").await.unwrap());
    assert!(ops::factory_upgraded(&app, "main").await.unwrap().is_none(), "it began in this version");
    ops::factory_turn_off(&app, "main").await.unwrap();
    assert!(app.factory.of(&app, "main").await.unwrap().is_none());
    assert!(ops::factory_kept(&app, "main").await.unwrap());

    std::fs::remove_file(shop.hold()).unwrap();
    ops::factory_turn_on(&app, "main", false).await.unwrap();
    let factory = app.factory.required(&app, "main").await.unwrap();
    let state = until(&shop, &factory, "the version", done(task)).await;
    assert_eq!((state.paused, state.versions.len(), landings(&shop)), (false, 1, 1));
    assert_eq!(cut_off(&state, task), 1, "turning off stopped its Builder, and the task says so once");
    end(app).await;
}

/// How often the task says that a pause stopped its member.
fn cut_off(state: &State, task: u32) -> usize {
    let of_task = state.messages.iter().filter(|m| m.task == Some(task) && m.author == "Factory");
    of_task.filter(|m| m.text.contains("did not end its turn in time after the pause")).count()
}

/// Pauses while the Builder is in a turn that `hold` describes; `meanwhile` runs after the answer.
async fn pause_at_work(hold: &str, meanwhile: impl FnOnce(&Shop)) -> usize {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    std::fs::write(shop.hold(), hold).unwrap();
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    let factory = host.factory.required(&host, "main").await.unwrap();
    let task = add(&factory, "write src/a.txt good").await;
    let state = until(&shop, &factory, "a turn at work", |s| {
        s.tasks[&task].workspace.path.is_some() && shop.turns().contains("Builder held")
    })
    .await;
    let half = state.tasks[&task].workspace.path.as_ref().unwrap().0.join("src/half.txt");
    std::fs::write(&half, "half\n").unwrap();

    let request = FactoryRequest { id: "pause".into(), action: FactoryAction::Pause { reason: None } };
    let said = factory.act(Actor::Person, request).await.unwrap().next.unwrap();
    assert!(said.contains("up to 20 seconds") && !said.contains("saved"), "{said}");
    meanwhile(&shop);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(60);
    while factory.unfinished().await.unwrap().iter().any(|e| e.kind == ide_factory::state::EffectKind::PauseAll) {
        assert!(tokio::time::Instant::now() < deadline, "the pause never ended\n{}", shop.sessions());
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    let agents = host.project("main").unwrap().agents.clone();
    let on_it = |t: &ide_agent::AgentTask| t.factory.as_ref().is_some_and(|f| f.task == Some(task));
    let builders: Vec<_> = agents.factory_members().into_iter().filter(on_it).map(|t| t.status).collect();
    assert_eq!(builders, [ide_agent::AgentStatus::Ready], "its turn is over");
    assert_eq!(std::fs::read_to_string(&half).unwrap(), "half\n", "its files stay");
    let state = factory.read(State::clone).await.unwrap();
    assert!(state.paused && state.tasks[&task].holder().is_some(), "it goes on with the task later");
    let said = cut_off(&state, task);
    drop(factory);
    end(host).await;
    said
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_member_that_ends_its_turn_at_a_pause_is_not_stopped() {
    let let_go = |shop: &Shop| std::fs::remove_file(shop.hold()).unwrap();
    assert_eq!(pause_at_work("ends by itself", let_go).await, 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_member_that_goes_on_after_a_pause_is_stopped_and_its_task_says_so() {
    assert_eq!(pause_at_work("", |_| ()).await, 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_outage_of_the_provider_passes_without_the_person() {
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    std::fs::write(shop.down(), "").unwrap();
    let app = shop.host().await;
    shop.activate(&app).await;
    app.automations.start(&app);
    let factory = app.factory.required(&app, "main").await.unwrap();
    let task = add(&factory, "write src/a.txt good").await;
    until(&shop, &factory, "a turn that failed", |_| shop.turns().contains("Builder down")).await;
    std::fs::remove_file(shop.down()).unwrap();
    let state = until(&shop, &factory, "the version", done(task)).await;
    assert_eq!((state.waiting().count(), state.tasks[&task].candidates.len(), landings(&shop)), (0, 1, 1));
    end(app).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn starting_over_counts_from_one_and_loses_nothing() {
    use ide_host::ops::factory as ops;
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let app = shop.host().await;
    shop.activate(&app).await;
    app.automations.start(&app);
    let factory = app.factory.required(&app, "main").await.unwrap();
    let task = add(&factory, "write src/a.txt good").await;
    let state = until(&shop, &factory, "the first version", done(task)).await;
    let landed = state.tasks[&task].candidates[0].commit.clone();
    until(&shop, &factory, "the end of the merged branch", |_| {
        !git(&shop.root, &["for-each-ref", "--format=%(refname)"]).contains("refs/heads/factory/")
    })
    .await;

    // A second task has a commit that is merged nowhere.
    std::fs::write(shop.hold(), "").unwrap();
    let unfinished = add(&factory, "write src/c.txt good").await;
    let state = until(&shop, &factory, "a turn at work", |s| {
        s.tasks[&unfinished].workspace.path.is_some() && shop.turns().contains("Builder held")
    })
    .await;
    let at = state.tasks[&unfinished].workspace.path.as_ref().unwrap().0.clone();
    std::fs::write(at.join("src/half.txt"), "half\n").unwrap();
    git(&at, &["add", "src/half.txt"]);
    git(&at, &["commit", "-q", "-m", "Half of it"]);
    let half = git(&at, &["rev-parse", "HEAD"]);
    drop(factory);
    ops::factory_turn_off(&app, "main").await.unwrap();
    std::fs::remove_file(shop.hold()).unwrap();
    ops::factory_turn_on(&app, "main", true).await.unwrap();
    let kept = git(&shop.root, &["for-each-ref", "--format=%(refname) %(objectname)"]);
    let keeps = |under: &str, commit: &str| kept.lines().any(|l| l.starts_with(under) && l.ends_with(commit));
    assert!(keeps("refs/heads/factory-before-", &half), "the branch of the unfinished task: {kept}");
    assert!(keeps("refs/openidea/factory-before/", &landed), "what was merged: {kept}");
    git(&shop.root, &["merge-base", "--is-ancestor", &landed, "main"]);
    assert!(!kept.contains("refs/openidea/factory/") && !kept.contains("refs/heads/factory/"), "{kept}");

    shop.activate(&app).await;
    let factory = app.factory.required(&app, "main").await.unwrap();
    let again = add(&factory, "write src/b.txt fine").await;
    assert_eq!(again, task, "the new record begins at one again");
    let state = until(&shop, &factory, "a first version again", done(again)).await;
    let folder = &state.tasks[&again].workspace.path.as_ref().unwrap().0;
    assert_eq!(folder.file_name().unwrap(), "factory-1", "the folder of the old task is out of its way");
    assert_eq!((state.versions.len(), landings(&shop)), (1, 2));
    assert_eq!(std::fs::read_to_string(shop.root.join("src/a.txt")).unwrap(), "good\n");
    end(app).await;
}

/// A card of the review, given to `whose`.
fn card(title: &str, whose: &str) -> serde_json::Value {
    json!({
        "id": title, "title": title, "size": "small", "priority": "normal", "state": "toDo", "origin": "A note in the project",
        "who": "", "sources": [], "commits": [], "checks": ["The file has the word"], "partial": false, "accepted": true,
        "whose": whose, "column": "planned", "number": 1
    })
}

/// The person's Jira ticket ORD-733, which they work on.
fn ticket() -> serde_json::Value {
    let mut ticket = card("Refuse orders after closing", "you");
    let more = json!({
        "number": 2, "key": "ORD-733", "status": "In Progress", "assignee": "Ida Holm", "column": "building", "checks": [],
        "sources": [{
            "provider": "Jira", "label": "ORD-733", "url": "https://jira.example.test/browse/ORD-733",
            "state": "In Progress", "pending": null
        }]
    });
    ticket.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    ticket
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_team_without_a_card_is_not_started() {
    use ide_host::ops::factory as ops;
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let app = shop.host().await;
    shop.review(&app, json!([card("write src/a.txt good", "you")]));
    app.automations.start(&app);
    let refused = ops::factory_activate(&app, "main", 1, false).await.unwrap_err();
    assert_eq!(refused.message, "Hand a card to the team first.");
    assert!(app.factory.of(&app, "main").await.unwrap().is_none());
    assert!(!shop.root.join(".openidea/factory").exists());
    assert_eq!(git(&shop.root, &["for-each-ref", "--format=%(refname)"]), "refs/heads/main");
    end(app).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_factory_starts_without_a_card_for_the_team() {
    use ide_host::ops::factory as ops;
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let app = shop.host().await;
    shop.review(&app, json!([card("write src/a.txt good", "you")]));
    app.automations.start(&app);
    ops::factory_activate(&app, "main", 1, true).await.unwrap();
    let factory = app.factory.required(&app, "main").await.unwrap();
    assert!(shop.root.join(".openidea/factory").exists());
    let (tasks, told) = factory
        .read(|s| (s.tasks.len(), s.messages.iter().filter(|m| !m.deliveries.is_empty()).count()))
        .await
        .unwrap();
    assert_eq!((tasks, told), (0, 0));
    end(app).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn undoing_the_start_leaves_the_project_as_it_was() {
    use ide_host::ops::factory as ops;
    use ide_workspace::workflow;
    // The board asks whether there is a sign-in for the ticket's site.
    ide_ssh::secrets::testing::use_memory_store();
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    std::fs::write(shop.hold(), "").unwrap();
    // What the person had before.
    git(&shop.root, &["branch", "factory/x"]);
    let mine = shop.base.join("shop.worktrees/factory-mine");
    git(&shop.root, &["worktree", "add", "-q", "-b", "csv-export", mine.to_str().unwrap()]);
    std::fs::write(mine.join("README.md"), "# Mine\n").unwrap();
    let before = git(&shop.root, &["for-each-ref"]);

    let app = shop.host().await;
    shop.review(&app, json!([card("write src/a.txt good", "team"), ticket()]));
    app.automations.start(&app);
    ops::factory_activate(&app, "main", 1, false).await.unwrap();
    let factory = app.factory.required(&app, "main").await.unwrap();
    // The ticket is on the board as the person's, and the board knows where to read it again.
    let theirs = factory.read(|s| s.tasks[&2].card.clone()).await.unwrap();
    let mirror = theirs.mirror.expect("it stays with the person");
    assert_eq!((mirror.kind, mirror.key.as_str()), (ide_factory::MirrorKind::Assigned, "ORD-733"));
    assert_eq!((mirror.status.as_str(), mirror.assignee.as_deref()), ("In Progress", Some("Ida Holm")));
    assert_eq!(theirs.state, TaskState::Building);
    assert!(factory.read(|s| s.tasks[&1].card.mirror.is_none()).await.unwrap(), "the team has the other one");
    let site = workflow::Workflow::load(&shop.root).unwrap().expect("the start wrote it").jira.unwrap();
    assert_eq!((site.base_url.as_str(), site.project.as_str()), ("https://jira.example.test", "ORD"));
    let state = until(&shop, &factory, "the workspace", |s| s.tasks[&1].workspace.path.is_some()).await;
    drop(factory);
    let at = state.tasks[&1].workspace.path.clone().unwrap().0;
    let changes = git(&shop.root, &["status", "--porcelain", "--untracked-files=all"]);
    assert!(!changes.contains(".openidea/factory"), "{changes}");
    let plan = shop.root.join(".openidea/factory/plan.md");
    std::fs::write(&plan, "# My plan\n").unwrap();

    // The design book is written while the team begins.
    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    loop {
        let shown = ops::factory_undo_start_preview(&app, "main").await.unwrap();
        assert_eq!((shown.possible, shown.why_not), (true, None));
        let written = shop.root.join(".openidea/design/book.json").exists();
        if written && shown.kept_files == [".openidea/factory/plan.md"] {
            break;
        }
        assert!(tokio::time::Instant::now() < deadline, "{:?}", shown.kept_files);
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let changes = git(&shop.root, &["status", "--porcelain", "--untracked-files=all"]);
    assert!(changes.contains(".openidea/design/book.json"), "the design is the project's, to commit: {changes}");
    ops::factory_undo_start(&app, "main").await.unwrap();

    assert!(app.factory.of(&app, "main").await.unwrap().is_none());
    assert!(!at.exists());
    assert_eq!(git(&shop.root, &["for-each-ref"]), before);
    assert_eq!(std::fs::read_to_string(mine.join("README.md")).unwrap(), "# Mine\n");
    assert_eq!(std::fs::read_to_string(&plan).unwrap(), "# My plan\n");
    let left: Vec<_> = std::fs::read_dir(plan.parent().unwrap()).unwrap().map(|e| e.unwrap().file_name()).collect();
    assert_eq!(left, ["plan.md"]);
    assert!(!shop.root.join(workflow::FILE).exists(), "the site goes with the start");
    let sessions = app.project("main").unwrap().agents.factory_members();
    assert!(sessions.iter().all(|t| t.status == ide_agent::AgentStatus::Archived));
    let setup = ops::factory_setup(&app, "main").await.unwrap().expect("what was found is kept");
    assert_eq!(setup.accepted_ms, None);
    let again = ops::factory_undo_start(&app, "main").await.unwrap_err();
    assert_eq!(again.message, "This project has no factory");
    end(app).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_start_that_led_to_a_version_is_not_undone() {
    use ide_host::ops::factory as ops;
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let app = shop.host().await;
    shop.activate(&app).await;
    app.automations.start(&app);
    let factory = app.factory.required(&app, "main").await.unwrap();
    let task = add(&factory, "write src/a.txt good").await;
    until(&shop, &factory, "the version", done(task)).await;
    let shown = ops::factory_undo_start_preview(&app, "main").await.unwrap();
    assert!(!shown.possible && shown.why_not.unwrap().contains("is finished"));
    let refused = ops::factory_undo_start(&app, "main").await.unwrap_err();
    assert!(refused.message.contains("can't be undone any more"), "{}", refused.message);
    assert!(factory.is_writer().await, "it goes on as before");
    drop(factory);
    end(app).await;
}

/// The app and the server of one computer keep their data apart; a project still has one factory.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn another_openidea_of_this_computer_does_not_run_it_too() {
    use ide_host::ops::factory as ops;
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let host = shop.host().await;
    shop.activate(&host).await;
    host.automations.start(&host);
    host.factory.required(&host, "main").await.unwrap();

    let elsewhere = |name: &str| {
        let base = shop.base.join(name);
        std::fs::create_dir_all(&base).unwrap();
        let other = Host::new(common::host_config(&base)).shared();
        other.automations.boot.set_override_dir(Some(base.join("boot-services")));
        other.trust.decide(&shop.root, true, false).unwrap();
        other.open_project("main", &shop.root).unwrap();
        other
    };
    let second = elsewhere("second");
    second.automations.start(&second);
    let refused = ops::factory_snapshot(&second, "main").await.unwrap_err();
    assert!(refused.message.contains("on this computer runs the factory of this project"), "{}", refused.message);

    // A command line has no factory of its own: it shows the one there is and can't write beside it.
    let line = elsewhere("line");
    assert!(ops::factory_snapshot(&line, "main").await.unwrap().is_some());
    let factory = line.factory.required(&line, "main").await.unwrap();
    assert!(!factory.is_writer().await);
    drop(factory);
    for host in [line, second, host] {
        end(host).await;
    }
}

/// A window hears of a capture, draws what it is given and hears what came of it.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_capture_goes_from_the_button_to_the_book() {
    use ide_host::factory::design::{DesignCaptureWanted, DesignRawFile};
    use ide_host::ops::factory as ops;
    let dir = tempfile::tempdir().unwrap();
    let shop = Shop::new(dir.path());
    let app = shop.host().await;
    shop.activate(&app).await;
    app.automations.start(&app);
    app.factory.required(&app, "main").await.unwrap();
    let act = async |action: FactoryAction| {
        let id = format!("{:?}", std::time::Instant::now());
        ops::factory_act(&app, "main", FactoryRequest { id, action }).await
    };
    let book = shop.root.join(".openidea/design");
    let deadline = std::time::Instant::now() + Duration::from_secs(30);
    while !book.join("README.md").exists() || !book.join("book.json").exists() {
        assert!(std::time::Instant::now() < deadline, "the factory begins the book");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let wanted = || DesignCaptureWanted { screens: Vec::new(), find: false };
    act(FactoryAction::DesignBuiltBySet { by: DesignBuiltBy::Pictures, capture: None }).await.unwrap();
    let refused = ops::factory_design_capture(&app, "main", wanted()).await.unwrap_err();
    assert!(refused.message.contains("does not fill Built"), "{}", refused.message);
    act(FactoryAction::DesignBuiltBySet { by: DesignBuiltBy::Browser, capture: None }).await.unwrap();
    let list = r#"{ "title": "Orders", "page": "Orders", "address": "/orders", "width": 1280,
        "states": [{ "id": "usual", "title": "Usual" }] }"#;
    std::fs::create_dir_all(book.join("screens/orders")).unwrap();
    std::fs::write(book.join("screens/orders/list.json"), list).unwrap();

    let asked = {
        let app = app.clone();
        let wanted = DesignCaptureWanted { screens: vec!["orders/list".into()], find: false };
        tokio::spawn(async move { ops::factory_design_capture(&app, "main", wanted).await })
    };
    // The number comes with the event; other tests of this process have theirs.
    let mut job = None;
    while job.is_none() && !asked.is_finished() {
        for id in 1..100 {
            job = job.or(ops::factory_design_capture_claim(&app, "main", id).await.unwrap());
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let asked = asked.await.unwrap();
    let job = job.unwrap_or_else(|| panic!("no window got it: {asked:?}"));
    assert_eq!(asked.unwrap(), job.job);
    assert!(job.main && job.may_start, "the person asked");

    let drop = json!({
        "pages": [{ "id": "orders", "title": "Orders" }],
        "frames": [{ "id": "orders/list", "title": "Orders", "width": 1280, "height": 800,
            "states": [{ "id": "usual", "title": "Usual", "file": "0.html" }] }],
    });
    let file = |name: &str, text: String| DesignRawFile { name: name.into(), text: Some(text), base64: None };
    let files = vec![file("0.html", "<div>\n  <p>ORD-123</p>\n</div>\n".into()), file("drop.json", drop.to_string())];
    ops::factory_design_capture_put(&app, "main", job.job, files).await.unwrap();
    let done = ops::factory_design_capture_end(&app, "main", job.job, Vec::new(), None, None).await.unwrap();
    assert_eq!(done.new, ["orders/list/usual"], "{done:?}");
    assert!(std::fs::read_to_string(book.join("built/orders/list.usual.html")).unwrap().contains("ORD-123"));

    let sample = FactoryAction::DesignSampleAdd { spot: "orders/list/usual".into(), line: 2 };
    assert!(act(sample).await.unwrap_err().message.contains("not known any more"), "nothing was left out");
    end(app).await;
}
