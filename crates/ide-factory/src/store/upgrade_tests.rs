//! A factory of the versions that wrote formats 1 to 3, opened with this one.

use super::*;
use crate::engine::tests::{check, landing, project};
use crate::factory::now_ms;
use crate::state::EffectKind;
use crate::{Factory, FactoryPaths, health};
use serde_json::{Value, json};

const HOUR: f64 = 3_600_000.0;
/// It waits for the person when the earlier version ends.
const QUESTION: &str = "question-1";

/// What the version that wrote format 1 did not write, beside [`NEW_IN_3`], by the kind of item. `*` is every entry of a list or map.
const NEW: &[(&str, &[&str])] = &[
    (
        "task",
        &[
            "overview",
            "sheet",
            "movesWanted",
            "notSecret",
            "sheetDecided",
            "workspaceMs",
            "ticketMoves",
            "startCommit",
            "leftPatch",
            "card.own",
            "card.pullRequest.required",
            "card.pullRequest.build",
            "card.pullRequest.buildUrl",
            "comments.*.kept",
            "cleanup.oldSavedBytes",
        ],
    ),
    ("message", &["about.place", "about.of"]),
    ("retro", &["time.*.span", "models.*.size", "models.*.atLeastUsd", "late", "lookedAt"]),
    (
        "project",
        &[
            "startedMs",
            "outward",
            "delegation.commit",
            "delegation.ownFiles",
            "usage.queue.*.id",
            "usage.queue.*.yours",
            "usage.queue.*.config",
            "usage.queue.*.place",
            "usage.queue.*.state",
            "usage.parts.*.agentsCpu",
            "usage.parts.*.agentsMemoryGb",
            "book.handed",
            "book.health.proposals",
            "book.health.settled",
            "book.health.words",
            "book.health.ignore",
            "book.health.left",
        ],
    ),
];

/// What neither version before format 3 wrote.
const NEW_IN_3: &[(&str, &[&str])] = &[
    (
        "task",
        &[
            "sheetContents",
            "sheetIncluded",
            "card.repository",
            "card.pullRequest.repository",
            "workspace.on",
            "brief",
            "parts",
            "left",
            "ruledOut",
            "card.brief",
            "card.partOf",
            "card.parts",
            "card.mirror.parent",
        ],
    ),
    ("member", &["repository"]),
    ("decision", &["repository"]),
    ("version", &["repository"]),
    (
        "project",
        &[
            "repositories",
            "network",
            "connections",
            "notices",
            "readings",
            "delegation.knowledgeFiles",
            "book.network",
            "book.noBrief",
            "book.subTasks",
            "book.subTaskTries",
            "book.tickets.*.work.*.repository",
        ],
    ),
];

/// What no version before format 4 wrote. Its design rows are other ones: [`old_design`].
const NEW_IN_4: &[(&str, &[&str])] = &[("project", &["designLocal"])];

fn strip(value: &mut Value, path: &str) {
    let (first, rest) = path.split_once('.').map_or((path, None), |(a, b)| (a, Some(b)));
    let Some(rest) = rest else {
        if let Value::Object(fields) = value {
            fields.remove(first);
        }
        return;
    };
    match value {
        Value::Array(all) if first == "*" => all.iter_mut().for_each(|v| strip(v, rest)),
        Value::Object(all) if first == "*" => all.values_mut().for_each(|v| strip(v, rest)),
        Value::Object(fields) => {
            if let Some(v) = fields.get_mut(first) {
                strip(v, rest);
            }
        }
        _ => {}
    }
}

fn merge(into: &mut Value, patch: Value) {
    match (into, patch) {
        (Value::Object(into), Value::Object(patch)) => {
            for (key, value) in patch {
                merge(into.entry(key).or_insert(Value::Null), value);
            }
        }
        (into, patch) => *into = patch,
    }
}

/// A task with what `patch` says in the words of the record.
fn task(state: &mut State, id: u32, title: &str, at: f64, patch: Value) {
    let mut record = serde_json::to_value(TaskRecord::new(id, title, at)).unwrap();
    merge(&mut record, patch);
    state.tasks.insert(id, serde_json::from_value(record).unwrap());
}

fn candidate(state: &str, at: f64) -> Value {
    json!({
        "letter": "A", "round": 1, "commit": "4be1a7c", "base": "90d2f11", "branch": "factory/work",
        "by": "Builder-1", "atMs": at, "files": 2, "added": 40, "removed": 6, "state": state, "note": null,
    })
}

fn passed(id: &str, at: f64) -> Value {
    json!({
        "id": id, "text": "It says when the shop opens again", "state": "passed", "note": null, "expected": null,
        "candidate": "A", "atMs": at, "by": "Tester-1", "fromComment": false,
        "proof": [{
            "digest": "d1", "kind": "log", "title": "Run", "detail": null, "momentMs": null, "bytes": 3.0,
            "available": true,
        }],
    })
}

fn open_check(id: &str) -> Value {
    json!({
        "id": id, "text": "It opens", "state": "notRun", "note": null, "expected": null, "candidate": null,
        "proof": [], "fromComment": false,
    })
}

