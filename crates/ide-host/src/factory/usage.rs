//! What each member's session used, read from the agents and kept with its task
//! ([`ide_factory::usage`]), and the MCP servers a task's agents work without.

use super::resources::Places;
use super::{erase, now_ms};
use crate::Host;
use ide_agent::{
    AgentContextUsage, AgentEntry, AgentManager, AgentPluginEcosystem, AgentStatus, AgentTokens, AssetUsageState,
    ObservabilityCatalog, ObservabilityScope, SessionObservabilityReport, TaskObservabilitySnapshot, TraceSpanKind,
    TurnUsageSummary,
};
use ide_core::IdeResult;
use ide_core::settings::AgentSkillMode;
use ide_factory::usage::{self, NotedTurn, Paid, SessionNote};
use ide_factory::{
    CallUse, ContextPart, ContextShare, ContextUse, Factory, LoadedKind, LoadedUse, Role, SessionUse, State, TaskState,
    TokenUse, ToolUse, TurnUse,
};
use parking_lot::Mutex;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

/// Bytes of a call's result per token, about.
const BYTES_PER_TOKEN: u64 = 4;

/// What is kept between two looks.
#[derive(Default)]
pub struct Watch {
    /// By session: the servers that were turned off here, not by hand in its conversation.
    off: Mutex<BTreeMap<String, BTreeSet<String>>>,
    /// By session: when the turn that runs began, and how full its context was then.
    began: Mutex<BTreeMap<String, (f64, u32)>>,
}

impl Watch {
    /// About how many new tokens the turn that runs has used: its context grows by what it reads and writes,
    /// and what was in it before comes from the cache. `first`: the session begins with it.
    fn grown(&self, session: &str, started_ms: f64, first: bool, context: u32) -> f64 {
        let mut began = self.began.lock();
        let known = began.get(session).filter(|(at, _)| *at == started_ms).map(|(_, context)| *context);
        let from = known.unwrap_or(if first { 0 } else { context });
        began.insert(session.to_owned(), (started_ms, from));
        // It shrinks when the agent sums it up.
        f64::from(context.saturating_sub(from))
    }
}

/// The new tokens of a task's Builders in the turns that ended: what was not in the cache, and the output.
fn new_tokens(uses: &[SessionUse]) -> f64 {
    let turns = uses.iter().filter(|s| s.role == Role::Builder).flat_map(|s| &s.turns);
    let ended = turns.filter(|t| t.ended_ms.is_some()).filter_map(|t| t.tokens.as_ref());
    ended.map(|t| f64::from(t.fresh) + f64::from(t.output)).sum()
}

/// The parts of a running factory a look needs.
pub struct Look<'a> {
    pub host: &'a Arc<Host>,
    pub agents: &'a Arc<AgentManager>,
    pub factory: &'a Factory,
    pub places: &'a Places,
    /// Each member with its session.
    pub sessions: Vec<(String, String)>,
}

/// What a new session of a task starts without.
pub fn servers_off(state: &State, task: Option<u32>) -> BTreeMap<String, bool> {
    let off = task.and_then(|t| state.tasks.get(&t)).map(|t| &t.servers_off);
    off.into_iter().flatten().map(|name| (name.clone(), false)).collect()
}

