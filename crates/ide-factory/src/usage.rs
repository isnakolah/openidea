//! What the work on a task used: tokens, calls and time of each session, turn by turn, what was
//! loaded for it, and what it took of this computer.
//!
//! The host reads a session when a turn ends, and now and then while one runs, and hands what it
//! read to [`note`]. A turn that ended keeps its numbers: later readings only add to them. What an
//! agent did not report stays unknown and is never filled in with a zero.

use crate::change::Change;
use crate::limits::{self, SpendReport};
use crate::model::*;
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

/// Single calls kept per task, the newest; the totals by tool are kept for all of them.
const CALLS: usize = 300;
/// Changes of the measured use below these are not worth a write.
const CORES_STEP: f64 = 0.2;
const GB_STEP: f64 = 0.1;

/// A session as the host read it.
#[derive(Clone, Debug, PartialEq)]
pub struct SessionNote {
    pub session: String,
    pub member: String,
    pub role: Role,
    pub provider: String,
    pub model: Option<String>,
    /// The task of its seat. The Lead has none: its turns count for the task they were about.
    pub task: Option<u32>,
    pub turns: Vec<NotedTurn>,
    pub context: Option<ContextUse>,
    /// `None` when it could not be read now.
    pub loaded: Option<Vec<LoadedUse>>,
}

/// `turn`: its `state`, `again` and `cost_usd` are worked out here.
#[derive(Clone, Debug, PartialEq)]
pub struct NotedTurn {
    pub turn: TurnUse,
    /// The messages that started it.
    pub deliveries: Vec<String>,
}

/// What a turn that ended about `at_ms` cost.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Paid {
    pub usd: f64,
    pub at_ms: f64,
}

/// Counts the cost of a turn that ended ([`limits::spent`]) and says how much it was; `None` when
/// none was reported.
pub fn settled(change: &mut Change<'_>, report: SpendReport) -> Option<Paid> {
    fn total(state: &State) -> f64 {
        state.ledger.lines.iter().map(|l| l.usd).sum()
    }
    let (known, before) = (report.total_usd.is_some(), total(change.state));
    limits::spent(change, report);
    let usd = ((total(change.state) - before) * 10_000.0).round() / 10_000.0;
    known.then_some(Paid { usd: usd.max(0.0), at_ms: change.now_ms })
}

/// Takes in what the host read of a session.
pub fn note(change: &mut Change<'_>, note: &SessionNote, paid: Option<Paid>) {
    let mut by_task: BTreeMap<u32, Vec<&TurnUse>> = BTreeMap::new();
    for noted in &note.turns {
        if let Some(task) = note.task.or_else(|| about(change.state, &noted.deliveries)) {
            by_task.entry(task).or_default().push(&noted.turn);
        }
    }
    // The turn the cost belongs to is the one that ended closest to when it was reported.
    let paid_turn = paid.and_then(|paid| {
        let ended = note.turns.iter().filter_map(|n| Some((n.turn.started_ms, n.turn.ended_ms?)));
        let nearest = ended.min_by(|a, b| (a.1 - paid.at_ms).abs().total_cmp(&(b.1 - paid.at_ms).abs()));
        nearest.map(|(started, _)| (started, paid.usd))
    });
    for (id, turns) in by_task {
        let Some(task) = change.state.tasks.get_mut(&id) else { continue };
        let mut uses = task.uses.clone();
        let at = uses.iter().position(|s| s.session == note.session).unwrap_or_else(|| {
            uses.push(SessionUse {
                session: note.session.clone(),
                member: note.member.clone(),
                role: note.role,
                provider: note.provider.clone(),
                model: None,
                turns: Vec::new(),
                context: None,
                loaded: Vec::new(),
            });
            uses.len() - 1
        });
        let session = &mut uses[at];
        session.model = note.model.clone().or(session.model.take());
        // A reading that only tells how full it is doesn't replace one that tells with what.
        let tells = |c: &ContextUse| !c.parts.is_empty();
        if note.context.as_ref().is_some_and(|c| tells(c) || !session.context.as_ref().is_some_and(tells)) {
            session.context.clone_from(&note.context);
        }
        if let Some(loaded) = &note.loaded {
            session.loaded.clone_from(loaded);
        }
        for turn in turns {
            upsert(session, turn, task);
            if let Some((_, usd)) = paid_turn.filter(|(started, _)| *started == turn.started_ms)
                && let Some(known) = session.turns.iter_mut().find(|t| t.started_ms == turn.started_ms)
            {
                *known.cost_usd.get_or_insert(0.0) += usd;
            }
        }
        trim(&mut uses);
        if uses != task.uses {
            task.uses = uses;
            change.touch(id);
        }
    }
}