/// A factory that has been at work for weeks, with a task in every state the version before knew.
fn at_work(now: f64) -> State {
    let mut state = project(2, 1);
    state.title = "orders".into();
    state.team.retain(|r| r.role != Role::Committer);
    state.members.retain(|m| m.role != Role::Committer);
    state.book.team_edition = 2;
    state.revision = 41;
    state.next_task = 14;
    state.seen_ms = now - HOUR;
    state.plan.outcome = "Guests order from their phone".into();
    state.limits.spend_usd = Some(50.0);
    state.limits.memory_gb = Some(12.0);
    (state.paused, state.paused_reason) = (true, Some("Back on Monday".into()));
    let at = now - 26.0 * HOUR;
    let work = |member: &str| json!({ "member": member, "generation": 2, "untilMs": now - HOUR });

    task(
        &mut state,
        1,
        "Refuse orders after closing",
        at,
        json!({
            "goal": "An order after closing is refused", "checks": [open_check("k1")],
            "card": { "ticket": "ORD-101", "checksTotal": 1 },
            "ticket": { "key": "ORD-101", "title": "Refuse orders after closing", "kind": "Story",
                "url": "https://jira.example.test/browse/ORD-101" },
            "ticketRead": { "key": "ORD-101", "title": "Refuse orders after closing", "status": "To Do", "updated": null },
        }),
    );
    // A Builder in the middle of a step, while a reply was on its way to Jira.
    task(
        &mut state,
        2,
        "Tips by card",
        at,
        json!({
            "card": { "state": "building", "people": ["Builder-1"], "ticket": "ORD-102", "checksTotal": 1 },
            "checks": [open_check("k2")], "checksLocked": true, "startedMs": at, "lease": work("Builder-1"),
            "workspace": { "state": "ready", "path": "/work/orders-2", "branch": "factory/2-tips", "note": null,
                "running": null },
            "step": { "number": 3, "total": 5, "text": "Write the test", "startedMs": now - HOUR, "endedMs": null },
            "comments": [{
                "id": "jira-1", "source": "jira", "author": "Noor Bakr", "role": null, "atMs": at, "url": null,
                "text": "Round it to whole cents?", "path": null, "line": null, "blocking": null, "thread": null,
                "replies": [], "own": false, "liked": false, "namesYou": false, "done": false, "state": "replyWaits", "note": null, "doing": null, "decision": null,
                "requests": [],
                "draft": { "id": "draft-1", "by": "Lead", "role": "lead", "text": "Yes, to whole cents.", "atMs": at,
                    "request": null, "postingMs": now - HOUR, "failed": null },
            }],
        }),
    );
    task(
        &mut state,
        3,
        "Opening hours per shop",
        at,
        json!({
            "card": { "state": "testing", "people": ["Tester-1"], "candidate": "A", "checksTotal": 1 },
            "checks": [open_check("k3")], "checksLocked": true, "startedMs": at, "lease": work("Tester-1"),
            "candidates": [candidate("testing", now - HOUR)], "trees": { "A": "77aa01" },
            "workspace": { "state": "ready", "path": "/work/orders-3", "branch": "factory/3-hours", "note": null,
                "running": null },
        }),
    );
    task(
        &mut state,
        4,
        "Print the receipt",
        at,
        json!({
            "card": { "state": "needsYou", "checksTotal": 1 }, "checks": [open_check("k4")], "checksLocked": true,
            "startedMs": at, "attempts": 2,
        }),
    );
    task(
        &mut state,
        5,
        "Menu in two languages",
        at,
        json!({
            "card": { "state": "review", "candidate": "A", "checksTotal": 1, "checksPassed": 1, "pullRequest": {
                "provider": "GitHub", "id": 88, "url": "https://git.example.test/orders/pull/88", "title": "Two languages",
                "source": "factory/5-menu", "target": "main", "state": "open", "approvals": 1, "rejections": 0,
                "checks": null, "threads": 1, "candidate": "A", "pushed": "4be1a7c", "mergeCommit": null,
                "openedMs": now - 3.0 * HOUR, "checkedMs": now - HOUR,
            } },
            "checks": [passed("k5", now - 4.0 * HOUR)], "checksLocked": true, "startedMs": at,
            "candidates": [candidate("passed", now - 4.0 * HOUR)],
            "workspace": { "state": "ready", "path": "/work/orders-5", "branch": "factory/5-menu", "note": null,
                "running": null },
        }),
    );
    let landed = Landing { version: 1, candidate: "A".into(), ..landing("c0ffee1", now - 20.0 * HOUR) };
    task(
        &mut state,
        6,
        "Table numbers",
        at,
        json!({
            "card": { "state": "done", "candidate": "A", "version": 1, "checksTotal": 1, "checksPassed": 1 },
            "checks": [passed("k6", now - 21.0 * HOUR)], "checksLocked": true, "startedMs": at, "doneMs": now - 20.0 * HOUR,
            "candidates": [candidate("integrated", now - 21.0 * HOUR)], "landing": landed,
            "cleanup": { "atMs": now - 19.0 * HOUR, "freedBytes": 1024.0, "reclaimed": [], "kept": [], "leftAlone": [] },
        }),
    );
    state.versions = vec![
        serde_json::from_value(json!({
            "number": 1, "task": 6, "title": "Table numbers", "commit": "c0ffee1", "atMs": now - 20.0 * HOUR,
            "current": true, "playable": true, "restores": null, "neededBy": [],
        }))
        .unwrap(),
    ];
    // Done because the person said so, and because its pull request was merged elsewhere.
    task(
        &mut state,
        7,
        "Colours of the menu",
        at,
        json!({
            "card": { "state": "done", "line": "Marked done by you",
                "closed": { "atMs": now - 9.0 * HOUR, "asked": null, "change": null, "merged": null } },
            "doneMs": now - 9.0 * HOUR,
            "closedFrom": { "state": "planned", "hold": null, "sinceMs": at, "people": [], "line": "" },
        }),
    );
    task(
        &mut state,
        8,
        "Allergens on the card",
        at,
        json!({
            "card": { "state": "done", "ticket": "ORD-108", "closed": { "atMs": now - 8.0 * HOUR, "asked": null,
                "change": null, "merged": "https://git.example.test/orders/pull/61" } },
            "doneMs": now - 8.0 * HOUR, "mergedSeen": "https://git.example.test/orders/pull/61",
        }),
    );
    task(
        &mut state,
        9,
        "Loyalty points",
        at,
        json!({
            "card": { "line": "Set aside · After the summer",
                "hold": { "reason": "setAside", "text": "After the summer", "sinceMs": now - 7.0 * HOUR } },
            "checks": [open_check("k9")],
        }),
    );
    // The person's own ticket, with the pull request that was linked to it.
    task(
        &mut state,
        10,
        "Split the bill",
        at,
        json!({
            "card": { "state": "building", "ticket": "ORD-110", "mirror": {
                "kind": "assigned", "key": "ORD-110", "status": "In Progress", "category": null, "issueType": "Story",
                "assignee": "Ida Holm", "updated": null, "comments": null, "gone": false,
                "pullRequests": [{ "id": 71, "title": "Split the bill", "url": "https://git.example.test/orders/pull/71",
                    "status": "active", "draft": false, "source": "split-bill", "target": "main", "approvals": 0 }],
            } },
        }),
    );
    // Somebody else's pull request, with the person's review of it.
    task(
        &mut state,
        11,
        "Faster search",
        at,
        json!({
            "card": { "state": "needsYou", "review": { "pullRequest": 93, "author": "Noor Bakr",
                "url": "https://git.example.test/orders/pull/93", "stage": "drafted", "drafted": 0, "kept": 0, "sent": 0,
                "open": 0, "replied": 0, "vote": "approve", "state": "open" } },
            "review": {
                "provider": "GitHub", "id": 93, "url": "https://git.example.test/orders/pull/93", "title": "Faster search",
                "author": "Noor Bakr", "description": "", "source": "search", "target": "main", "commit": "5ea7c4",
                "base": "90d2f11", "state": "open", "stage": "drafted", "ticket": null, "ticketStatus": null, "files": 1,
                "added": 3, "removed": 1, "findings": [], "vote": "approve", "sentMs": null, "sentVote": null,
                "reviewers": [], "approvalsNeeded": 1, "build": null, "workItem": null, "threads": [], "problem": null,
            },
        }),
    );
    task(
        &mut state,
        12,
        "Order history",
        at,
        json!({
            "card": { "after": [1], "hold": { "reason": "memory", "text": "Another worker needs about 2 GB of memory.",
                "sinceMs": now - HOUR } },
            "checks": [open_check("k12")],
        }),
    );
    for (name, id) in [("Builder-1", 2), ("Tester-1", 3)] {
        let member = state.members.iter_mut().find(|m| m.name == name).unwrap();
        (member.task, member.state, member.since_ms) = (Some(id), MemberState::Working, Some(now - HOUR));
        (member.session, member.branch) = (Some(format!("session-{id}")), state.tasks[&id].workspace.branch.clone());
        member.worktree = state.tasks[&id].workspace.path.clone();
        state.book.generations.insert(id, 2);
    }

    let question = |id: &str, task: u32, over: Value| -> Decision {
        let mut d = json!({
            "id": id, "kind": "stuck", "task": task, "question": "What should I do?", "recommendation": null,
            "why": "It failed twice", "impact": [], "proof": [], "diff": null, "blocks": [], "by": "Factory",
            "askedMs": now - 5.0 * HOUR, "state": "waiting", "answer": null, "answeredMs": null, "revision": 1,
            "options": [
                { "id": "retry", "label": "Try Again", "detail": null, "recommended": false },
                { "id": "stop", "label": "Set It Aside", "detail": "Nothing is lost.", "recommended": false },
            ],
        });
        merge(&mut d, over);
        serde_json::from_value(d).unwrap()
    };
    state.decisions = vec![
        question(
            "question-0",
            9,
            json!({ "state": "answered", "answer": "Set It Aside", "answeredMs": now - 7.0 * HOUR }),
        ),
        question(QUESTION, 4, json!({})),
    ];
    state.messages = vec![
        serde_json::from_value(json!({
            "id": "message-1", "task": 2, "kind": "text", "author": "You", "text": "Keep it as small as you can.",
            "atMs": now - 6.0 * HOUR, "editedMs": null, "earlier": [], "replyTo": null, "round": null,
            "candidate": null, "proof": [], "grant": null, "decision": null, "change": null, "links": [],
            "about": { "label": "Tips by card", "task": 2, "ticket": null, "file": null, "quote": null },
            "deliveries": [{ "id": "delivery-1", "to": "Builder", "member": "Builder-1", "state": "answered",
                "atMs": now - 6.0 * HOUR, "reason": null, "answer": null, "attempts": 1 }],
        }))
        .unwrap(),
    ];
    state.grants = vec![
        serde_json::from_value(json!({
            "id": "grant-1", "task": 2, "by": "Builder-1", "action": "Edit", "target": "src/pay/tips.ts",
            "why": "The tips are there", "until": "The task ends", "state": "active", "askedMs": now - 6.0 * HOUR,
            "answeredMs": now - 6.0 * HOUR, "endedMs": null, "answeredBy": "Lead", "note": null, "used": null,
            "revision": 2,
        }))
        .unwrap(),
    ];
    state.edits = vec![
        serde_json::from_value(json!({
            "id": "edit-1", "files": ["src/pay/tips.ts"], "added": 2, "removed": 1, "atMs": now - 5.0 * HOUR,
            "worktree": "/work/orders-2", "task": 2, "suggestion": null,
        }))
        .unwrap(),
    ];
    state.retros = vec![
        serde_json::from_value(json!({
            "id": "retro-1", "title": "Last week", "fromMs": now - 170.0 * HOUR, "toMs": now - 2.0 * HOUR,
            "askedBy": "You", "done": 1, "time": [{ "what": "Building", "ms": HOUR }], "returns": [], "foundLate": [],
            "models": [{ "work": "Building", "model": "claude-opus-5-6", "tasks": [6], "sentBack": 0, "costUsd": 1.5 }],
            "proposals": [], "earlier": [], "costs": [], "limitsHit": [], "access": [],
        }))
        .unwrap(),
    ];
    state.book.lessons = vec![
        serde_json::from_value(json!({
            "id": "lesson-1", "text": "Amounts are whole cents", "why": "Two tasks came back", "paths": ["src/pay/**"],
            "task": 6, "by": "You", "atMs": now - 30.0 * HOUR, "given": [2], "cameBack": [], "retired": false,
        }))
        .unwrap(),
    ];
    state.book.health = serde_json::from_value(json!({
        "incidents": [{ "atMs": now - 10.0 * HOUR, "kind": "silent", "task": 2, "member": "Builder-1", "what": "Step 2" }],
        "noted": 1,
        "rules": [{
            "id": "rule-1", "pattern": { "kind": "sentBack", "subject": "src/pay" },
            "fix": { "type": "rule", "text": "Amounts are whole cents", "paths": ["src/pay/**"] }, "lesson": "lesson-1",
            "title": "Amounts", "atMs": now - 30.0 * HOUR, "tasks": [6], "before": { "hits": 2, "of": 5, "ms": null },
        }],
    }))
    .unwrap();
    state.usage.queue = vec![
        serde_json::from_value(json!({
            "kind": "task", "task": 12, "member": null, "reason": "memory", "sinceMs": now - HOUR,
            "text": "Another worker needs about 2 GB of memory.",
        }))
        .unwrap(),
    ];
    state.usage.days = vec![
        serde_json::from_value(json!({
            "day": "2026-12-01", "usd": 3.2, "peakCpu": 4.0, "peakMemoryGb": 6.5, "peakDiskGb": 4.5,
        }))
        .unwrap(),
    ];
    state.usage.plans = serde_json::from_value(json!([
        { "provider": "claude", "window": "five_hour", "usedPercent": 38.5, "resetsMs": now + 3.0 * HOUR },
        { "provider": "claude", "window": "seven_day", "usedPercent": 61.0, "resetsMs": null },
    ]))
    .unwrap();
    state.skills = serde_json::from_value(json!([
        {
            "id": "project:receipts", "name": "receipts", "description": "How a receipt is printed",
            "source": "project", "folder": ".agents/skills/receipts", "roles": ["builder", "tester"], "digest": "s2",
            "enabled": true, "byNameOnly": false, "collidesWith": [], "update": "-One line\n+Two lines\n",
            "versions": [
                { "digest": "s1", "atMs": now - 90.0 * HOUR, "note": "Added", "active": false },
                { "digest": "s2", "atMs": now - 40.0 * HOUR, "note": "Changed", "active": true },
            ],
            "unsupported": ["hooks"], "usedBy": [2, 6],
            "uses": [{ "task": 6, "member": "Builder-1", "digest": "s1", "atMs": now - 22.0 * HOUR }],
        },
        {
            "id": "personal:tables", "name": "tables", "description": "How tables are numbered", "source": "personal",
            "folder": "/home/ida/.agents/skills/tables", "roles": [], "digest": "t1", "enabled": false,
            "byNameOnly": true, "collidesWith": ["project:tables"], "update": null, "versions": [], "unsupported": [],
            "usedBy": [], "uses": [],
        },
    ]))
    .unwrap();
    state
}