impl Look<'_> {
    /// Every so often: the turns that run, what the tasks take of this computer, and the servers
    /// that were turned off or on since.
    pub async fn again(&self, watch: &Watch, looks: Option<&BTreeMap<u32, (f64, f64)>>) -> IdeResult<()> {
        if let Some(looks) = looks {
            self.machine(looks).await?;
        }
        for (member, session) in &self.sessions {
            let Some(task) = self.agents.task_snapshot(session) else { continue };
            if let Some(seat) = task.factory.as_ref().and_then(|f| f.task) {
                self.keep_servers(watch, session, seat, &task.mcp_overrides).await?;
            }
            if matches!(task.status, AgentStatus::Running | AgentStatus::NeedsInput)
                && let Err(e) = erase(self.note(watch, member, session, None, false)).await
            {
                tracing::debug!("factory: what {member} uses: {}", e.message);
            }
        }
        Ok(())
    }

    /// Reads one session into the record. `ended`: a turn of it did, so the agent is asked what
    /// fills its context.
    pub async fn note(
        &self,
        watch: &Watch,
        member: &str,
        session: &str,
        paid: Option<Paid>,
        ended: bool,
    ) -> IdeResult<()> {
        // What is installed is only known where the project is open.
        let catalog = match self.host.window_project(&self.places.root) {
            Some((window, project)) => {
                Some(crate::ops::agent::cached_observability_catalog(self.host, &window, &project, false).await.0)
            }
            None => None,
        };
        let context = if ended { self.agents.context_usage(session).await.ok().flatten() } else { None };
        let role = self.factory.read(|s| s.member(member).map(|m| m.role)).await?;
        let (agents, id, name) = (self.agents.clone(), session.to_owned(), member.to_owned());
        let (note, context) = super::blocking(move || {
            let snapshot = agents.task_observability_snapshot(&id)?;
            let known = catalog.is_some();
            let catalog: Arc<ObservabilityCatalog> = catalog.unwrap_or_default();
            let report = ide_agent::build_session_report(&snapshot, &catalog, ObservabilityScope::Session);
            let filled = snapshot.task.stats.turn.as_ref().map(|t| t.context_used);
            let note = SessionNote {
                session: id,
                member: name,
                role: role.unwrap_or_else(|| role_of(snapshot.task.factory.as_ref().map(|f| f.role.as_str()))),
                provider: snapshot.task.provider.clone(),
                model: snapshot.task.model.clone(),
                task: snapshot.task.factory.as_ref().and_then(|f| f.task),
                turns: turns_of(&snapshot, &report, now_ms()),
                context: context_of(&snapshot, context.as_ref()),
                loaded: known.then(|| loaded_of(&report)),
            };
            Ok((note, filled))
        })
        .await?;
        let runs = note.turns.last().filter(|t| t.turn.ended_ms.is_none() && note.role == Role::Builder);
        let grown = runs.zip(context).map_or(0.0, |(noted, context)| {
            watch.grown(session, noted.turn.started_ms, note.turns.len() == 1, context)
        });
        self.factory
            .record(|c| {
                usage::note(c, &note, paid);
                if let Some(task) = note.task
                    && let Some(record) = c.state.tasks.get(&task).filter(|t| t.quick.is_some())
                {
                    let tokens = new_tokens(&record.uses) + grown;
                    ide_factory::engine::quick::used(c, task, tokens);
                }
                Ok(())
            })
            .await
    }

    /// What the tasks take of this computer, as the one look at the processes measured it
    /// ([`resources::measure`]).
    async fn machine(&self, looks: &BTreeMap<u32, (f64, f64)>) -> IdeResult<()> {
        self.factory
            .record(|c| {
                usage::measured(c, looks);
                Ok(())
            })
            .await
    }

    /// Takes effect after the turn that runs.
    async fn keep_servers(
        &self,
        watch: &Watch,
        session: &str,
        task: u32,
        now: &BTreeMap<String, bool>,
    ) -> IdeResult<()> {
        let wanted =
            self.factory.read(|s| s.tasks.get(&task).map(|t| t.servers_off.clone())).await?.unwrap_or_default();
        let next = {
            let mut off = watch.off.lock();
            let ours = off.entry(session.to_owned()).or_insert_with(|| wanted.clone());
            overrides(now, &std::mem::replace(ours, wanted.clone()), &wanted)
        };
        if next == *now {
            return Ok(());
        }
        if let Err(e) = self.agents.set_mcp_overrides(session, next) {
            tracing::warn!("factory: the MCP servers of #{task}: {}", e.message);
        }
        Ok(())
    }
}

/// The role of one that is not in the team's list: the Committer works inside a hand-over and has no
/// seat of its own.
fn role_of(seat: Option<&str>) -> Role {
    if seat == Some("committer") { Role::Committer } else { Role::Specialist }
}

/// The session's own choices with the task's: what `ours` turned off and nobody `wanted` any more
/// is on again, what was chosen in the conversation stays.
fn overrides(
    now: &BTreeMap<String, bool>,
    ours: &BTreeSet<String>,
    wanted: &BTreeSet<String>,
) -> BTreeMap<String, bool> {
    let mut next = now.clone();
    next.retain(|name, on| *on || wanted.contains(name) || !ours.contains(name));
    next.extend(wanted.iter().map(|name| (name.clone(), false)));
    next
}