/// The one task the messages were about; none when they were about several, or about none.
fn about(state: &State, deliveries: &[String]) -> Option<u32> {
    let mut tasks = deliveries.iter().map(|id| {
        let message = state.messages.iter().rev().find(|m| m.deliveries.iter().any(|d| d.id == *id));
        message.and_then(|m| m.task)
    });
    let first = tasks.next()??;
    tasks.all(|t| t == Some(first)).then_some(first)
}

fn upsert(session: &mut SessionUse, turn: &TurnUse, task: &TaskRecord) {
    let calls = |t: &TurnUse| t.tools.iter().map(|u| u.calls).sum::<u32>();
    let Some(known) = session.turns.iter_mut().find(|t| t.started_ms == turn.started_ms) else {
        let state = phase(session.role, task.card.state);
        let again = came_back(task, turn.started_ms) && matches!(state, TaskState::Building | TaskState::Testing);
        session.turns.push(TurnUse { state, again, cost_usd: None, ..turn.clone() });
        return;
    };
    let settled = known.ended_ms.is_some() && (known.tokens.is_some() || turn.tokens.is_none());
    // Time alone passes in every reading of a running turn: the clients add it themselves.
    let same = known.ended_ms.is_none() && turn.ended_ms.is_none() && calls(known) == calls(turn);
    if !settled && !same {
        *known = TurnUse { state: known.state, again: known.again, cost_usd: known.cost_usd, ..turn.clone() };
    }
}

/// Whether it had been sent back by then: by a Tester or the merge, or by the person as a new round.
fn came_back(task: &TaskRecord, by_ms: f64) -> bool {
    let asked = task.rounds.iter().filter(|r| r.asked_ms <= by_ms).count();
    let moves = task.moves.iter().filter(|m| m.at_ms <= by_ms).map(|m| m.state);
    let mut seen = moves.skip_while(|s| !matches!(s, TaskState::Testing | TaskState::Review));
    asked > 1 || seen.any(|s| s == TaskState::Building)
}

/// Where the task is while somebody with this role works. Not the card's own state for those who
/// move it: a handover moves the card before the turn that made it has ended.
fn phase(role: Role, card: TaskState) -> TaskState {
    match role {
        // The Committer works inside the Builder's hand-over.
        Role::Builder | Role::Committer => TaskState::Building,
        Role::Tester => TaskState::Testing,
        Role::Reviewer => TaskState::Review,
        _ => card,
    }
}

/// Leaves out the oldest single calls when there are too many.
fn trim(uses: &mut [SessionUse]) {
    let all: usize = uses.iter().flat_map(|s| &s.turns).map(|t| t.calls.len()).sum();
    let mut over = all.saturating_sub(CALLS);
    let mut turns: Vec<&mut TurnUse> = uses.iter_mut().flat_map(|s| &mut s.turns).collect();
    turns.sort_by(|a, b| a.started_ms.total_cmp(&b.started_ms));
    for turn in turns {
        let n = over.min(turn.calls.len());
        turn.calls.drain(..n);
        turn.left_out += n as u32;
        over -= n;
    }
}