fn paths(dir: &Path) -> FactoryPaths {
    let root = dir.join("root");
    std::fs::create_dir_all(&root).unwrap();
    FactoryPaths { root, data: dir.join("data") }
}

/// Stores `state` as the version before this one did.
async fn earlier(data: &Path, state: &mut State) {
    earlier_in(data, state, 1).await;
}

/// The same as the version left it that wrote `format`.
async fn earlier_in(data: &Path, state: &mut State, format: i64) {
    let now = now_ms();
    let effect = Effect {
        id: "effect-1".into(),
        kind: EffectKind::StartWork { member: "Builder-1".into() },
        task: Some(2),
        at_ms: now - HOUR,
        attempts: 0,
        started_ms: None,
        interrupted: false,
        due_ms: 0.0,
    };
    let commit = Commit {
        before: None,
        after: state,
        event: Event { at_ms: now - HOUR, actor: Actor::Host, what: "tick".into(), detail: None, tasks: vec![2] },
        effects: std::slice::from_ref(&effect),
        dropped: &BTreeSet::new(),
        end: None,
        receipt: None,
    };
    let mut store = Store::create(data, commit, &[]).await.unwrap();
    store.hand_out(&[Effect { attempts: 1, started_ms: Some(now - HOUR), ..effect }]).await.unwrap();
    store.keep_proof("d1", &KeptProof { mime: "text/plain".into(), bytes: 3.0, at_ms: now - HOUR }).await.unwrap();
    store.alive(now - HOUR, false).await.unwrap();
    let earlier = NEW.iter().filter(|_| format == 1);
    let before_3 = NEW_IN_3.iter().filter(|_| format < 3);
    for (kind, paths) in earlier.chain(before_3).chain(NEW_IN_4) {
        for (id, mut item) in items(&mut store, kind).await {
            paths.iter().for_each(|path| strip(&mut item, path));
            sqlx::query("UPDATE item SET json = ? WHERE kind = ? AND id = ?")
                .bind(item.to_string())
                .bind(*kind)
                .bind(id)
                .execute(&mut store.conn)
                .await
                .unwrap();
        }
    }
    let number = match format {
        1 => "PRAGMA user_version = 1",
        2 => "PRAGMA user_version = 2",
        _ => "PRAGMA user_version = 3",
    };
    sqlx::query(number).execute(&mut store.conn).await.unwrap();
    store.conn.close().await.unwrap();
}

async fn items(store: &mut Store, kind: &str) -> Vec<(String, Value)> {
    let rows =
        sqlx::query("SELECT id, json FROM item WHERE kind = ? ORDER BY id").bind(kind).fetch_all(&mut store.conn);
    let rows = rows.await.unwrap();
    rows.iter().map(|r| (r.get(0), serde_json::from_str(&r.get::<String, _>(1)).unwrap())).collect()
}

/// Kind, id and content of every item, without changing the file.
async fn all_items(file: &Path) -> Vec<(String, String, Value)> {
    let mut store = Store::connect(file, false).await.unwrap();
    let rows =
        sqlx::query("SELECT kind, id, json FROM item ORDER BY kind, id").fetch_all(&mut store.conn).await.unwrap();
    let all = rows.iter().map(|r| (r.get(0), r.get(1), serde_json::from_str(&r.get::<String, _>(2)).unwrap()));
    let all = all.collect();
    store.conn.close().await.unwrap();
    all
}

async fn format_of(file: &Path) -> i64 {
    let mut store = Store::connect(file, false).await.unwrap();
    let version = store.number("PRAGMA user_version").await.unwrap();
    store.conn.close().await.unwrap();
    version
}

async fn open(paths: &FactoryPaths) -> Factory {
    Factory::open(paths.clone()).await.unwrap().unwrap()
}

async fn state(factory: &Factory) -> State {
    factory.read(State::clone).await.unwrap()
}

fn copies(data: &Path) -> Vec<String> {
    let names = std::fs::read_dir(data).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap());
    let mut names: Vec<String> = names.filter(|n| n.starts_with("factory.format1")).collect();
    names.sort();
    names
}

/// Everything `old` says is in `new` as well.
fn covered(old: &Value, new: &Value, at: &str) {
    match (old, new) {
        (Value::Object(old), Value::Object(new)) => {
            for (key, value) in old {
                let at = format!("{at}.{key}");
                covered(value, new.get(key).unwrap_or_else(|| panic!("{at} is lost")), &at);
            }
        }
        (Value::Array(old), Value::Array(new)) => {
            assert_eq!(old.len(), new.len(), "{at}");
            old.iter().zip(new).enumerate().for_each(|(i, (a, b))| covered(a, b, &format!("{at}[{i}]")));
        }
        (Value::Number(old), Value::Number(new)) => assert_eq!(old.as_f64(), new.as_f64(), "{at}"),
        _ => assert_eq!(old, new, "{at}"),
    }
}

/// No page gets a number below zero or a time at the beginning of 1970.
fn sensible(value: &Value, at: &str) {
    match value {
        Value::Object(fields) => {
            for (key, value) in fields {
                let time =
                    ["atMs", "sinceMs", "askedMs", "answeredMs", "openedMs", "startedMs"].contains(&key.as_str());
                if let Some(n) = value.as_f64().filter(|_| time) {
                    assert!(n > 1.5e12, "{at}.{key} is {n}");
                }
                sensible(value, &format!("{at}.{key}"));
            }
        }
        Value::Array(all) => all.iter().enumerate().for_each(|(i, v)| sensible(v, &format!("{at}[{i}]"))),
        Value::Number(n) => assert!(n.as_f64().unwrap() >= 0.0, "{at} is {n}"),
        _ => {}
    }
}

fn host() -> FactoryHost {
    serde_json::from_value(json!({
        "kind": "thisComputer", "name": "here", "connected": true, "asOfMs": now_ms(), "enforcesLimits": false,
        "note": null,
    }))
    .unwrap()
}

#[tokio::test]
async fn nothing_that_was_stored_is_lost_in_reading_it() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    earlier(&paths.data, &mut at_work(now_ms())).await;
    let before = all_items(&Store::path(&paths.data)).await;
    for (kind, new) in NEW {
        let item = &before.iter().find(|(k, ..)| k == kind).unwrap_or_else(|| panic!("no {kind}")).2;
        for path in new.iter().filter(|p| !p.contains(['.', '*'])) {
            assert!(item.get(path).is_none(), "{kind} already has {path}");
        }
    }

    let mut reader = Store::open(&paths.data).await.unwrap().unwrap();
    let mut read = reader.load().await.unwrap().state;
    reader.conn.close().await.unwrap();
    assert_eq!(format_of(&Store::path(&paths.data)).await, 1, "who only reads changes nothing");
    let written = writes(None, &mut read).unwrap();
    for (kind, id, old) in &before {
        let new =
            written.iter().find(|w| w.kind == kind && w.id == *id).unwrap_or_else(|| panic!("{kind} {id} is lost"));
        let mut new: Value = serde_json::from_str(new.json.as_deref().unwrap()).unwrap();
        if kind == "project" {
            // Kept beside the record, with the sign of life.
            new["aliveMs"] = old["aliveMs"].clone();
        }
        covered(old, &new, &format!("{kind} {id}"));
    }
    assert_eq!(written.len(), before.len());
}