fn turns_of(snapshot: &TaskObservabilitySnapshot, report: &SessionObservabilityReport, now: f64) -> Vec<NotedTurn> {
    let runs = matches!(snapshot.task.status, AgentStatus::Running | AgentStatus::Starting | AgentStatus::NeedsInput);
    // Spans count from the first turn.
    let Some(base) = report.turns.first().and_then(|t| t.started_ms) else { return Vec::new() };
    let prompts = snapshot.entries.iter().filter_map(|e| match e {
        AgentEntry::User { text, steered: false, .. } => Some(text.as_str()),
        _ => None,
    });
    let last = report.turns.len();
    let turns = report.turns.iter().zip(prompts).enumerate();
    turns
        .filter_map(|(i, (turn, prompt))| {
            let turn = turn_of(snapshot, report, turn, base, (runs && i + 1 == last).then_some(now))?;
            Some(NotedTurn { turn, deliveries: marked(prompt) })
        })
        .collect()
}

/// `running`: it has not ended, and this is the time.
fn turn_of(
    snapshot: &TaskObservabilitySnapshot,
    report: &SessionObservabilityReport,
    turn: &TurnUsageSummary,
    base: f64,
    running: Option<f64>,
) -> Option<TurnUse> {
    let started_ms = turn.started_ms?;
    let mut tools: Vec<ToolUse> = Vec::new();
    let mut calls = Vec::new();
    for span in &report.waterfall {
        if span.turn_index != turn.turn_index || span.kind == TraceSpanKind::Model {
            continue;
        }
        let name = span.tool_name.clone().unwrap_or_else(|| match span.kind {
            TraceSpanKind::Subagent => "Subagent".to_owned(),
            _ => "Tool".to_owned(),
        });
        let failed = span.status == ide_agent::AgentToolStatus::Failed;
        let (ms, wait_ms) = (span.duration_ms as f64, span.wait_ms as f64);
        let bytes = span.entry_index.and_then(|i| snapshot.entries.get(i as usize)).map_or(0, result_bytes);
        let at = tools.iter().position(|t| t.name == name && t.server == span.mcp_server).unwrap_or_else(|| {
            let server = span.mcp_server.clone();
            tools.push(ToolUse { name: name.clone(), server, calls: 0, failed: 0, ms: 0.0, tokens: 0 });
            tools.len() - 1
        });
        let tool = &mut tools[at];
        tool.calls += 1;
        tool.failed += u32::from(failed);
        tool.ms += ms;
        tool.tokens = tool.tokens.saturating_add(u32::try_from(bytes / BYTES_PER_TOKEN).unwrap_or(u32::MAX));
        let at_ms = base + span.offset_ms as f64;
        calls.push(CallUse { name, server: span.mcp_server.clone(), at_ms, ms, wait_ms, failed });
    }
    let (tool_ms, wait_ms) = (turn.tool_ms as f64, turn.permission_wait_ms as f64);
    let ended_ms = match running {
        Some(_) => None,
        // One that was cut off has no end of its own: its last call is the last that is known.
        None => Some(turn.ended_ms.unwrap_or_else(|| calls.iter().map(|c| c.at_ms + c.ms).fold(started_ms, f64::max))),
    };
    let model_ms = match running {
        Some(now) => (now - started_ms - tool_ms - wait_ms).max(0.0),
        None => turn.model_ms as f64,
    };
    Some(TurnUse {
        number: turn.turn_index,
        started_ms,
        ended_ms,
        state: TaskState::Planned,
        again: false,
        tokens: turn.tokens.as_ref().map(tokens_of),
        cost_usd: None,
        model_ms,
        tool_ms,
        wait_ms,
        tools,
        calls,
        left_out: 0,
    })
}

fn result_bytes(entry: &AgentEntry) -> u64 {
    match entry {
        AgentEntry::Tool { output, attribution, .. } => attribution
            .as_ref()
            .and_then(|a| a.result_bytes)
            .map_or_else(|| output.as_ref().map_or(0, |o| o.len() as u64), u64::from),
        _ => 0,
    }
}

