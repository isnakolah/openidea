//! The Azure view's resource pages beyond the overview: a container app's log stream, Service Bus
//! dead letters and the messages the apps exchanged, PostgreSQL Query Store, a registry's pages,
//! image scans and attached artifacts, and the Redis and Storage pages.
//!
//! Everything here reads, except `azure_bus_replay`: replaying a dead letter is a write `az` cannot
//! do, so the host does it, and the UI only calls it from a confirmation that says exactly what it
//! sends where.

use super::azure::{insights, load};
use crate::Host;
use ide_azure::acr::{self, AzImageScans, AzReferrer, AzRepositoryPage, AzTagPage};
use ide_azure::applogs::{self, AzLogBatch, LogRequest};
use ide_azure::busdata::{self, AzBusEntity, AzBusTraffic, AzDeadLetters, AzReplayResult};
use ide_azure::datastores::{self, AzRedis, AzStorage};
use ide_azure::pgstats::{self, AzPgInsights};
use ide_command::command;
use ide_core::{CancellationToken, IdeResult};

/// The longest window the Service Bus traffic is read over: a week.
const MAX_TRAFFIC_MINUTES: u32 = 7 * 24 * 60;

/// The next batch of a container app's console and system logs from its environment's Log
/// Analytics workspace: the newest lines of the last 30 minutes without `since`, else the lines
/// that arrived after that cursor. Optionally of one revision and replica.
#[command(trust = trusted)]
pub async fn azure_app_logs(
    host: &Host,
    window: &str,
    env: String,
    name: String,
    since: Option<String>,
    revision: Option<String>,
    replica: Option<String>,
) -> IdeResult<AzLogBatch> {
    let (config, client) = load(host, window).await?;
    let request = LogRequest {
        app: name.trim(),
        since: since.as_deref(),
        revision: revision.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        replica: replica.as_deref().map(str::trim).filter(|s| !s.is_empty()),
    };
    applogs::batch(&client, &config, config.env(&env)?, request, &CancellationToken::new()).await
}

/// The first `max` dead letters of a queue or subscription (at most 50), each locked for a moment
/// and unlocked again. Bodies and property values come only with `bodies`.
#[command(trust = trusted)]
pub async fn azure_bus_dead_letters(
    host: &Host,
    window: &str,
    entity: AzBusEntity,
    max: u32,
    bodies: bool,
) -> IdeResult<AzDeadLetters> {
    let (_, client) = load(host, window).await?;
    busdata::dead_letters(&client, &entity, max, bodies, &CancellationToken::new()).await
}

/// Sends a copy of one dead letter to its queue, or to its subscription's topic, and completes the
/// dead letter once the copy was accepted. A write: the UI calls it only after the person confirmed.
#[command(trust = trusted)]
pub async fn azure_bus_replay(
    host: &Host,
    window: &str,
    entity: AzBusEntity,
    sequence_number: u64,
) -> IdeResult<AzReplayResult> {
    let (_, client) = load(host, window).await?;
    busdata::replay(&client, &entity, sequence_number, &CancellationToken::new()).await
}

/// The Service Bus messages the environment's apps sent, received and processed over the last
/// `minutes`, as every Application Insights component of the environment recorded them.
#[command(trust = trusted)]
pub async fn azure_bus_traffic(host: &Host, window: &str, env: String, minutes: u32) -> IdeResult<AzBusTraffic> {
    let (config, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    let minutes = minutes.clamp(5, MAX_TRAFFIC_MINUTES);
    let components = insights(&client, &config, &env, &cancel).await?;
    let tables = ide_azure::insights::query_all(&client, &components, busdata::TRAFFIC_QUERY, minutes, &cancel).await?;
    Ok(busdata::traffic(minutes, &tables))
}

/// A PostgreSQL server's slowest queries and logged errors over the last day, from the workspace
/// its diagnostic settings send them to; or what to turn on. Kept 10 minutes unless `refresh`.
#[command(trust = trusted)]
pub async fn azure_postgres_insights(
    host: &Host,
    window: &str,
    env: String,
    server: String,
    refresh: bool,
) -> IdeResult<AzPgInsights> {
    let (config, client) = load(host, window).await?;
    pgstats::insights(&client, &config, config.env(&env)?, server.trim(), refresh, &CancellationToken::new()).await
}

/// A page of a registry's repositories, after `last`.
#[command(trust = trusted)]
pub async fn azure_registry_repositories(
    host: &Host,
    window: &str,
    name: String,
    last: Option<String>,
) -> IdeResult<AzRepositoryPage> {
    let (config, client) = load(host, window).await?;
    acr::repositories(&client, &config, name.trim(), last.as_deref(), &CancellationToken::new()).await
}

/// A page of a repository's tags, newest first, after the tag `last`.
#[command(trust = trusted)]
pub async fn azure_registry_tags(
    host: &Host,
    window: &str,
    name: String,
    repository: String,
    last: Option<String>,
) -> IdeResult<AzTagPage> {
    let (config, client) = load(host, window).await?;
    acr::tags(&client, &config, name.trim(), repository.trim(), last.as_deref(), &CancellationToken::new()).await
}

/// What Microsoft Defender for Cloud found in the registry's images. Kept 15 minutes unless `refresh`.
#[command(trust = trusted)]
pub async fn azure_registry_scans(host: &Host, window: &str, name: String, refresh: bool) -> IdeResult<AzImageScans> {
    let (config, client) = load(host, window).await?;
    acr::scans(&client, &config, name.trim(), refresh, &CancellationToken::new()).await
}

/// The artifacts attached to an image (SBOMs, signatures).
#[command(trust = trusted)]
pub async fn azure_registry_referrers(
    host: &Host,
    window: &str,
    name: String,
    repository: String,
    digest: String,
) -> IdeResult<Vec<AzReferrer>> {
    let (config, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    acr::referrers(&client, &config, name.trim(), repository.trim(), digest.trim(), &cancel).await
}

/// A Redis cache of the environment: its SKU, version and how it is reached. Never a key.
#[command(trust = trusted)]
pub async fn azure_redis(host: &Host, window: &str, env: String, name: String) -> IdeResult<AzRedis> {
    let (config, client) = load(host, window).await?;
    datastores::redis(&client, &config, config.env(&env)?, name.trim(), &CancellationToken::new()).await
}

/// A storage account of the environment and the names of its containers, queues, tables and
/// file shares. Never a blob or a message.
#[command(trust = trusted)]
pub async fn azure_storage(host: &Host, window: &str, env: String, name: String) -> IdeResult<AzStorage> {
    let (config, client) = load(host, window).await?;
    datastores::storage(&client, &config, config.env(&env)?, name.trim(), &CancellationToken::new()).await
}

ide_command::domain!(
    azure_resources:
    azure_app_logs,
    azure_bus_dead_letters,
    azure_bus_replay,
    azure_bus_traffic,
    azure_postgres_insights,
    azure_redis,
    azure_registry_referrers,
    azure_registry_repositories,
    azure_registry_scans,
    azure_registry_tags,
    azure_storage,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_azure_resource_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in [
            "azure_app_logs",
            "azure_bus_dead_letters",
            "azure_bus_replay",
            "azure_bus_traffic",
            "azure_postgres_insights",
            "azure_redis",
            "azure_registry_referrers",
            "azure_registry_repositories",
            "azure_registry_scans",
            "azure_registry_tags",
            "azure_storage",
        ] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
    }
}