#[tokio::test]
async fn a_factory_with_every_kind_of_task_opens_with_all_of_it() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let now = now_ms();
    let mut before = at_work(now);
    earlier(&paths.data, &mut before).await;
    let factory = open(&paths).await;
    let after = state(&factory).await;
    check(&after);

    assert_eq!(after.tasks.keys().collect::<Vec<_>>(), before.tasks.keys().collect::<Vec<_>>());
    for (id, old) in &before.tasks {
        let new = &after.tasks[id];
        assert_eq!((&new.card.title, new.card.state), (&old.card.title, old.card.state), "#{id}");
        assert_eq!((new.is_aside(), new.holder()), (old.is_aside(), old.holder()), "#{id}");
        assert_eq!(
            (&new.candidates, &new.links, &new.workspace),
            (&old.candidates, &old.links, &old.workspace),
            "#{id}"
        );
        assert_eq!((&new.ticket, &new.landing, &new.review), (&old.ticket, &old.landing, &old.review), "#{id}");
        assert_eq!((&new.card.mirror, &new.card.closed), (&old.card.mirror, &old.card.closed), "#{id}");
        assert_eq!((&new.card.pull_request, &new.cleanup), (&old.card.pull_request, &old.cleanup), "#{id}");
        assert_eq!((new.checks.len(), new.comments.len()), (old.checks.len(), old.comments.len()), "#{id}");
        assert!(new.overview.is_none() && new.sheet.is_none(), "nobody wrote one for #{id}");
    }
    for old in &before.messages {
        assert!(after.messages.contains(old), "{} is missing", old.id);
    }
    assert_eq!((&after.decisions, &after.grants), (&before.decisions, &before.grants));
    assert_eq!((&after.versions, &after.edits), (&before.versions, &before.edits));
    assert_eq!((&after.retros, &after.book.lessons), (&before.retros, &before.book.lessons));
    assert_eq!((&after.plan, &after.limits), (&before.plan, &before.limits));
    assert_eq!(after.book.health.rules, before.book.health.rules);
    assert_eq!(after.book.health.incidents[0], before.book.health.incidents[0]);
    assert_eq!((after.paused, &after.paused_reason), (true, &before.paused_reason));
    assert_eq!((&after.skills, &after.usage.plans), (&before.skills, &before.usage.plans));

    // The reply that was on its way may be in Jira: it is not sent a second time.
    let reply = after.tasks[&2].comments[0].draft.as_ref().unwrap();
    assert!(reply.posting_ms.is_none() && reply.failed.is_some() && reply.text == "Yes, to whole cents.");
    // The start that was cut off is looked up before it is made again.
    let open = factory.unfinished().await.unwrap();
    assert!(open.iter().any(|e| e.id == "effect-1" && e.interrupted), "{open:?}");

    let shown = factory.snapshot(host()).await.unwrap();
    assert_eq!(shown.cards.len(), before.tasks.len() - 1, "all but the one that is set aside");
    sensible(&serde_json::to_value(&shown.cards).unwrap(), "cards");
    sensible(&serde_json::to_value(&shown.usage).unwrap(), "usage");
    assert!(!shown.start_can_be_undone, "nothing was noted of what the start made");
    let start = &before.usage.queue[0];
    assert!(start.state == WaitingStartState::Held && !start.yours && start.id.is_none());
    for id in before.tasks.keys() {
        let detail = factory.task(*id).await.unwrap();
        assert_eq!(detail.card.id, *id);
        sensible(&serde_json::to_value(&detail).unwrap(), &format!("#{id}"));
    }
    let edges = [now - 168.0 * HOUR, now - 24.0 * HOUR, now + HOUR];
    let shown = health::look(&after, &edges, now).unwrap();
    assert!(shown.kept && !shown.rules.is_empty() && shown.proposals.is_empty());
    sensible(&serde_json::to_value(&shown).unwrap(), "health");
    crate::standup::standup(&after, StandupRange::LastWorkday, None, now).unwrap();
}

#[tokio::test]
async fn the_team_gets_one_committer_and_everything_lands_as_before() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let mut before = at_work(now_ms());
    // A specialist was called like the role that did not exist yet.
    let named = Member { name: "Committer".into(), role: Role::Specialist, ..before.members[0].clone() };
    before.members.push(Member { label: "Committer".into(), short: "C".into(), task: None, ..named });
    before.team.iter_mut().find(|r| r.role == Role::Builder).unwrap().model = Some("claude-haiku-5-5".into());
    earlier(&paths.data, &mut before).await;
    for _ in 0..2 {
        let factory = open(&paths).await;
        let after = state(&factory).await;
        let new: Vec<&Member> = after.members.iter().filter(|m| m.role == Role::Committer).collect();
        assert_eq!(new.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(), ["Committer-1"]);
        assert_eq!(after.members.iter().filter(|m| m.name == "Committer").count(), 1);
        assert_eq!(after.members.len(), before.members.len() + 1);
        let others: Vec<_> = after.team.iter().filter(|r| r.role != Role::Committer).cloned().collect();
        assert_eq!((others, after.team.len()), (before.team.clone(), before.team.len() + 1));
        let default = crate::setup::default_team().into_iter().find(|r| r.role == Role::Committer);
        assert_eq!(after.team.iter().find(|r| r.role == Role::Committer).cloned(), default);
        assert_eq!(after.delegation.own_files, OwnFiles::InHistory, "its own files stay in the history");
        assert_eq!(after.delegation.commit, CommitRules::default());
        assert_eq!(
            (&after.delegation.may_change, after.delegation.auto_land, &after.delegation.landing),
            (&before.delegation.may_change, before.delegation.auto_land, &before.delegation.landing)
        );
        factory.close().await.unwrap();
    }
}

#[tokio::test]
async fn work_goes_on_and_a_question_from_before_can_be_answered() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let mut before = at_work(now_ms());
    (before.paused, before.paused_reason) = (false, None);
    earlier(&paths.data, &mut before).await;
    let factory = open(&paths).await;
    let after = state(&factory).await;
    check(&after);
    assert_eq!((after.tasks[&2].card.state, after.tasks[&2].holder()), (TaskState::Building, Some("Builder-1")));
    assert_eq!((after.tasks[&3].card.state, after.tasks[&3].holder()), (TaskState::Testing, Some("Tester-1")));
    let open = factory.unfinished().await.unwrap();
    let starts = |member: &str| {
        let start = EffectKind::StartWork { member: member.into() };
        open.iter().filter(|e| e.kind == start).count()
    };
    assert_eq!((starts("Builder-1"), starts("Tester-1")), (1, 1), "nobody is started twice");
    for (id, name) in [(2, "Builder-1"), (3, "Tester-1")] {
        let (new, old) = (after.member(name).unwrap(), before.member(name).unwrap());
        assert_eq!((new.task, &new.session), (Some(id), &old.session), "{name}");
        assert_eq!((&new.worktree, &new.branch), (&old.worktree, &old.branch), "{name}");
        let (new, old) = (&after.tasks[&id], &before.tasks[&id]);
        assert_eq!((&new.step, &new.workspace), (&old.step, &old.workspace), "#{id}");
        assert_eq!(new.lease.as_ref().unwrap().generation, old.lease.as_ref().unwrap().generation, "#{id}");
    }

    // The host starts the Builder again, in the same folder. Only then does its time run again.
    let begun = now_ms();
    let start = EffectKind::StartWork { member: "Builder-1".into() };
    let handed_out = factory.take_effects().await.unwrap();
    let effect = handed_out.iter().find(|e| e.kind == start).unwrap();
    assert!(effect.id == "effect-1" && effect.interrupted, "it is the start that was cut off: {effect:?}");
    let workspace = before.tasks[&2].workspace.clone();
    let outcome = EffectOutcome::Started {
        member: "Builder-1".into(),
        session: "session-new".into(),
        worktree: workspace.path.clone(),
        branch: workspace.branch.clone(),
    };
    factory.finish_effect(&effect.id, outcome).await.unwrap();
    let after = state(&factory).await;
    assert_eq!(after.member("Builder-1").unwrap().session.as_deref(), Some("session-new"));
    assert_eq!((after.tasks[&2].holder(), &after.tasks[&2].workspace), (Some("Builder-1"), &workspace));
    for id in [2, 3] {
        assert!(after.tasks[&id].lease.as_ref().unwrap().until_ms > begun, "#{id}");
    }

    let action = FactoryAction::Decide { decision: QUESTION.into(), revision: 1, option: "stop".into(), note: None };
    factory.act(Actor::Person, FactoryRequest { id: "answer".into(), action }).await.unwrap();
    let after = state(&factory).await;
    assert!(after.tasks[&4].is_aside());
    check(&after);
    assert_eq!(after.tasks[&2].workspace, before.tasks[&2].workspace, "the branch keeps its name");
}