/// With a total, whatever is neither output nor from the cache is new, wherever the agent counts
/// it. Without one `input` is taken to include the cache when it can.
fn tokens_of(t: &AgentTokens) -> TokenUse {
    let fresh = match t.total.checked_sub(t.cached.saturating_add(t.output)) {
        Some(rest) if t.total > 0 => rest,
        _ => t.input.checked_sub(t.cached).unwrap_or(t.input),
    };
    TokenUse { fresh, cached: t.cached, output: t.output }
}

/// The messages a prompt carries, by the marks in it ([`super::prompts::marker`]).
fn marked(prompt: &str) -> Vec<String> {
    let parts = prompt.split("[board ").skip(1);
    parts.filter_map(|part| part.split_once(']')).map(|(id, _)| id.to_owned()).collect()
}

fn context_of(snapshot: &TaskObservabilitySnapshot, read: Option<&AgentContextUsage>) -> Option<ContextUse> {
    let Some(read) = read.filter(|r| r.max_tokens > 0) else {
        let usage = snapshot.task.usage.as_ref().filter(|u| u.size > 0 && u.used > 0)?;
        return Some(ContextUse { used: usage.used, size: usage.size, parts: Vec::new(), compact_at: None });
    };
    let mut parts: BTreeMap<ContextPart, u32> = BTreeMap::new();
    for c in &read.categories {
        if let Some(part) = part_of(&c.name, c.kind.as_deref()).filter(|_| c.tokens > 0) {
            *parts.entry(part).or_default() += c.tokens;
        }
    }
    let compacts = read.is_auto_compact_enabled != Some(false);
    Some(ContextUse {
        used: read.total_tokens,
        size: read.max_tokens,
        parts: parts.into_iter().map(|(part, tokens)| ContextShare { part, tokens }).collect(),
        compact_at: read.auto_compact_threshold.filter(|t| compacts && *t > 0 && *t < read.max_tokens),
    })
}

/// The groups the agents' own context meter shows; `None` for what is still free.
fn part_of(name: &str, kind: Option<&str>) -> Option<ContextPart> {
    let name = name.to_lowercase();
    let free = matches!(kind, Some("free" | "deferred"))
        || name.ends_with(" (deferred)")
        || matches!(name.as_str(), "free space" | "autocompact buffer");
    if free {
        return None;
    }
    Some(if name.contains("mcp") {
        ContextPart::Servers
    } else if name.contains("memory") || name.contains("custom instructions") {
        ContextPart::Memory
    } else if name.contains("messages") || name.contains("tool results") {
        ContextPart::Conversation
    } else {
        ContextPart::System
    })
}

