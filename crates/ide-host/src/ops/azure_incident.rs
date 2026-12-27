//! Incident mode and "your machine vs an environment" for the Azure view (`ide-azure::incident`,
//! `ide-azure::local`).
//!
//! Incidents are local project files in `.openidea/incidents/`, never a write to Azure. The rest
//! only reads: App Configuration changes for an incident's timeline, the project's local run
//! setup, which local addresses answer, and a request of an environment to replay locally.

use super::blocking;
use crate::Host;
use ide_azure::config::{self, AzureConfig};
use ide_azure::incident::{self, AzConfigChanges, Incident, IncidentList, IncidentSeed};
use ide_azure::local::{self, AzLocalProbe, AzLocalSetup, AzReplayRequest};
use ide_azure::{AzClient, AzResourceKind, resources};
use ide_command::command;
use ide_core::{CancellationToken, IdeError, IdeResult};

/// The project's Azure settings and a client for their tenant; fails when there are none.
async fn load(host: &Host, window: &str) -> IdeResult<(AzureConfig, AzClient)> {
    let root = host.project(window)?.root.clone();
    let config = blocking(move || config::load(&root)).await?.ok_or_else(config::missing)?;
    let client = AzClient::new(config.tenant.clone());
    Ok((config, client))
}

/// Starts an incident and writes `.openidea/incidents/<id>.json`.
#[command(trust = trusted)]
pub async fn azure_incident_start(host: &Host, window: &str, seed: IncidentSeed) -> IdeResult<Incident> {
    let root = host.project(window)?.root.clone();
    blocking(move || incident::start(&root, seed, &incident::now())).await
}

/// Writes a changed incident over its file and returns it as written.
#[command(trust = trusted)]
pub async fn azure_incident_update(host: &Host, window: &str, incident: Incident) -> IdeResult<Incident> {
    let root = host.project(window)?.root.clone();
    blocking(move || incident::update(&root, incident, &incident::now())).await
}

/// The project's incidents, the newest first.
#[command(trust = trusted)]
pub async fn azure_incident_list(host: &Host, window: &str) -> IdeResult<IncidentList> {
    let root = host.project(window)?.root.clone();
    blocking(move || incident::list(&root)).await
}

/// One incident of the project.
#[command(trust = trusted)]
pub async fn azure_incident_read(host: &Host, window: &str, id: String) -> IdeResult<Incident> {
    let root = host.project(window)?.root.clone();
    blocking(move || incident::read(&root, id.trim())).await
}

/// Writes an incident's write-up (`.openidea/incidents/<id>.md`) and returns its path.
#[command(trust = trusted)]
pub async fn azure_incident_write_up(host: &Host, window: &str, id: String, markdown: String) -> IdeResult<String> {
    let root = host.project(window)?.root.clone();
    blocking(move || incident::save_write_up(&root, id.trim(), &markdown).map(|p| p.to_string_lossy().into_owned()))
        .await
}

/// The App Configuration key-values written in the environment since `since` (RFC 3339), newest
/// first. Values that look secret are masked.
#[command(trust = trusted)]
pub async fn azure_incident_config_changes(
    host: &Host,
    window: &str,
    env: String,
    since: String,
) -> IdeResult<AzConfigChanges> {
    let (config, client) = load(host, window).await?;
    incident::config_changes(&client, &config, config.env(&env)?, &since, &CancellationToken::new()).await
}

/// What the project runs locally: its .NET projects, launch profiles, settings files and the
/// resources of its Aspire AppHost. Values that look secret are masked.
#[command(trust = trusted)]
pub async fn azure_local_setup(host: &Host, window: &str) -> IdeResult<AzLocalSetup> {
    let root = host.project(window)?.root.clone();
    blocking(move || Ok(local::setup(&root))).await
}

/// Which of `urls` answer on this machine; a URL of another host never does.
#[command(trust = trusted)]
pub async fn azure_local_probe(host: &Host, window: &str, urls: Vec<String>) -> IdeResult<Vec<AzLocalProbe>> {
    // Only for a window with a project: the machine it probes is the project host.
    host.project(window)?;
    blocking(move || Ok(local::probe(&urls))).await
}

/// The request that started an operation of the environment, to send it again locally: its
/// method and URL, never a header that carries a credential.
#[command(trust = trusted)]
pub async fn azure_replay_request(
    host: &Host,
    window: &str,
    env: String,
    operation_id: String,
) -> IdeResult<AzReplayRequest> {
    let (config, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    let environment = config.env(&env)?;
    let component = resources::of_kind(&client, &config, environment, AzResourceKind::AppInsights, &cancel)
        .await?
        .into_iter()
        .next()
        .map(|r| r.id)
        .ok_or_else(|| IdeError::not_found(format!("{} has no Application Insights", environment.title())))?;
    local::replay_request(&client, &component, &operation_id, &cancel).await
}

ide_command::domain!(
    azure_incident:
    azure_incident_config_changes,
    azure_incident_list,
    azure_incident_read,
    azure_incident_start,
    azure_incident_update,
    azure_incident_write_up,
    azure_local_probe,
    azure_local_setup,
    azure_replay_request,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_incident_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in [
            "azure_incident_config_changes",
            "azure_incident_list",
            "azure_incident_read",
            "azure_incident_start",
            "azure_incident_update",
            "azure_incident_write_up",
            "azure_local_probe",
            "azure_local_setup",
            "azure_replay_request",
        ] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
    }
}