/// Where the upgrade can be cut off.
#[derive(Clone, Copy, Debug)]
enum Stop {
    HalfACopy,
    Copied,
    NewFormat,
    FirstChange,
}

#[tokio::test]
async fn an_upgrade_that_was_cut_off_at_any_step_ends_the_same() {
    for stop in [Stop::HalfACopy, Stop::Copied, Stop::NewFormat, Stop::FirstChange] {
        let dir = tempfile::tempdir().unwrap();
        let paths = paths(dir.path());
        let mut before = at_work(now_ms());
        earlier(&paths.data, &mut before).await;
        let file = Store::path(&paths.data);
        let old = all_items(&file).await;
        match stop {
            Stop::HalfACopy => std::fs::write(paths.data.join(format!("{}.part", kept_name(1))), b"SQLite fo").unwrap(),
            Stop::Copied => {
                let mut store = Store::open(&paths.data).await.unwrap().unwrap();
                store.keep(1, true).await.unwrap();
                store.conn.close().await.unwrap();
            }
            Stop::NewFormat => {
                let mut store = Store::open(&paths.data).await.unwrap().unwrap();
                store.migrate().await.unwrap();
                store.conn.close().await.unwrap();
            }
            Stop::FirstChange => drop(open(&paths).await),
        }
        let still = matches!(stop, Stop::HalfACopy | Stop::Copied);
        assert_eq!(format_of(&file).await, if still { 1 } else { SCHEMA }, "{stop:?}");

        let factory = open(&paths).await;
        let after = state(&factory).await;
        check(&after);
        assert_eq!(after.tasks.len(), before.tasks.len(), "{stop:?}");
        assert_eq!(after.members.iter().filter(|m| m.role == Role::Committer).count(), 1, "{stop:?}");
        assert_eq!(factory.take_upgrade().await.unwrap(), Some(paths.data.join(kept_name(1))), "{stop:?}");
        factory.close().await.unwrap();
        drop(factory);
        assert_eq!(copies(&paths.data), [kept_name(1)], "{stop:?}");
        assert_eq!(format_of(&file).await, SCHEMA, "{stop:?}");
        let copy = paths.data.join(kept_name(1));
        assert_eq!(all_items(&copy).await, old, "{stop:?}: the copy is the record as it was");
        assert_eq!(format_of(&copy).await, 1, "{stop:?}");
    }
}

#[tokio::test]
async fn it_is_said_once_and_never_of_a_factory_that_began_here() {
    let dir = tempfile::tempdir().unwrap();
    let paths_1 = paths(dir.path());
    earlier(&paths_1.data, &mut at_work(now_ms())).await;
    let factory = open(&paths_1).await;
    let follows = open(&paths_1).await;
    assert_eq!(follows.take_upgrade().await.unwrap(), None, "only the one that writes says it");
    assert_eq!(factory.take_upgrade().await.unwrap(), Some(paths_1.data.join(kept_name(1))));
    assert_eq!(factory.take_upgrade().await.unwrap(), None);
    drop((factory, follows));
    assert_eq!(open(&paths_1).await.take_upgrade().await.unwrap(), None, "not after a restart either");

    let dir = tempfile::tempdir().unwrap();
    let paths_2 = paths(dir.path());
    let mut state = at_work(now_ms());
    let event = Event { at_ms: 1.0, actor: Actor::Person, what: "activate".into(), detail: None, tasks: vec![] };
    let commit = Commit {
        before: None,
        after: &mut state,
        event,
        effects: &[],
        dropped: &BTreeSet::new(),
        end: None,
        receipt: None,
    };
    Store::create(&paths_2.data, commit, &[]).await.unwrap().conn.close().await.unwrap();
    let factory = open(&paths_2).await;
    assert_eq!(factory.take_upgrade().await.unwrap(), None);
    assert!(copies(&paths_2.data).is_empty());
}

#[tokio::test]
async fn a_copy_of_another_record_is_left_alone_and_this_one_gets_its_own() {
    let dir = tempfile::tempdir().unwrap();
    let (paths, other) = (paths(dir.path()), dir.path().join("other"));
    earlier(&paths.data, &mut at_work(now_ms())).await;
    let mut later = at_work(now_ms());
    later.revision += 1;
    earlier(&other, &mut later).await;
    let copy = paths.data.join(kept_name(1));
    std::fs::copy(Store::path(&other), &copy).unwrap();
    let (theirs, mine) = (std::fs::read(&copy).unwrap(), all_items(&Store::path(&paths.data)).await);

    let factory = open(&paths).await;
    let said = factory.take_upgrade().await.unwrap().unwrap();
    drop(factory);
    assert_eq!(copies(&paths.data), ["factory.format1-2.sqlite3".to_owned(), kept_name(1)]);
    assert_eq!(said, paths.data.join("factory.format1-2.sqlite3"));
    assert_eq!(std::fs::read(&copy).unwrap(), theirs);
    assert_eq!(all_items(&said).await, mine);
}

#[tokio::test]
async fn a_record_that_cannot_be_read_stays_in_format_1() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    earlier(&paths.data, &mut at_work(now_ms())).await;
    let file = Store::path(&paths.data);
    let mut store = Store::connect(&file, false).await.unwrap();
    sqlx::query("UPDATE item SET json = '{}' WHERE kind = 'task' AND id = '6'").execute(&mut store.conn).await.unwrap();
    store.conn.close().await.unwrap();
    let before = all_items(&file).await;
    let error = Factory::open(paths.clone()).await.err().unwrap();
    assert!(error.message.contains("task 6"), "{}", error.message);
    assert_eq!((format_of(&file).await, all_items(&file).await), (1, before));
    assert!(copies(&paths.data).is_empty());
}

#[tokio::test]
async fn a_record_whose_first_change_cannot_be_stored_stays_in_format_1() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let now = now_ms();
    let mut state = project(1, 1);
    (state.limits.spend_usd, state.limits.disk_gb, state.seen_ms) = (None, None, now - HOUR);
    // It starts at once, and then the day's costs are added up: to more than a number can hold.
    task(&mut state, 1, "Refuse late orders", now - HOUR, json!({ "checks": [open_check("k1")] }));
    let line = json!({ "day": "2026-12-01", "task": null, "member": "Lead", "model": null, "usd": 1e305 });
    state.ledger.lines.push(serde_json::from_value(line).unwrap());
    earlier(&paths.data, &mut state).await;
    let file = Store::path(&paths.data);
    let before = all_items(&file).await;
    for _ in 0..2 {
        let said = Factory::open(paths.clone()).await.err().unwrap().message;
        assert!(
            said.starts_with("The factory can't go on, because its record can't be brought up to date ("),
            "{said}"
        );
        assert!(said.contains("This change can't be stored: "), "{said}");
        assert!(said.ends_with("Nothing was changed, and the project's files open as usual."), "{said}");
        assert_eq!((format_of(&file).await, all_items(&file).await), (1, before.clone()));
        assert!(copies(&paths.data).is_empty());
    }

    // With an amount that can be true it goes on.
    let mut store = Store::connect(&file, false).await.unwrap();
    sqlx::query("UPDATE item SET json = replace(json, '1e+305', '3.5') WHERE kind = 'project'")
        .execute(&mut store.conn)
        .await
        .unwrap();
    store.conn.close().await.unwrap();
    let factory = open(&paths).await;
    assert_eq!(state_of_task(&factory, 1).await, TaskState::Building);
    assert_eq!(format_of(&file).await, SCHEMA);
}

async fn state_of_task(factory: &Factory, id: u32) -> TaskState {
    factory.read(move |s| s.tasks[&id].card.state).await.unwrap()
}

#[tokio::test]
async fn without_room_for_the_copy_nothing_changes_and_the_next_try_works() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let mut before = at_work(now_ms());
    earlier(&paths.data, &mut before).await;
    let file = Store::path(&paths.data);
    let old = all_items(&file).await;
    // Nothing can be written where the copy is made.
    let obstacle = paths.data.join(format!("{}.part", kept_name(1)));
    std::fs::create_dir(&obstacle).unwrap();
    for _ in 0..2 {
        let error = Factory::open(paths.clone()).await.err().unwrap();
        assert_eq!(error.kind, ErrorKind::Io);
        let said = &error.message;
        assert!(said.contains(&format!("can't be written in {} (", paths.data.display())), "{said}");
        assert!(said.contains("os error"), "what the system said is in it: {said}");
        assert!(said.ends_with("Nothing was changed, and the project's files open as usual."), "{said}");
        assert_eq!((format_of(&file).await, all_items(&file).await), (1, old.clone()));
    }
    std::fs::remove_dir(&obstacle).unwrap();

    let factory = open(&paths).await;
    let after = state(&factory).await;
    check(&after);
    assert_eq!(after.tasks.len(), before.tasks.len());
    let copy = factory.take_upgrade().await.unwrap().unwrap();
    assert_eq!(all_items(&copy).await, old);
}