fn loaded_of(report: &SessionObservabilityReport) -> Vec<LoadedUse> {
    let made = |kind, name: &str, used, tokens, builtin| LoadedUse { kind, name: name.into(), used, tokens, builtin };
    let servers = report
        .mcp_servers
        .iter()
        .filter(|s| s.enabled_in_session)
        .map(|s| made(LoadedKind::Server, &s.name, s.calls > 0, s.est_schema_tokens, s.builtin));
    let skills = report
        .skills
        .iter()
        .filter(|s| s.mode != AgentSkillMode::Off)
        .map(|s| made(LoadedKind::Skill, &s.name, s.invocations > 0, s.est_tokens, false));
    // Only what was read at the start is in every turn; the rest is in the calls that read it.
    let memory = report.memories.iter().filter(|m| m.state != AssetUsageState::Unused).map(|m| {
        let tokens = if m.state == AssetUsageState::LoadedOnly { m.approx_tokens } else { 0 };
        made(LoadedKind::Memory, &m.title, true, tokens, false)
    });
    // What a plugin adds is counted where it is: with its servers, skills and memory.
    let plugins = report.plugins.iter().filter(|p| p.enabled && p.ecosystem != AgentPluginEcosystem::IdeCore);
    let plugins =
        plugins.map(|p| made(LoadedKind::Plugin, &p.name, p.mcp_calls + p.skill_uses + p.memory_ops > 0, 0, false));
    servers.chain(skills).chain(memory).chain(plugins).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::prompts::marker;

    #[test]
    fn new_tokens_are_what_the_cache_did_not_have() {
        // Claude Code: the cache is apart from `input`, and what it wrote there only in the total.
        let claude = AgentTokens { input: 2, cached: 13_037, output: 4, total: 27_993 };
        assert_eq!(tokens_of(&claude), TokenUse { fresh: 14_952, cached: 13_037, output: 4 });
        // Hermes: the cache is part of `input`.
        let hermes = AgentTokens { input: 77_284, cached: 51_306, output: 509, total: 77_793 };
        assert_eq!(tokens_of(&hermes), TokenUse { fresh: 25_978, cached: 51_306, output: 509 });
        let untold = AgentTokens { input: 100, cached: 400, output: 5, total: 0 };
        assert_eq!(tokens_of(&untold).fresh, 100);
    }

    fn turn(ended_ms: Option<f64>, tokens: Option<TokenUse>) -> TurnUse {
        TurnUse {
            number: 0,
            started_ms: 1.0,
            ended_ms,
            state: TaskState::Building,
            again: false,
            tokens,
            cost_usd: None,
            model_ms: 0.0,
            tool_ms: 0.0,
            wait_ms: 0.0,
            tools: vec![],
            calls: vec![],
            left_out: 0,
        }
    }

    #[test]
    fn the_tokens_of_a_quick_task_leave_out_what_came_from_the_cache() {
        let used = |fresh, output| Some(TokenUse { fresh, cached: 900_000, output });
        let of = |role: Role, turns: Vec<TurnUse>| SessionUse {
            session: "s".into(),
            member: "m".into(),
            role,
            provider: "test".into(),
            model: None,
            turns,
            context: None,
            loaded: vec![],
        };
        let uses = [
            of(Role::Builder, vec![turn(Some(2.0), used(20_000, 1_000)), turn(None, used(7_000, 7_000))]),
            of(Role::Builder, vec![turn(Some(2.0), used(3_000, 500)), turn(Some(3.0), None)]),
            of(Role::Lead, vec![turn(Some(2.0), used(50_000, 5_000))]),
        ];
        assert_eq!(new_tokens(&uses), 24_500.0, "the turn that runs is an estimate of its own");
    }

    #[test]
    fn a_turn_that_runs_is_counted_by_how_its_context_grows() {
        let watch = Watch::default();
        assert_eq!(watch.grown("a", 1.0, true, 18_000), 18_000.0);
        assert_eq!(watch.grown("a", 1.0, true, 30_000), 30_000.0);
        // What was there before the next turn came from the cache.
        assert_eq!(watch.grown("a", 2.0, false, 30_000), 0.0);
        assert_eq!(watch.grown("a", 2.0, false, 41_000), 11_000.0);
        assert_eq!(watch.grown("a", 2.0, false, 9_000), 0.0, "it was summed up");
        assert_eq!(watch.grown("b", 2.0, false, 41_000), 0.0);
    }

    #[test]
    fn a_prompt_names_the_messages_it_carries() {
        let prompt = format!("{} Two things.\n{} And this [1].", marker("a-1"), marker("b-2"));
        assert_eq!(marked(&prompt), ["a-1", "b-2"]);
        assert!(marked("Go on with [the board]").is_empty());
    }

    #[test]
    fn the_context_is_grouped_as_the_agents_meter_groups_it() {
        assert_eq!(part_of("System prompt", None), Some(ContextPart::System));
        assert_eq!(part_of("MCP tools", None), Some(ContextPart::Servers));
        assert_eq!(part_of("MCP tools (deferred)", None), None);
        assert_eq!(part_of("Memory files", None), Some(ContextPart::Memory));
        assert_eq!(part_of("Messages", None), Some(ContextPart::Conversation));
        assert_eq!(part_of("Free space", None), None);
        assert_eq!(part_of("Rest", Some("free")), None);
    }

    #[test]
    fn a_choice_made_in_the_conversation_stays() {
        let set = |names: &[&str]| names.iter().map(|n| (*n).to_owned()).collect::<BTreeSet<_>>();
        let map = |of: &[(&str, bool)]| of.iter().map(|(n, on)| ((*n).to_owned(), *on)).collect::<BTreeMap<_, _>>();
        let by_hand = map(&[("Figma", false)]);
        let off = overrides(&by_hand, &set(&[]), &set(&["Jira"]));
        assert_eq!(off, map(&[("Figma", false), ("Jira", false)]));
        assert_eq!(overrides(&off, &set(&["Jira"]), &set(&[])), by_hand);
    }
}