/// Takes in what the processes of each task take now, as (cores, GB of memory); a task that is not
/// named has none. The disk is what the ledger measured last.
pub fn measured(change: &mut Change<'_>, looks: &BTreeMap<u32, (f64, f64)>) {
    let mut moved = Vec::new();
    for (id, task) in &mut change.state.tasks {
        let disk = change.state.ledger.worktree_gb.get(id).copied();
        let look = looks.get(id).copied();
        if task.machine.is_none() && look.is_none() && disk.is_none() {
            continue;
        }
        let (cores, memory) = look.unwrap_or_default();
        let before = task.machine.clone();
        let was = before.clone().unwrap_or(TaskMachine {
            cores: 0.0,
            cores_peak: 0.0,
            memory_gb: 0.0,
            memory_peak_gb: 0.0,
            disk_gb: 0.0,
            disk_peak_gb: 0.0,
        });
        // The first and the last look count, however small: nothing running is not "almost nothing".
        let step = |was: f64, now: f64, step: f64| {
            let now = (now * 100.0).round() / 100.0;
            if (now - was).abs() >= step || (now == 0.0) != (was == 0.0) { now } else { was }
        };
        let disk = disk.unwrap_or(0.0);
        let mut now = TaskMachine {
            cores: step(was.cores, cores, CORES_STEP),
            cores_peak: step(was.cores_peak, was.cores_peak.max(cores), CORES_STEP),
            memory_gb: step(was.memory_gb, memory, GB_STEP),
            memory_peak_gb: step(was.memory_peak_gb, was.memory_peak_gb.max(memory), GB_STEP),
            disk_gb: step(was.disk_gb, disk, GB_STEP),
            disk_peak_gb: step(was.disk_peak_gb, was.disk_peak_gb.max(disk), GB_STEP),
        };
        now.cores_peak = now.cores_peak.max(now.cores);
        now.memory_peak_gb = now.memory_peak_gb.max(now.memory_gb);
        now.disk_peak_gb = now.disk_peak_gb.max(now.disk_gb);
        if before.as_ref() != Some(&now) {
            task.machine = Some(now);
            moved.push(*id);
        }
    }
    for id in moved {
        change.touch(id);
    }
}

/// Which MCP servers the agents of a task work without. The host tells its sessions.
pub fn set_servers(change: &mut Change<'_>, task: u32, off: Vec<String>) -> IdeResult<()> {
    let record =
        change.state.tasks.get_mut(&task).ok_or_else(|| IdeError::not_found(format!("There is no task #{task}")))?;
    let off: BTreeSet<String> = off.iter().map(|s| s.trim()).filter(|s| !s.is_empty()).map(str::to_owned).collect();
    let loaded = || record.uses.iter().flat_map(|s| &s.loaded).filter(|l| l.kind == LoadedKind::Server);
    for name in &off {
        if loaded().any(|l| l.builtin && l.name == *name) {
            return Err(IdeError::invalid(format!("{name} carries the board's own tools, so it stays on.")));
        }
        if !record.servers_off.contains(name) && !loaded().any(|l| l.name == *name) {
            return Err(IdeError::invalid(format!("{name} is not loaded for the agents of #{task}.")));
        }
    }
    if record.servers_off != off {
        record.servers_off = off;
        change.touch(task);
    }
    change.task = Some(task);
    Ok(())
}

/// What the clients see; `None` before anything was recorded.
pub fn of(state: &State, id: u32) -> Option<TaskUse> {
    let task = state.tasks.get(&id)?;
    if task.uses.is_empty() && task.machine.is_none() && task.servers_off.is_empty() {
        return None;
    }
    let ended = || task.uses.iter().flat_map(|s| &s.turns).filter(|t| t.ended_ms.is_some());
    let turns = ended().filter_map(|t| t.cost_usd).reduce(|a, b| a + b);
    let cost = limits::cost_of(state, id);
    Some(TaskUse {
        sessions: task.uses.clone(),
        machine: task.machine.clone(),
        servers_off: task.servers_off.iter().cloned().collect(),
        started_ms: task.started_ms,
        done_ms: task.done_ms,
        // The ledger lacks what the Lead spent on it, the turns what was spent before they were kept.
        cost_usd: cost.usd.into_iter().chain(turns).reduce(f64::max),
        at_least: cost.at_least || ended().any(|t| t.cost_usd.is_none()),
    })
}

// ---------------------------------------------------------------------------------------------
// The trace