#[tokio::test]
async fn a_factory_that_was_turned_off_before_is_offered_and_goes_on() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let before = at_work(now_ms());
    earlier(&paths.data, &mut before.clone()).await;
    std::fs::write(paths.data.join("off"), b"").unwrap();
    assert!(Factory::open(paths.clone()).await.unwrap().is_none());
    let kept = Factory::kept(&paths).await.unwrap().unwrap();
    assert_eq!((kept.title.as_str(), kept.tasks, kept.done, kept.versions), ("orders", 12, 3, 1));
    assert_eq!(format_of(&Store::path(&paths.data)).await, 1, "the offer changes nothing");

    let factory = Factory::turn_on(paths.clone()).await.unwrap();
    assert_eq!(state(&factory).await.tasks.len(), before.tasks.len());
    assert!(factory.take_upgrade().await.unwrap().is_some());
    drop(factory);

    // Its copy goes aside with it: the next factory here has no record from before.
    Factory::turn_off(paths.clone()).await.unwrap();
    Factory::start_over(&paths).await.unwrap();
    assert!(copies(&paths.data).is_empty());
    let aside = std::fs::read_dir(paths.data.join("replaced")).unwrap().next().unwrap().unwrap().path();
    assert_eq!(copies(&aside), [kept_name(1)]);
}

fn all_copies(data: &Path) -> Vec<String> {
    let names = std::fs::read_dir(data).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap());
    let mut names: Vec<String> = names.filter(|n| n.starts_with("factory.format")).collect();
    names.sort();
    names
}

/// Everything that is new says home, whichever version wrote the record.
fn is_at_home(state: &State) {
    assert!(state.repositories.is_empty() && state.network.is_empty());
    assert!(state.connections.is_empty() && state.notices.is_empty() && state.readings.is_empty());
    assert_eq!(state.delegation.knowledge_files, OwnFiles::KeptOut);
    assert!(!state.book.network.from_start, "it may be told once that home leads to others");
    assert!(state.tasks.values().all(|t| t.repository().is_none() && t.workspace.on.is_none()));
    assert!(state.members.iter().all(|m| m.repository.is_none()));
    assert!(state.versions.iter().all(|v| v.repository.is_none()));
    assert!(state.decisions.iter().all(|d| d.repository.is_none()));
    assert_eq!(state.terms(None).branch, state.delegation.branch);
}

#[tokio::test]
async fn a_factory_of_format_2_opens_with_all_of_it_at_home() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let mut before = at_work(now_ms());
    earlier_in(&paths.data, &mut before, 2).await;
    let file = Store::path(&paths.data);
    let old = all_items(&file).await;
    for (kind, new) in NEW_IN_3 {
        let Some((.., item)) = old.iter().find(|(k, ..)| k == kind) else { continue };
        for path in new.iter().filter(|p| !p.contains('.')) {
            assert!(item.get(path).is_none(), "{kind} already has {path}");
        }
    }

    let factory = open(&paths).await;
    let after = state(&factory).await;
    check(&after);
    is_at_home(&after);
    assert_eq!(after.tasks.len(), before.tasks.len());
    assert_eq!((&after.versions, &after.decisions), (&before.versions, &before.decisions));
    // The start that was cut off is still there to be looked up.
    let left = factory.unfinished().await.unwrap();
    assert!(left.iter().any(|e| e.id == "effect-1" && e.interrupted), "{left:?}");
    let shown = factory.snapshot(host()).await.unwrap();
    assert!(shown.repositories.is_empty(), "with home alone nothing new is shown");
    assert_eq!(factory.take_upgrade().await.unwrap(), Some(paths.data.join(kept_name(2))));
    drop(factory);

    assert_eq!(all_copies(&paths.data), [kept_name(2), kept_name(3)]);
    let copy = paths.data.join(kept_name(2));
    assert_eq!((format_of(&copy).await, all_items(&copy).await), (2, old));
    assert_eq!(format_of(&file).await, SCHEMA);
}

#[tokio::test]
async fn from_format_1_every_step_keeps_its_copy_and_the_oldest_is_named() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    earlier(&paths.data, &mut at_work(now_ms())).await;
    let old = all_items(&Store::path(&paths.data)).await;
    let factory = open(&paths).await;
    is_at_home(&state(&factory).await);
    assert_eq!(factory.take_upgrade().await.unwrap(), Some(paths.data.join(kept_name(1))));
    drop(factory);
    assert_eq!(all_copies(&paths.data), [kept_name(1), kept_name(2), kept_name(3)]);
    for format in [1, 2, 3] {
        let copy = paths.data.join(kept_name(format));
        assert_eq!((format_of(&copy).await, all_items(&copy).await), (format, old.clone()));
    }
}

/// Where the second step of an upgrade can be cut off.
#[derive(Clone, Copy, Debug)]
enum Second {
    HalfACopy,
    Copied,
    NewFormat,
}

#[tokio::test]
async fn the_step_to_format_3_can_be_cut_off_anywhere() {
    for first in [1, 2] {
        for stop in [Second::HalfACopy, Second::Copied, Second::NewFormat] {
            let at = format!("from {first}, {stop:?}");
            let dir = tempfile::tempdir().unwrap();
            let paths = paths(dir.path());
            let mut before = at_work(now_ms());
            earlier_in(&paths.data, &mut before, first).await;
            let file = Store::path(&paths.data);
            let old = all_items(&file).await;
            let mut store = Store::open(&paths.data).await.unwrap().unwrap();
            if first == 1 {
                // The first step ended, as [`Store::migrate`] ends it.
                store.keep(1, true).await.unwrap();
                sqlx::query("PRAGMA user_version = 2").execute(&mut store.conn).await.unwrap();
                sqlx::query("INSERT INTO meta (key, value) VALUES ('upgraded', ?)")
                    .bind(kept_name(1))
                    .execute(&mut store.conn)
                    .await
                    .unwrap();
            }
            match stop {
                Second::HalfACopy => {
                    std::fs::write(paths.data.join(format!("{}.part", kept_name(2))), b"SQLite fo").unwrap();
                }
                Second::Copied => drop(store.keep(2, first == 2).await.unwrap()),
                Second::NewFormat => store.migrate().await.unwrap(),
            }
            store.conn.close().await.unwrap();

            let factory = open(&paths).await;
            let after = state(&factory).await;
            check(&after);
            is_at_home(&after);
            assert_eq!(after.tasks.len(), before.tasks.len(), "{at}");
            let named = factory.take_upgrade().await.unwrap();
            assert_eq!(named, Some(paths.data.join(kept_name(first))), "{at}");
            drop(factory);
            let kept: Vec<String> = (first..SCHEMA).map(kept_name).collect();
            assert_eq!(all_copies(&paths.data), kept, "{at}");
            assert_eq!(format_of(&file).await, SCHEMA, "{at}");
            let copy = paths.data.join(kept_name(2));
            assert_eq!((format_of(&copy).await, all_items(&copy).await), (2, old), "{at}");
        }
    }
}

#[tokio::test]
async fn a_record_of_format_2_that_cannot_be_read_or_copied_stays_in_it() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    earlier_in(&paths.data, &mut at_work(now_ms()), 2).await;
    let file = Store::path(&paths.data);
    let old = all_items(&file).await;
    let obstacle = paths.data.join(format!("{}.part", kept_name(2)));
    std::fs::create_dir(&obstacle).unwrap();
    let error = Factory::open(paths.clone()).await.err().unwrap();
    assert_eq!(error.kind, ErrorKind::Io);
    assert!(error.message.contains("Nothing was changed"), "{}", error.message);
    assert_eq!((format_of(&file).await, all_items(&file).await), (2, old));
    std::fs::remove_dir(&obstacle).unwrap();

    let mut store = Store::connect(&file, false).await.unwrap();
    sqlx::query("UPDATE item SET json = '{}' WHERE kind = 'task' AND id = '6'").execute(&mut store.conn).await.unwrap();
    store.conn.close().await.unwrap();
    assert!(Factory::open(paths.clone()).await.is_err());
    assert_eq!(format_of(&file).await, 2);
    assert!(all_copies(&paths.data).is_empty());
}

#[tokio::test]
async fn a_repository_and_its_task_are_stored_and_read_back() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    let mut before = at_work(now_ms());
    earlier_in(&paths.data, &mut before, 2).await;
    let factory = open(&paths).await;
    let payments = crate::repositories::tests::payments(&before);
    let kept = payments.clone();
    factory
        .record(move |c| {
            c.state.repositories.push(kept);
            c.state.tasks.get_mut(&1).unwrap().card.repository = Some("payments".into());
            Ok(())
        })
        .await
        .unwrap();
    factory.close().await.unwrap();
    drop(factory);
    let after = state(&open(&paths).await).await;
    assert_eq!((after.repositories, after.tasks[&1].repository()), (vec![payments], Some("payments")));
}

// ---------------------------------------------------------------------------------------------
// The design of format 3

