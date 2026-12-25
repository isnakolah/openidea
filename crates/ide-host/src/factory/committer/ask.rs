//! The one question of the Committer, to an agent that has no tools.

use super::super::blocking;
use crate::Host;
use futures::future::BoxFuture;
use ide_agent::{
    AgentConfigChoice, AgentEntry, AgentManager, AgentPrompt, AgentStatus, AgentTask, AgentTokens, Isolation,
    NewAgentTask, ObservabilityScope,
};
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::limits::SpendReport;
use ide_factory::usage::{NotedTurn, SessionNote};
use ide_factory::{CommitFallback, Factory, Role, RoleSetup, TaskState, TokenUse, TurnUse, secrets};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tokio::time::Instant;

/// For one question, whichever model answers it.
const ANSWERS: Duration = Duration::from_secs(180);
const LOOKS: Duration = Duration::from_millis(300);
/// The only agent that can be held to answering without tools in a way that is checked.
const AGENT: &str = "claude";
/// When the team's setup names no model of that agent, or none of them answers.
const MODEL: &str = "sonnet";
const NAME: &str = "Committer";

/// What one session used, for the record.
#[derive(Clone, Debug)]
pub(super) struct Used {
    pub note: SessionNote,
    pub spent: SpendReport,
}

/// Why there is no answer.
#[derive(Debug)]
pub(super) struct Silence {
    pub why: CommitFallback,
    pub error: IdeError,
}

impl From<IdeError> for Silence {
    fn from(error: IdeError) -> Self {
        Self { why: CommitFallback::NoAnswer, error }
    }
}

pub(super) struct Answer {
    pub said: Result<String, Silence>,
    /// Also of sessions that gave no answer.
    pub used: Vec<Used>,
}

pub(super) trait Ask: Send + Sync {
    /// `prompt` is masked already.
    fn ask<'a>(&'a self, prompt: String, cancel: &'a CancellationToken) -> BoxFuture<'a, Answer>;
}

pub(super) struct Agents {
    pub host: Arc<Host>,
    /// Those of a window; else the ones the project's factory works with.
    pub agents: Option<Arc<AgentManager>>,
    pub root: PathBuf,
    /// The Committer as the team has it.
    pub setup: Option<RoleSetup>,
    pub task: Option<u32>,
    /// Hears of a model the account does not allow.
    pub factory: Option<Factory>,
}

impl Ask for Agents {
    fn ask<'a>(&'a self, prompt: String, cancel: &'a CancellationToken) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            let mut used = Vec::new();
            let said = self.try_models(&prompt, cancel, &mut used).await;
            Answer { said, used }
        })
    }
}

/// Which models to try, in order.
fn models(setup: Option<&RoleSetup>, ours: bool) -> Vec<String> {
    let named = setup.filter(|_| ours).into_iter().flat_map(|s| s.model.iter().chain(&s.fallback)).cloned();
    let mut out: Vec<String> = Vec::new();
    for model in named.chain([MODEL.to_owned()]) {
        if !model.trim().is_empty() && !out.contains(&model) {
            out.push(model);
        }
    }
    out
}

impl Agents {
    async fn try_models(
        &self,
        prompt: &str,
        cancel: &CancellationToken,
        used: &mut Vec<Used>,
    ) -> Result<String, Silence> {
        let agents = match &self.agents {
            Some(agents) => agents.clone(),
            None => {
                let (host, root) = (self.host.clone(), self.root.clone());
                blocking(move || host.automations.factory_agents(&host, &root)).await?
            }
        };
        let (a, wanted) = (agents.clone(), self.setup.as_ref().map(|s| s.provider.clone()));
        let found = blocking(move || {
            let installed: Vec<_> = a.providers().into_iter().filter(|p| p.installed).collect();
            let named = |id: &str| installed.iter().find(|p| p.id == id).map(|p| (p.id.clone(), p.name.clone()));
            let team = wanted.filter(|id| a.base_provider_id(id) == AGENT).and_then(|id| named(&id));
            let ours = team.is_some();
            Ok(team.or_else(|| named(AGENT)).map(|(id, name)| (id, name, ours)))
        });
        let (provider, name, ours) = found.await?.ok_or_else(|| Silence {
            why: CommitFallback::NotInstalled,
            error: IdeError::not_found("No agent that can read this without tools is installed here"),
        })?;
        let until = Instant::now() + ANSWERS;
        let mut last = IdeError::unavailable("The agent could not answer");
        for model in models(self.setup.as_ref(), ours) {
            match self.try_one(&agents, &provider, &model, prompt, until, cancel, used).await {
                Ok(text) => return Ok(text),
                Err(e) if cancel.is_cancelled() || Instant::now() >= until => return Err(e.into()),
                // The other models are of the same account.
                Err(error) if wants_sign_in(&name, &error.message) => {
                    return Err(Silence { why: CommitFallback::NotSignedIn, error });
                }
                Err(e) => {
                    tracing::info!("the Committer's question to {model}: {}", secrets::mask(&e.message));
                    self.note_refused(&agents, &provider, &model, &e.message).await;
                    last = e;
                }
            }
        }
        Err(last.into())
    }