/// The task's sessions as one OpenTelemetry trace in the JSON of OTLP: the task, in it each
/// session, in that its turns and in them the calls. Names and numbers only, nothing that was said.
pub fn trace(task: &TaskRecord, now_ms: f64) -> IdeResult<String> {
    let turns = || task.uses.iter().flat_map(|s| &s.turns);
    let end = |t: &TurnUse| t.ended_ms.unwrap_or(now_ms).max(t.started_ms);
    let (Some(from), Some(to)) = (turns().map(|t| t.started_ms).reduce(f64::min), turns().map(end).reduce(f64::max))
    else {
        return Err(IdeError::invalid(format!("Nothing is recorded of the work on #{} yet.", task.card.id)));
    };
    // The same record always gives the same ids, so a trace that is imported twice stays one.
    let seed = format!("{}:{}", task.card.id, task.created_ms);
    let trace = hex(&seed, 32);
    let root = hex(&format!("{seed}:task"), 16);
    let span = |id: &str, parent: Option<&str>, name: String, kind: u8, from: f64, to: f64, more: Vec<Value>| {
        let mut span = json!({
            "traceId": trace, "spanId": id, "name": name, "kind": kind,
            "startTimeUnixNano": nanos(from), "endTimeUnixNano": nanos(to.max(from)),
            "attributes": more, "status": { "code": 1 },
        });
        if let Some(parent) = parent {
            span["parentSpanId"] = json!(parent);
        }
        span
    };
    let mut spans = vec![span(
        &root,
        None,
        format!("Task #{}", task.card.id),
        1,
        from,
        to,
        vec![number("openidea.task.id", f64::from(task.card.id))],
    )];
    for session in task.uses.iter().filter(|s| !s.turns.is_empty()) {
        let at = hex(&format!("{seed}:{}", session.session), 16);
        let who = |operation: &str| {
            let mut who = vec![
                text("gen_ai.operation.name", operation),
                text("gen_ai.system", &session.provider),
                text("gen_ai.agent.id", &session.session),
                text("gen_ai.agent.name", &session.member),
            ];
            who.extend(session.model.as_deref().map(|m| text("gen_ai.request.model", m)));
            who
        };
        let first = session.turns.iter().map(|t| t.started_ms).fold(f64::INFINITY, f64::min);
        let last = session.turns.iter().map(end).fold(0.0, f64::max);
        let name = format!("invoke_agent {}", session.member);
        spans.push(span(&at, Some(&root), name, 1, first, last, who("invoke_agent")));
        for turn in &session.turns {
            let here = hex(&format!("{seed}:{}:{}", session.session, turn.started_ms), 16);
            let mut more = who("chat");
            more.push(number("openidea.turn.index", f64::from(turn.number)));
            if let Some(tokens) = &turn.tokens {
                more.push(number("gen_ai.usage.input_tokens", f64::from(tokens.fresh) + f64::from(tokens.cached)));
                more.push(number("gen_ai.usage.cache_read.input_tokens", f64::from(tokens.cached)));
                more.push(number("gen_ai.usage.output_tokens", f64::from(tokens.output)));
            }
            if let Some(usd) = turn.cost_usd {
                more.push(json!({ "key": "openidea.cost.usd", "value": { "doubleValue": usd } }));
            }
            let name = match &session.model {
                Some(model) => format!("chat {model}"),
                None => "chat".to_owned(),
            };
            spans.push(span(&here, Some(&at), name, 3, turn.started_ms, end(turn), more));
            for (i, call) in turn.calls.iter().enumerate() {
                let id = hex(&format!("{seed}:{}:{}:{}:{i}", session.session, turn.started_ms, call.at_ms), 16);
                let mut more = vec![
                    text("gen_ai.operation.name", "execute_tool"),
                    text("gen_ai.tool.name", &call.name),
                    number("openidea.turn.index", f64::from(turn.number)),
                    number("openidea.permission.wait_ms", call.wait_ms),
                ];
                more.extend(call.server.as_deref().map(|s| text("openidea.mcp.server", s)));
                let name = format!("execute_tool {}", call.name);
                let mut made = span(&id, Some(&here), name, 1, call.at_ms, call.at_ms + call.ms, more);
                if call.failed {
                    made["status"] = json!({ "code": 2 });
                }
                spans.push(made);
            }
        }
    }
    let trace = json!({ "resourceSpans": [{
        "resource": { "attributes": [text("service.name", "openidea")] },
        "scopeSpans": [{ "scope": { "name": "openidea.factory" }, "spans": spans }],
    }] });
    serde_json::to_string_pretty(&trace).map_err(|e| IdeError::internal(e.to_string()))
}