/// A drawing as the files have it already, one they put in another form, one that they can't take, and a
/// whole document.
const TIDY: &str = "<section>Menu</section>\n";
const LOOSE: &str = "<div   class=' a  b '><p>Tips</p></div>";
const REFUSED: &str = "<div><script>run()</script></div>";
const WHOLE: &str =
    "<!doctype html><html><head><style>p { color: teal; }</style></head><body><p>Home</p></body></html>";

fn old_frame(id: &str, page: &str, html: &str, over: Value) -> (&'static str, Value) {
    let mut frame = json!({
        "id": id, "page": page, "title": "Narrow", "note": "Drawing now", "x": 40.0, "y": 0.0, "width": 375.0,
        "height": 600.0, "html": html, "holder": null, "option": null, "entry": null, "revision": 3,
    });
    merge(&mut frame, over);
    ("designFrame", frame)
}

fn old_note(author: &str, text: &str, at: f64) -> Value {
    json!({
        "id": "dm-1", "task": 5, "kind": "text", "author": author, "text": text, "atMs": at, "editedMs": null,
        "earlier": [], "replyTo": null, "round": null, "candidate": null, "proof": [], "grant": null,
        "decision": null, "change": null, "links": [], "about": null, "deliveries": [],
    })
}

/// The rows of a design as the version before wrote them.
fn old_design(at: f64) -> Vec<(&'static str, Value)> {
    let version = |number: u32, content: &str| json!({ "number": number, "atMs": at, "by": "Designer", "note": "First", "digest": ide_design::digest(content) });
    let entry = |id: &str, over: Value| {
        let mut entry = json!({
            "id": id, "kind": "screen", "name": "Menu", "state": "inUse", "version": 1, "value": null, "frame": null,
            "uses": [], "width": 375, "comments": 1, "versions": [], "path": null,
        });
        merge(&mut entry, over);
        ("designEntry", entry)
    };
    vec![
        (
            "designPage",
            json!({
                "id": "page-1a2b3c4d5e6f", "title": "Two languages", "task": 5, "inUse": true,
                "choice": {
                    "question": "Which one?", "state": "chosen", "chosen": "B", "by": "You", "mix": null, "atMs": at,
                    "options": [
                        { "letter": "A", "title": "Tabs", "tradeoff": "Short", "pick": false },
                        { "letter": "B", "title": "A switch", "tradeoff": "Clear", "pick": true },
                    ],
                },
                "built": { "candidate": "A", "picture": "d1", "checked": "At 393 px", "differences": ["The button is grey"],
                    "by": "Tester-1", "atMs": at, "accepted": false },
            }),
        ),
        (
            "designPage",
            json!({ "id": "page-first", "title": "Everything", "task": null, "inUse": true, "choice": null }),
        ),
        old_frame("frame-a", "page-1a2b3c4d5e6f", TIDY, json!({ "title": "Tabs", "option": "A", "holder": "You" })),
        old_frame(
            "frame-b",
            "page-1a2b3c4d5e6f",
            LOOSE,
            json!({ "title": "Switch", "option": "B", "entry": "design-1" }),
        ),
        old_frame("frame-c", "page-1a2b3c4d5e6f", REFUSED, json!({ "title": "Switch" })),
        old_frame("frame-d", "page-first", WHOLE, json!({ "title": "Home" })),
        entry(
            "design-1",
            json!({ "frame": "frame-b", "version": 2, "uses": ["read-1"],
            "versions": [version(1, "an earlier one"), version(2, LOOSE)] }),
        ),
        entry(
            "read-1",
            json!({ "kind": "colour", "name": "Teal", "value": "#0a7", "versions": [version(1, "#0a7")],
            "path": "src/tokens.css" }),
        ),
        entry("design-2", json!({ "name": "Booking", "version": 0, "path": "design/booking.html" })),
        (
            "designComment",
            json!({
                "id": "comment-1", "page": "page-1a2b3c4d5e6f", "frame": "frame-b", "number": 1, "x": 0.5, "y": 0.25,
                "state": "drawing", "messages": [old_note("You", "Bigger", at), old_note("Designer", "On it", at + 5000.0)],
            }),
        ),
        (
            "designComment",
            json!({
                "id": "comment-2", "page": "book", "frame": "read-1", "number": 1, "x": 0.5, "y": 0.5, "state": "open",
                "messages": [old_note("You", "Too pale", at)],
            }),
        ),
    ]
}

/// A factory of `format` that has a design.
async fn with_design(data: &Path, format: i64) -> State {
    let mut before = at_work(now_ms());
    earlier_in(data, &mut before, format).await;
    let at = 1_780_489_600_250.0;
    let mut store = Store::connect(&Store::path(data), false).await.unwrap();
    for (i, (kind, row)) in old_design(at).iter().enumerate() {
        sqlx::query("INSERT INTO item (kind, id, position, json) VALUES (?, ?, ?, ?)")
            .bind(*kind)
            .bind(row["id"].as_str().unwrap())
            .bind(i as i64)
            .bind(row.to_string())
            .execute(&mut store.conn)
            .await
            .unwrap();
    }
    let line = |text: &str, at: f64| json!({ "text": text, "task": 5, "message": null, "atMs": at });
    let book = json!({
        "revision": 9, "entries": [], "pages": [], "frames": [], "comments": [], "savedMs": at,
        "present": [{ "member": "You", "page": "page-first", "frame": "frame-d", "x": 1.0, "y": 2.0 }],
        "history": [line("You chose B", at + 1.0), line("Designer drew Narrow", at)],
    });
    sqlx::query("UPDATE item SET json = json_set(json, '$.design', json(?)) WHERE kind = 'project'")
        .bind(book.to_string())
        .execute(&mut store.conn)
        .await
        .unwrap();
    store.conn.close().await.unwrap();
    before
}

/// Everything of [`old_design`] is there, in the shape of today.
fn has_the_design(state: &State) {
    let (book, local) = (&state.design, &state.design_local);
    let page = book.pages.iter().find(|p| p.id == "two-languages").unwrap();
    assert_eq!((page.title.as_str(), page.own_styles, page.shelf), ("Two languages", true, DesignShelf::Next));
    let choice = page.choice.as_ref().unwrap();
    assert_eq!((choice.chosen.as_deref(), choice.options.len()), (Some("B"), 2));
    assert_eq!(crate::design::own_task(state, page), Some(5));
    assert_eq!(page.task.as_ref().unwrap().title, "Menu in two languages");
    let built = &local.built[&page.id];
    assert_eq!(
        (built.differences.as_slice(), built.picture.as_deref()),
        (&["The button is grey".to_owned()][..], Some("d1"))
    );
    assert!(book.pages.iter().any(|p| p.id == "everything" && p.title == "Everything"));

    let frame = |id: &str| book.frames.iter().find(|f| f.id == id).unwrap_or_else(|| panic!("{id} is lost"));
    let b = frame("two-languages/switch");
    assert_eq!((b.option.as_deref(), b.entry.as_deref(), b.x, b.width), (Some("B"), Some("design-1"), 40.0, 375.0));
    assert_eq!((b.states.len(), b.states[0].id.as_str(), b.states[0].title.as_str()), (1, "usual", "Usual"));
    assert_eq!(frame("two-languages/tabs").holder.as_deref(), Some("You"));
    frame("two-languages/switch-2");
    frame("everything/home");
    assert_eq!(book.frames.len(), 4);

    let entry = |id: &str| book.entries.iter().find(|e| e.id == id).unwrap_or_else(|| panic!("{id} is lost"));
    let first = entry("design-1");
    assert_eq!((first.frame.as_deref(), first.uses.as_slice()), (Some(b.id.as_str()), &["read-1".to_owned()][..]));
    assert_eq!(first.versions.len(), 2);
    assert_eq!(Some(&first.versions[1].digest), b.states[0].digest.as_ref(), "it shows what it showed");
    assert_eq!(entry("read-1").value.as_deref(), Some("#0a7"));
    assert_eq!(crate::design::unread(state), [("design-2".to_owned(), "design/booking.html".to_owned())]);

    assert_eq!(b.caption.as_deref(), Some("Drawing now"));
    let comment = |old: &str| {
        let id = format!("c-{}", &ide_design::digest(old)[..8]);
        book.comments.iter().find(|c| c.id == id).unwrap_or_else(|| panic!("{old} is lost"))
    };
    let c = comment("comment-1");
    assert_eq!((c.frame.as_ref(), c.state, c.y), (Some(&b.id), CommentState::Drawing, 0.25));
    let said: Vec<_> = c.messages.iter().map(|m| (m.by.as_str(), m.text.as_str(), m.at_ms)).collect();
    assert_eq!(said, [("You", "Bigger", 1_780_489_600_000.0), ("Designer", "On it", 1_780_489_605_000.0)]);
    let c = comment("comment-2");
    assert_eq!((c.page.as_str(), c.frame.as_deref()), ("book", Some("read-1")));
    let lines: Vec<&str> = book.history.iter().take(2).map(|l| l.text.as_str()).collect();
    assert_eq!(lines, ["Designer drew Narrow", "You chose B"], "the newest last");
}