    /// A model of the team that the account does not allow is not asked again.
    async fn note_refused(&self, agents: &AgentManager, provider: &str, model: &str, error: &str) {
        let team = |s: &RoleSetup| s.model.iter().chain(&s.fallback).any(|m| m == model);
        let Some(factory) = self.factory.as_ref().filter(|_| self.setup.as_ref().is_some_and(team)) else { return };
        if ide_factory::models::refused(error, &[model]).is_none() {
            return;
        }
        agents.forget_models(provider);
        let noted = factory.record(|c| Ok(ide_factory::engine::model_refused(c, NAME, model, false)));
        if let Err(e) = noted.await {
            tracing::warn!("noting that {model} is not allowed: {}", e.message);
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn try_one(
        &self,
        agents: &Arc<AgentManager>,
        provider: &str,
        model: &str,
        prompt: &str,
        until: Instant,
        cancel: &CancellationToken,
        used: &mut Vec<Used>,
    ) -> IdeResult<String> {
        let choice = |id: &str, value: &str| AgentConfigChoice { id: id.into(), value: value.into() };
        let task = agents
            .create(NewAgentTask {
                project_root: Some(self.root.clone().into()),
                prompt: AgentPrompt { text: prompt.to_owned(), ..Default::default() },
                provider: provider.to_owned(),
                // It takes no further choice, so not how hard it thinks either.
                config: vec![choice("model", model), choice("mode", "plan")],
                isolation: Isolation::Local,
                ephemeral: true,
                prompt_optimization: true,
                ..Default::default()
            })
            .await?;
        let answer = answer_of(agents, &task.id, until, cancel).await;
        if answer.is_err() {
            let _ = agents.cancel(&task.id, None);
        }
        used.extend(self.used(agents, &task.id, model));
        if let Err(e) = agents.delete(&task.id, false, true).await {
            tracing::warn!("removing the Committer's question: {}", secrets::mask(&e.message));
        }
        answer
    }

    fn used(&self, agents: &AgentManager, id: &str, model: &str) -> Option<Used> {
        let snapshot = agents.task_observability_snapshot(id).ok()?;
        let report = ide_agent::build_session_report(&snapshot, &Default::default(), ObservabilityScope::Session);
        let turns = report.turns.iter().filter_map(|turn| {
            let started_ms = turn.started_ms?;
            let turn = TurnUse {
                number: turn.turn_index,
                started_ms,
                ended_ms: Some(turn.ended_ms.unwrap_or(started_ms + turn.duration_ms as f64)),
                state: TaskState::Building,
                again: false,
                tokens: turn.tokens.as_ref().map(tokens_of),
                cost_usd: None,
                model_ms: turn.model_ms as f64,
                tool_ms: turn.tool_ms as f64,
                wait_ms: turn.permission_wait_ms as f64,
                tools: Vec::new(),
                calls: Vec::new(),
                left_out: 0,
            };
            Some(NotedTurn { turn, deliveries: Vec::new() })
        });
        let turns: Vec<NotedTurn> = turns.collect();
        if turns.is_empty() {
            return None;
        }
        let model = snapshot.task.model.clone().or_else(|| Some(model.to_owned()));
        Some(Used {
            spent: SpendReport {
                session: id.to_owned(),
                run: id.to_owned(),
                member: NAME.to_owned(),
                task: self.task,
                model: model.clone(),
                total_usd: cost_of(&snapshot.task),
            },
            note: SessionNote {
                session: id.to_owned(),
                member: NAME.to_owned(),
                role: Role::Committer,
                provider: snapshot.task.provider.clone(),
                model,
                task: self.task,
                turns,
                context: None,
                loaded: Some(Vec::new()),
            },
        })
    }
}

/// `ide-agent` has no kind for this error: it puts one sentence of its own before what the agent says.
fn wants_sign_in(name: &str, error: &str) -> bool {
    error.contains(&format!("{name} needs you to sign in."))
}

fn cost_of(task: &AgentTask) -> Option<f64> {
    let cost = task.usage.as_ref()?.cost.as_ref()?;
    cost.currency.eq_ignore_ascii_case("USD").then_some(cost.amount)
}

/// With a total, whatever is neither output nor from the cache is new. Without one `input` is taken
/// to include the cache when it can.
fn tokens_of(t: &AgentTokens) -> TokenUse {
    let fresh = match t.total.checked_sub(t.cached.saturating_add(t.output)) {
        Some(rest) if t.total > 0 => rest,
        _ => t.input.checked_sub(t.cached).unwrap_or(t.input),
    };
    TokenUse { fresh, cached: t.cached, output: t.output }
}

async fn answer_of(agents: &AgentManager, id: &str, until: Instant, cancel: &CancellationToken) -> IdeResult<String> {
    loop {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if Instant::now() > until {
            return Err(IdeError::unavailable("The agent took too long"));
        }
        tokio::time::sleep(LOOKS).await;
        let task = agents.task_snapshot(id);
        match task.as_ref().map(|t| t.status) {
            Some(AgentStatus::Starting | AgentStatus::Running) => {}
            Some(AgentStatus::Ready) => break,
            Some(AgentStatus::Limited) => return Err(IdeError::unavailable("The agent's usage limit is reached")),
            Some(AgentStatus::NeedsInput) => {
                return Err(IdeError::unavailable("The agent asked for more than it may do"));
            }
            _ => {
                let why = task.and_then(|t| t.error).unwrap_or_default();
                return Err(IdeError::unavailable(format!("The agent could not answer. {}", why.trim())));
            }
        }
    }
    if !agents.wait_to_show(id).await {
        return Err(IdeError::unavailable("The agent took too long"));
    }
    let said = agents.entries(id, None)?.into_iter().filter_map(|e| match e {
        AgentEntry::Agent { text, .. } => Some(text),
        _ => None,
    });
    let text = said.collect::<Vec<_>>().join("\n");
    if text.is_empty() { Err(IdeError::unavailable("The agent gave no answer")) } else { Ok(text) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_teams_models_come_first_and_each_once() {
        let setup: RoleSetup = serde_json::from_value(serde_json::json!({
            "role": "committer", "count": 1, "provider": "claude", "model": "haiku", "effort": "low",
            "fallback": ["sonnet", "haiku"], "when": "", "responsibility": "", "tools": []
        }))
        .unwrap();
        assert_eq!(models(Some(&setup), true), ["haiku", "sonnet"]);
        // Names of another agent's models mean nothing to this one.
        assert_eq!(models(Some(&setup), false), ["sonnet"]);
        assert_eq!(models(None, false), ["sonnet"]);
    }

    #[test]
    fn a_missing_sign_in_is_told_from_other_errors() {
        let told =
            "The agent could not answer. Claude Code needs you to sign in. Run `claude auth login` in a terminal.";
        assert!(wants_sign_in("Claude Code", told));
        assert!(!wants_sign_in("Claude Code", "The agent could not answer. The service is overloaded."));
        assert_eq!(Silence::from(IdeError::unavailable("The agent took too long")).why, CommitFallback::NoAnswer);
    }

    #[test]
    fn new_tokens_are_what_is_neither_cached_nor_written() {
        let of = |input, cached, output, total| tokens_of(&AgentTokens { input, cached, output, total }).fresh;
        assert_eq!(of(10, 70, 20, 100), 10);
        assert_eq!(of(80, 70, 20, 0), 10);
        assert_eq!(of(10, 70, 20, 0), 10);
    }
}
