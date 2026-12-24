//! Which models the agents of a team offer on this computer, by what the agents themselves say.
//!
//! Asking one starts it once, without a prompt: see [`AgentManager::models_now`], whose answer the
//! agent chat's model menu shows too.

use super::blocking;
use crate::Host;
use ide_agent::{AgentConfigValue, AgentManager, AgentModelCatalog};
use ide_core::IdeResult;
use ide_factory::setup::TEAM_AGENT;
use ide_factory::{engine, models};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::Arc;

/// Names Claude Code has for whichever model it means today. They say nothing without the model.
const SHORT: [&str; 7] = ["default", "fable", "opus", "sonnet", "haiku", "best", "opusplan"];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryModel {
    pub id: String,
    pub name: String,
}

/// The models one agent offers with the account it is signed in with.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactoryModels {
    pub provider: String,
    /// Empty while nobody knows. Without those a start was refused.
    pub models: Vec<FactoryModel>,
    /// Asking the agent did not work this time; `models` may still be from an earlier answer.
    pub failed: bool,
}

/// `resolved` names the model behind a short name; without it that name is left out.
fn listed(catalog: &AgentModelCatalog, is_claude: bool) -> Vec<FactoryModel> {
    let options = catalog.config.iter().filter(|o| o.category.as_deref() == Some("model"));
    let mut out: Vec<FactoryModel> = Vec::new();
    for v in options.flat_map(|o| &o.values) {
        let Some((id, named)) = id_of(v, is_claude) else { continue };
        if out.iter().any(|m| if is_claude { models::same(&m.id, id) } else { m.id == id }) {
            continue;
        }
        out.push(FactoryModel { id: id.to_owned(), name: if named { v.name.clone() } else { id.to_owned() } });
    }
    out
}

/// The id of an offered model, and whether its name is the model's own.
fn id_of(v: &AgentConfigValue, is_claude: bool) -> Option<(&str, bool)> {
    if !is_claude {
        return Some((&v.value, true));
    }
    let value = v.value.trim_end_matches("[1m]");
    if SHORT.contains(&value) {
        return v.resolved.as_deref().map(|id| (id.trim_end_matches("[1m]"), false));
    }
    Some((value, true))
}

/// What `provider` offers. `again`: also when that was looked up a moment ago.
pub(crate) async fn offered(agents: &Arc<AgentManager>, provider: &str, again: bool) -> FactoryModels {
    let unknown = || FactoryModels { provider: provider.to_owned(), models: Vec::new(), failed: true };
    let (a, id) = (agents.clone(), provider.to_owned());
    let known = blocking(move || {
        let installed = a.providers().into_iter().any(|p| p.id == id && p.installed);
        Ok(installed.then(|| a.base_provider_id(&id) == TEAM_AGENT))
    });
    let Ok(Some(is_claude)) = known.await else { return unknown() };
    let mut catalog = agents.models_now(provider, again).await;
    // An answer kept from before short names said what they stand for.
    let old = |c: &AgentModelCatalog| is_claude && c.error.is_none() && listed(c, true).is_empty();
    if !again && catalog.as_ref().is_ok_and(old) {
        catalog = agents.models_now(provider, true).await;
    }
    match catalog {
        Ok(catalog) => {
            let models = listed(&catalog, is_claude);
            FactoryModels {
                provider: provider.to_owned(),
                failed: catalog.error.is_some() || models.is_empty(),
                models,
            }
        }
        Err(e) => {
            tracing::info!("the models of {provider}: {}", e.message);
            unknown()
        }
    }
}

/// The models of every agent the window's team uses, or the one a new team starts with. With `again`
/// the person looks anew: what the account was refused before and is offered now may be tried again.
pub(crate) async fn of_team(host: &Arc<Host>, window: &str, again: bool) -> IdeResult<Vec<FactoryModels>> {
    let agents = host.project(window)?.agents.clone();
    let factory = host.factory.of(host, window).await?;
    let mut providers: Vec<String> = Vec::new();
    if let Some(factory) = &factory {
        providers = factory.read(|s| s.team.iter().map(|r| r.provider.trim().to_owned()).collect()).await?;
    }
    providers.retain(|p| !p.is_empty());
    if providers.is_empty() {
        providers.push(TEAM_AGENT.to_owned());
    }
    providers.sort();
    providers.dedup();
    let mut out = Vec::new();
    for provider in providers {
        let mut offer = offered(&agents, &provider, again).await;
        if let Some(factory) = &factory {
            let ids: Vec<String> = offer.models.iter().map(|m| m.id.clone()).collect();
            // An old answer allows nothing.
            if again && !offer.failed && factory.is_writer().await {
                factory
                    .record(|c| {
                        engine::models_allowed(c, &provider, &ids);
                        Ok(())
                    })
                    .await?;
            }
            let refused =
                factory.read(|s| ids.iter().map(|id| engine::is_refused(s, &provider, id)).collect::<Vec<_>>());
            let mut refused = refused.await?.into_iter();
            offer.models.retain(|_| !refused.next().unwrap_or(false));
        }
        out.push(offer);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog(values: serde_json::Value) -> AgentModelCatalog {
        serde_json::from_value(serde_json::json!({
            "provider": "claude", "thoughtLevels": {}, "refreshing": false, "refreshedAtMs": 1.0, "retryAtMs": null,
            "error": null,
            "config": [{ "id": "model", "name": "Model", "description": null, "category": "model", "current": "default",
                         "defaultValue": "default", "via": "option", "boolean": null, "values": values }],
        }))
        .unwrap()
    }

    #[test]
    fn short_names_are_listed_as_the_models_they_stand_for() {
        let found = catalog(serde_json::json!([
            { "value": "default", "name": "Default", "description": null, "resolved": "claude-opus-5-5" },
            { "value": "opus", "name": "Opus", "description": null, "resolved": "claude-opus-5-5[1m]" },
            { "value": "haiku", "name": "Haiku", "description": null },
            { "value": "claude-sonnet-5-5", "name": "Sonnet 5.5", "description": null },
        ]));
        let shown: Vec<_> = listed(&found, true).into_iter().map(|m| (m.id, m.name)).collect();
        let own = |id: &str, name: &str| (id.to_owned(), name.to_owned());
        assert_eq!(shown, [own("claude-opus-5-5", "claude-opus-5-5"), own("claude-sonnet-5-5", "Sonnet 5.5")]);
        // Another agent's ids are its own.
        assert_eq!(listed(&found, false).len(), 4);
    }
}