/// The drawing each frame shows, and the one it had.
fn has_the_drawings(data: &Path, state: &State) {
    let drawings = Drawings::new(data);
    for (frame, html) in [("/tabs", TIDY), ("/switch", LOOSE), ("/switch-2", REFUSED), ("/home", WHOLE)] {
        let f = state.design.frames.iter().find(|f| f.id.ends_with(frame)).unwrap();
        let shown = f.states[0].digest.clone().unwrap();
        let now = drawings.get(&shown).unwrap_or_else(|| panic!("{frame} has no drawing"));
        assert_eq!(f.states[0].bytes as usize, now.len(), "{frame}");
        let was = crate::design::versions(state, &format!("{}/usual", f.id));
        assert_eq!(was.len(), 1, "{frame}");
        assert_eq!(drawings.get(&was[0].digest).as_deref(), Some(html), "{frame}: not a letter is lost");
        for word in ["Menu", "Tips", "Home"].iter().filter(|w| html.contains(*w)) {
            assert!(now.contains(word), "{frame}: {now}");
        }
    }
}

#[tokio::test]
async fn a_design_from_before_opens_with_all_of_it_and_its_drawings_are_files() {
    for format in [1, 2, 3] {
        let dir = tempfile::tempdir().unwrap();
        let paths = paths(dir.path());
        let before = with_design(&paths.data, format).await;
        let file = Store::path(&paths.data);
        let old = all_items(&file).await;

        // Who only looks sees the same book and writes nothing.
        let looked = Store::look(&paths.data).await.unwrap().unwrap();
        has_the_design(&looked);
        assert!(!paths.data.join("drawings").exists());

        let factory = open(&paths).await;
        let after = state(&factory).await;
        check(&after);
        has_the_design(&after);
        has_the_drawings(&paths.data, &after);
        assert_eq!((&after.design_local, &after.design.frames), (&looked.design_local, &looked.design.frames));
        assert_eq!(after.tasks.len(), before.tasks.len());
        assert_eq!(factory.take_upgrade().await.unwrap(), Some(paths.data.join(kept_name(format))));
        factory.close().await.unwrap();
        drop(factory);

        // No drawing is in the record any more, and the copy has every row as it was.
        for (kind, id, item) in all_items(&file).await {
            assert!(!item.to_string().contains("<section>") && item.get("html").is_none(), "{kind} {id}");
        }
        let copy = paths.data.join(kept_name(3));
        assert_eq!((format_of(&copy).await, all_items(&copy).await), (3, old));

        // The next start reads what this one wrote, and clears none of its drawings.
        let factory = open(&paths).await;
        let again = state(&factory).await;
        has_the_design(&again);
        has_the_drawings(&paths.data, &again);
        assert_eq!((&again.design_local, &again.design.entries), (&after.design_local, &after.design.entries));
    }
}

#[tokio::test]
async fn the_step_to_format_4_can_be_cut_off_anywhere() {
    for stop in ["half a copy", "copied", "drawings stored", "new format"] {
        let dir = tempfile::tempdir().unwrap();
        let paths = paths(dir.path());
        with_design(&paths.data, 3).await;
        let file = Store::path(&paths.data);
        let old = all_items(&file).await;
        let mut store = Store::open(&paths.data).await.unwrap().unwrap();
        match stop {
            "half a copy" => {
                std::fs::write(paths.data.join(format!("{}.part", kept_name(3))), b"SQLite fo").unwrap();
            }
            "copied" => drop(store.keep(3, true).await.unwrap()),
            "drawings stored" => {
                store.keep(3, true).await.unwrap();
                store.design_rows().await.unwrap();
            }
            _ => store.migrate().await.unwrap(),
        }
        store.conn.close().await.unwrap();
        assert_eq!(format_of(&file).await, if stop == "new format" { 4 } else { 3 }, "{stop}");

        let factory = open(&paths).await;
        let after = state(&factory).await;
        has_the_design(&after);
        has_the_drawings(&paths.data, &after);
        drop(factory);
        assert_eq!(all_copies(&paths.data), [kept_name(3)], "{stop}");
        assert_eq!(all_items(&paths.data.join(kept_name(3))).await, old, "{stop}");
    }
}

#[tokio::test]
async fn a_design_whose_drawings_cannot_be_stored_stays_in_format_3() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    with_design(&paths.data, 3).await;
    let file = Store::path(&paths.data);
    let old = all_items(&file).await;
    std::fs::write(paths.data.join("drawings"), b"in the way").unwrap();
    assert!(Factory::open(paths.clone()).await.is_err());
    assert_eq!((format_of(&file).await, all_items(&file).await), (3, old));
    std::fs::remove_file(paths.data.join("drawings")).unwrap();
    let after = state(&open(&paths).await).await;
    has_the_design(&after);
    has_the_drawings(&paths.data, &after);
}

#[tokio::test]
async fn earlier_drawings_are_rows_of_their_own_and_go_with_their_last_version() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    with_design(&paths.data, 3).await;
    let factory = open(&paths).await;
    let digest = factory.drawings().put("<p>An earlier one</p>\n").unwrap();
    let named = digest.clone();
    factory
        .record(move |c| {
            crate::design::drew(c, "menu/list/usual", Some(&named));
            Ok(())
        })
        .await
        .unwrap();
    let rows = |all: &[(String, String, Value)]| -> Vec<String> {
        all.iter().filter(|(kind, ..)| kind == DESIGN_VERSIONS).map(|(_, id, _)| id.clone()).collect()
    };
    let file = Store::path(&paths.data);
    assert!(rows(&all_items(&file).await).contains(&"menu/list/usual".to_owned()));
    let unnamed = factory.drawings().put("<p>Nobody names it</p>\n").unwrap();
    factory.close().await.unwrap();
    drop(factory);

    let factory = open(&paths).await;
    assert_eq!(crate::design::versions(&state(&factory).await, "menu/list/usual")[0].digest, digest);
    assert!(factory.drawings().get(&digest).is_some());
    assert!(factory.drawings().get(&unnamed).is_none(), "it is cleared at the start");
    factory
        .record(|c| {
            c.state.design_local.versions.remove("menu/list/usual");
            Ok(())
        })
        .await
        .unwrap();
    assert!(!rows(&all_items(&file).await).contains(&"menu/list/usual".to_owned()));
}

#[tokio::test]
async fn starting_over_puts_the_drawings_aside_with_the_record() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    with_design(&paths.data, 3).await;
    drop(open(&paths).await);
    std::fs::write(paths.data.join(crate::DESIGN_FILES), b"{}").unwrap();
    std::fs::write(paths.data.join("off"), b"").unwrap();
    Factory::start_over(&paths).await.unwrap();
    let aside = std::fs::read_dir(paths.data.join("replaced")).unwrap().next().unwrap().unwrap().path();
    for name in ["drawings", crate::DESIGN_FILES] {
        assert!(!paths.data.join(name).exists() && aside.join(name).exists(), "{name}");
    }
}

#[tokio::test]
async fn a_design_that_the_project_has_in_files_of_that_time_is_one_book_with_the_record() {
    let dir = tempfile::tempdir().unwrap();
    let paths = paths(dir.path());
    with_design(&paths.data, 3).await;
    // The same book as the version before wrote it to the project.
    let folder = paths.root.join(ide_design::FOLDER);
    std::fs::create_dir_all(folder.join("frames")).unwrap();
    let mut book = json!({ "entries": [], "pages": [], "frames": [], "comments": [] });
    for (kind, mut row) in old_design(1_780_489_600_250.0) {
        if kind == "designEntry" && row["version"] == json!(0) {
            continue;
        }
        if kind == "designFrame" {
            let file = folder.join(format!("frames/{}.html", row["id"].as_str().unwrap()));
            std::fs::write(file, row["html"].as_str().unwrap()).unwrap();
            strip(&mut row, "html");
        }
        let list = match kind {
            "designEntry" => "entries",
            "designPage" => "pages",
            "designFrame" => "frames",
            _ => "comments",
        };
        book[list].as_array_mut().unwrap().push(row);
    }
    std::fs::write(folder.join("book.json"), json!({ "format": 1, "book": book }).to_string()).unwrap();
    let read = ide_design::old::bring(&paths.root).unwrap().unwrap();

    let factory = open(&paths).await;
    let made = factory.record(move |c| Ok(crate::design::join_files(c, read))).await.unwrap();
    assert_eq!(made, Vec::<String>::new(), "nothing is there twice");
    let after = state(&factory).await;
    assert_eq!((after.design.pages.len(), after.design.frames.len(), after.design.comments.len()), (2, 4, 2));
    let page = after.design.pages.iter().find(|p| p.id == "two-languages").unwrap();
    assert_eq!(crate::design::own_task(&after, page), Some(5), "the files had no word of it");
    let switch = crate::design::versions(&after, "two-languages/switch/usual");
    assert_eq!(factory.drawings().get(&switch[0].digest).as_deref(), Some(LOOSE));
}