fn text(key: &str, value: &str) -> Value {
    json!({ "key": key, "value": { "stringValue": value } })
}

/// OTLP writes whole numbers as text.
fn number(key: &str, value: f64) -> Value {
    json!({ "key": key, "value": { "intValue": (value.max(0.0).round() as u64).to_string() } })
}

fn nanos(ms: f64) -> String {
    (ms.max(0.0).round() as u64 * 1_000_000).to_string()
}

fn hex(seed: &str, length: usize) -> String {
    blake3::hash(seed.as_bytes()).to_hex()[..length].to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::limits::fixture::{T0, state, task};
    use crate::state::Actor;

    const HOST: Actor = Actor::Host;
    const MIN: f64 = 60_000.0;

    fn tool(name: &str, calls: u32) -> ToolUse {
        ToolUse { name: name.into(), server: None, calls, failed: 0, ms: 1000.0, tokens: 100 }
    }

    fn call(name: &str, at_ms: f64) -> CallUse {
        CallUse { name: name.into(), server: None, at_ms, ms: 500.0, wait_ms: 0.0, failed: false }
    }

    fn turn(number: u32, from: f64, to: Option<f64>, fresh: Option<u32>) -> TurnUse {
        TurnUse {
            number,
            started_ms: from,
            ended_ms: to,
            state: TaskState::Planned,
            again: false,
            tokens: fresh.map(|fresh| TokenUse { fresh, cached: 10, output: 1 }),
            cost_usd: None,
            model_ms: 0.0,
            tool_ms: 0.0,
            wait_ms: 0.0,
            tools: vec![tool("Read", 2)],
            calls: vec![call("Read", from), call("Read", from + 1000.0)],
            left_out: 0,
        }
    }

    fn session(role: Role, task: Option<u32>, turns: Vec<TurnUse>) -> SessionNote {
        SessionNote {
            session: format!("{role:?}"),
            member: format!("{role:?}-1"),
            role,
            provider: "claude".into(),
            model: Some("sonnet".into()),
            task,
            turns: turns.into_iter().map(|turn| NotedTurn { turn, deliveries: Vec::new() }).collect(),
            context: None,
            loaded: None,
        }
    }

    fn server(name: &str, builtin: bool) -> LoadedUse {
        LoadedUse { kind: LoadedKind::Server, name: name.into(), used: false, tokens: 3000, builtin }
    }

    fn round(number: u32, asked_ms: f64) -> Round {
        Round {
            number,
            asked_ms,
            ready_ms: None,
            asked: Vec::new(),
            changed: Vec::new(),
            rechecked: Vec::new(),
            cost_usd: None,
            quick: false,
        }
    }

    fn take(s: &mut State, n: &SessionNote, paid: Option<Paid>) -> bool {
        let mut change = Change::new(s, &HOST, T0);
        note(&mut change, n, paid);
        !change.tasks.is_empty()
    }

    fn with_task() -> State {
        let mut s = state();
        s.tasks.insert(1, task(1, TaskSize::Small));
        s
    }

    #[test]
    fn a_turn_is_kept_once_and_its_numbers_arrive_with_its_end() {
        let mut s = with_task();
        assert!(take(&mut s, &session(Role::Builder, Some(1), vec![turn(1, T0, None, None)]), None));
        let running = &s.tasks[&1].uses[0].turns[0];
        assert_eq!((running.state, &running.tokens, running.ended_ms), (TaskState::Building, &None, None));
        // Nothing but time has passed.
        assert!(!take(&mut s, &session(Role::Builder, Some(1), vec![turn(1, T0, None, None)]), None));

        let ended = session(Role::Builder, Some(1), vec![turn(1, T0, Some(T0 + MIN), Some(500))]);
        let paid = Paid { usd: 0.4, at_ms: T0 + MIN };
        assert!(take(&mut s, &ended, Some(paid)));
        assert!(!take(&mut s, &ended, None));
        let turns = &s.tasks[&1].uses[0].turns;
        assert_eq!(turns.len(), 1);
        assert_eq!(turns[0].tokens.as_ref().unwrap().fresh, 500);
        assert_eq!(turns[0].cost_usd, Some(0.4));
    }

    #[test]
    fn a_cost_goes_to_the_turn_that_ended_then() {
        let mut s = with_task();
        let turns = vec![turn(1, T0, Some(T0 + MIN), Some(1)), turn(2, T0 + 2.0 * MIN, Some(T0 + 9.0 * MIN), Some(1))];
        take(&mut s, &session(Role::Builder, Some(1), turns), Some(Paid { usd: 1.0, at_ms: T0 + MIN + 200.0 }));
        let costs: Vec<_> = s.tasks[&1].uses[0].turns.iter().map(|t| t.cost_usd).collect();
        assert_eq!(costs, [Some(1.0), None]);
        assert!(of(&s, 1).unwrap().at_least);
    }

    #[test]
    fn work_after_a_return_is_marked() {
        let mut s = with_task();
        s.tasks.get_mut(&1).unwrap().rounds = vec![round(1, T0), round(2, T0 + 5.0 * MIN)];
        let turns = |at: f64| vec![turn(1, T0 + MIN, Some(at), Some(1)), turn(2, T0 + 6.0 * MIN, None, None)];
        take(&mut s, &session(Role::Builder, Some(1), turns(T0 + 2.0 * MIN)), None);
        take(&mut s, &session(Role::Designer, Some(1), turns(T0 + 2.0 * MIN)), None);
        let again = |i: usize| s.tasks[&1].uses[i].turns.iter().map(|t| t.again).collect::<Vec<_>>();
        assert_eq!((again(0), again(1)), (vec![false, true], vec![false, false]));
    }

    #[test]
    fn work_after_the_tester_sent_it_back_is_marked() {
        let mut s = with_task();
        let to = |state, min: f64| TaskMove { state, at_ms: T0 + min * MIN };
        use TaskState::{Building, NeedsYou, Testing};
        // A question in between is no return.
        s.tasks.get_mut(&1).unwrap().moves =
            vec![to(Building, 0.0), to(NeedsYou, 2.0), to(Building, 3.0), to(Testing, 5.0), to(Building, 7.0)];
        let turns = [1.0, 4.0, 8.0].map(|min| turn(min as u32, T0 + min * MIN, None, None)).to_vec();
        take(&mut s, &session(Role::Builder, Some(1), turns), None);
        let again: Vec<_> = s.tasks[&1].uses[0].turns.iter().map(|t| t.again).collect();
        assert_eq!(again, [false, false, true]);
    }

    #[test]
    fn the_leads_turn_counts_for_the_one_task_it_was_about() {
        let mut s = with_task();
        s.tasks.insert(2, task(2, TaskSize::Small));
        let message = |id: &str, task: Option<u32>| -> Message {
            serde_json::from_value(json!({
                "id": id, "task": task, "kind": "text", "author": "Builder-1", "text": "?", "atMs": T0,
                "earlier": [], "proof": [], "links": [],
                "deliveries": [{ "id": format!("d-{id}"), "to": "Lead", "state": "queued", "atMs": T0, "attempts": 0 }],
            }))
            .unwrap()
        };
        s.messages = vec![message("a", Some(1)), message("b", Some(2)), message("c", None)];
        let ids = |ids: &[&str]| ids.iter().map(|i| format!("d-{i}")).collect::<Vec<_>>();
        assert_eq!(about(&s, &ids(&["a", "a"])), Some(1));
        assert_eq!(about(&s, &ids(&["a", "b"])), None);
        assert_eq!(about(&s, &ids(&["c"])), None);
        assert_eq!(about(&s, &[]), None);

        let mut lead = session(Role::Lead, None, vec![turn(1, T0, Some(T0 + MIN), Some(7))]);
        lead.turns[0].deliveries = ids(&["b"]);
        take(&mut s, &lead, None);
        assert!(s.tasks[&1].uses.is_empty());
        assert_eq!(s.tasks[&2].uses[0].turns.len(), 1);
    }

    #[test]
    fn old_calls_are_left_out_and_still_counted() {
        let mut s = with_task();
        let long = |number: u32, from: f64| {
            let mut t = turn(number, from, Some(from + MIN), Some(1));
            t.calls = (0..200).map(|i| call("Read", from + f64::from(i))).collect();
            t.tools = vec![tool("Read", 200)];
            t
        };
        let both = session(Role::Builder, Some(1), vec![long(1, T0), long(2, T0 + 2.0 * MIN)]);
        take(&mut s, &both, None);
        let kept = |s: &State| {
            let turns = &s.tasks[&1].uses[0].turns;
            turns.iter().map(|t| (t.calls.len(), t.left_out, t.tools[0].calls)).collect::<Vec<_>>()
        };
        assert_eq!(kept(&s), [(100, 100, 200), (200, 0, 200)]);
        assert!(!take(&mut s, &both, None));
        assert_eq!(kept(&s), [(100, 100, 200), (200, 0, 200)]);
    }

    #[test]
    fn what_the_committer_uses_counts_for_the_task_while_it_is_built() {
        let mut s = with_task();
        s.tasks.get_mut(&1).unwrap().card.state = TaskState::Testing;
        let n = session(Role::Committer, Some(1), vec![turn(1, T0, Some(T0 + MIN), Some(50))]);
        assert!(take(&mut s, &n, None));
        let used = &s.tasks[&1].uses[0];
        assert_eq!((used.role, used.turns[0].state), (Role::Committer, TaskState::Building));
        assert_eq!(used.turns[0].tokens.as_ref().unwrap().fresh, 50);
    }

    #[test]
    fn what_was_loaded_stays_when_it_cannot_be_read() {
        let mut s = with_task();
        let mut n = session(Role::Builder, Some(1), vec![turn(1, T0, None, None)]);
        n.loaded = Some(vec![server("Jira", false)]);
        take(&mut s, &n, None);
        n.loaded = None;
        take(&mut s, &n, None);
        assert_eq!(s.tasks[&1].uses[0].loaded.len(), 1);
    }

    #[test]
    fn a_context_without_its_parts_does_not_replace_one_with_them() {
        let mut s = with_task();
        let mut n = session(Role::Builder, Some(1), vec![turn(1, T0, None, None)]);
        let context = |used, parts| Some(ContextUse { used, size: 200, parts, compact_at: None });
        let used = |s: &State| s.tasks[&1].uses[0].context.as_ref().unwrap().used;
        for (reading, kept) in [
            (context(10, Vec::new()), 10),
            (context(20, vec![ContextShare { part: ContextPart::System, tokens: 20 }]), 20),
            (context(30, Vec::new()), 20),
            (None, 20),
        ] {
            n.context = reading;
            take(&mut s, &n, None);
            assert_eq!(used(&s), kept);
        }
    }

    #[test]
    fn servers_are_turned_off_and_on_but_never_the_boards_own() {
        let mut s = with_task();
        let mut n = session(Role::Builder, Some(1), vec![turn(1, T0, None, None)]);
        n.loaded = Some(vec![server("Jira", false), server("openidea", true)]);
        take(&mut s, &n, None);
        let set = |s: &mut State, off: &[&str]| {
            let off = off.iter().map(|s| (*s).to_owned()).collect();
            set_servers(&mut Change::new(s, &Actor::Person, T0), 1, off)
        };
        set(&mut s, &["Jira"]).unwrap();
        assert_eq!(of(&s, 1).unwrap().servers_off, ["Jira"]);
        assert!(set(&mut s, &["openidea"]).is_err());
        assert!(set(&mut s, &["Nothing"]).is_err());
        // The next session starts without it; it can still be named.
        n.loaded = Some(vec![server("openidea", true)]);
        take(&mut s, &n, None);
        set(&mut s, &["Jira"]).unwrap();
        set(&mut s, &[]).unwrap();
        assert!(of(&s, 1).unwrap().servers_off.is_empty());
    }

    #[test]
    fn a_peak_stays_when_the_work_is_over() {
        let mut s = with_task();
        let mut look = |looks: &[(u32, (f64, f64))]| {
            let mut change = Change::new(&mut s, &HOST, T0);
            measured(&mut change, &looks.iter().copied().collect());
            !change.tasks.is_empty()
        };
        assert!(!look(&[]));
        assert!(look(&[(1, (2.1, 1.4))]));
        assert!(!look(&[(1, (2.0, 1.42))]));
        assert!(look(&[]));
        assert!(!look(&[]));
        let machine = s.tasks[&1].machine.clone().unwrap();
        assert_eq!((machine.cores, machine.cores_peak), (0.0, 2.1));
        assert_eq!((machine.memory_gb, machine.memory_peak_gb), (0.0, 1.4));
    }

    #[test]
    fn a_task_recorded_before_this_was_kept_still_opens() {
        let mut old = serde_json::to_value(task(1, TaskSize::Small)).unwrap();
        let fields = old.as_object_mut().unwrap();
        for added in ["uses", "machine", "serversOff"] {
            assert!(fields.remove(added).is_some(), "{added}");
        }
        let read: TaskRecord = serde_json::from_value(old).unwrap();
        assert_eq!(read, task(1, TaskSize::Small));
        assert!(trace(&read, T0).is_err());
        let mut s = state();
        s.tasks.insert(1, read);
        assert_eq!(of(&s, 1), None);
    }

    #[test]
    fn the_cost_of_a_turn_is_what_the_session_total_grew_by() {
        let mut s = with_task();
        let mut settle = |total: Option<f64>| {
            let report = SpendReport {
                session: "s".into(),
                run: "r".into(),
                member: "Builder-1".into(),
                task: Some(1),
                model: None,
                total_usd: total,
            };
            settled(&mut Change::new(&mut s, &HOST, T0), report).map(|p| p.usd)
        };
        assert_eq!(settle(Some(1.0)), Some(1.0));
        assert_eq!(settle(Some(1.25)), Some(0.25));
        assert_eq!(settle(None), None);
    }

    #[test]
    fn the_trace_holds_the_task_its_sessions_turns_and_calls() {
        let mut s = with_task();
        let mut first = turn(1, T0, Some(T0 + MIN), Some(500));
        first.calls[1].failed = true;
        first.calls[1].server = Some("Jira".into());
        take(&mut s, &session(Role::Builder, Some(1), vec![first, turn(2, T0 + 2.0 * MIN, None, None)]), None);
        let task = &s.tasks[&1];
        let made = trace(task, T0 + 3.0 * MIN).unwrap();
        assert_eq!(made, trace(task, T0 + 3.0 * MIN).unwrap());
        let read: Value = serde_json::from_str(&made).unwrap();
        let spans = read["resourceSpans"][0]["scopeSpans"][0]["spans"].as_array().unwrap();
        let names: Vec<_> = spans.iter().map(|s| s["name"].as_str().unwrap()).collect();
        let call = "execute_tool Read";
        let agent = "invoke_agent Builder-1";
        assert_eq!(names, ["Task #1", agent, "chat sonnet", call, call, "chat sonnet", call, call]);

        let ids: BTreeSet<_> = spans.iter().map(|s| s["spanId"].as_str().unwrap()).collect();
        assert_eq!(ids.len(), spans.len());
        assert!(ids.iter().all(|id| id.len() == 16));
        for span in spans {
            assert_eq!(span["traceId"].as_str().unwrap().len(), 32);
            let parent = span.get("parentSpanId").and_then(Value::as_str);
            assert_eq!(parent.is_none(), span["name"] == "Task #1");
            assert!(parent.is_none_or(|p| ids.contains(p)));
        }
        let of = |i: usize, key: &str| {
            let all = spans[i]["attributes"].as_array().unwrap();
            all.iter().find(|a| a["key"] == key).map(|a| a["value"].clone())
        };
        assert_eq!(of(2, "gen_ai.usage.input_tokens"), Some(json!({ "intValue": "510" })));
        assert_eq!(of(5, "gen_ai.usage.input_tokens"), None);
        assert_eq!(of(4, "openidea.mcp.server"), Some(json!({ "stringValue": "Jira" })));
        assert_eq!((&spans[3]["status"]["code"], &spans[4]["status"]["code"]), (&json!(1), &json!(2)));
        // A turn that still runs ends now.
        assert_eq!(spans[5]["endTimeUnixNano"], json!(nanos(T0 + 3.0 * MIN)));
    }
}
