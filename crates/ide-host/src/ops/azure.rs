//! The Azure view (`ide-azure`): the Azure resources of the window's project, as its
//! `.openidea/azure.toml` describes them, read with the project host's `az` sign-in.
//!
//! Every command here only reads from Azure (`azure_save_config` writes the project's file).
//! Changes are `az` commands the UI shows and runs in the terminal after the user confirms.

use super::blocking;
use crate::Host;
use futures::FutureExt;
use ide_azure::config::{self, AzureConfig};
use ide_azure::{
    AzActivity, AzAlerts, AzAppDetail, AzBusNamespace, AzClient, AzConfigCompare, AzConfigRevision, AzCost, AzFailure,
    AzMetricSeries, AzOverview, AzPim, AzPostgresServer, AzRegistry, AzResourceGroup, AzSecretMeta, AzStatus, AzTable,
    AzTrace, activity, alerts, appconfig, apps, auth, cost, keyvault, monitor, pim, postgres, registry, resources,
    servicebus,
};
use ide_command::command;
use ide_core::{CancellationToken, IdeResult, RequestId};

/// The project's Azure settings, if it has any.
async fn settings(host: &Host, window: &str) -> IdeResult<Option<AzureConfig>> {
    let root = host.project(window)?.root.clone();
    blocking(move || config::load(&root)).await
}

/// The project's Azure settings and a client for their tenant; fails when there are none.
pub(crate) async fn load(host: &Host, window: &str) -> IdeResult<(AzureConfig, AzClient)> {
    let config = settings(host, window).await?.ok_or_else(config::missing)?;
    let client = AzClient::new(config.tenant.clone());
    Ok((config, client))
}

/// Every Application Insights component of `env`: a read about the environment asks each one and
/// merges the answers.
pub(crate) async fn insights(
    client: &AzClient,
    config: &AzureConfig,
    env: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<String>> {
    ide_azure::insights::components(client, config, config.env(env)?, cancel).await
}

/// Whether `az` is installed and signed in, the account and its subscriptions.
#[command(trust = trusted)]
pub async fn azure_status(host: &Host, window: &str) -> IdeResult<AzStatus> {
    let tenant = settings(host, window).await.ok().flatten().and_then(|c| c.tenant);
    Ok(auth::status(tenant.as_deref(), &CancellationToken::new()).await)
}

/// The project's `.openidea/azure.toml`; `None` when it has none.
#[command(trust = trusted)]
pub async fn azure_config(host: &Host, window: &str) -> IdeResult<Option<AzureConfig>> {
    settings(host, window).await
}

/// Checks and writes the project's `.openidea/azure.toml`.
#[command(trust = trusted)]
pub async fn azure_save_config(host: &Host, window: &str, config: AzureConfig) -> IdeResult<()> {
    let root = host.project(window)?.root.clone();
    blocking(move || config::save(&root, &config)).await
}

/// The resource groups of a subscription, with the environment each name suggests.
#[command(trust = trusted)]
pub async fn azure_resource_groups(host: &Host, window: &str, subscription: String) -> IdeResult<Vec<AzResourceGroup>> {
    let tenant = settings(host, window).await.ok().flatten().and_then(|c| c.tenant);
    resources::resource_groups(&AzClient::new(tenant), subscription.trim(), &CancellationToken::new()).await
}

/// The project's environments across the subscriptions `az` can read: the subscriptions named
/// like the project's folder, their resource groups, and the environment each name suggests.
#[command(trust = trusted)]
pub async fn azure_discover(host: &Host, window: &str) -> IdeResult<ide_azure::AzDiscovery> {
    let root = host.project(window)?.root.clone();
    let hints: Vec<String> =
        root.ancestors().take(2).filter_map(|p| p.file_name().map(|n| n.to_string_lossy().into_owned())).collect();
    let tenant = settings(host, window).await.ok().flatten().and_then(|c| c.tenant);
    ide_azure::discover::discover(&AzClient::new(tenant), &hints, &CancellationToken::new()).await
}

/// The VPN connections the system manages, for resources that answer only from the company network.
#[command(trust = trusted)]
pub async fn azure_vpns() -> IdeResult<Vec<ide_azure::vpn::AzVpn>> {
    ide_azure::vpn::vpns().await
}

/// Starts connecting the system's VPN service `id`; its client may ask the person to sign in.
#[command(trust = trusted)]
pub async fn azure_vpn_connect(id: String) -> IdeResult<()> {
    ide_azure::vpn::connect(&id).await
}

/// Every environment's resources, container apps and request health; what fails is in that
/// environment's `errors`.
#[command(trust = trusted)]
pub async fn azure_overview(host: &Host, window: &str, request_id: RequestId) -> IdeResult<AzOverview> {
    let (config, client) = load(host, window).await?;
    let cancel = host.begin_project_read_request(window, request_id);
    let result = resources::overview(&client, &config, &cancel).await;
    host.end_request(request_id);
    result
}

/// A container app in full. Environment variables come with their name and source only.
#[command(trust = trusted)]
pub async fn azure_app(host: &Host, window: &str, env: String, name: String) -> IdeResult<AzAppDetail> {
    let (config, client) = load(host, window).await?;
    apps::detail(&client, &config, config.env(&env)?, name.trim(), &CancellationToken::new()).await
}

/// Metrics of a resource over the last `minutes`, one point per `interval_minutes`.
#[command(trust = trusted)]
pub async fn azure_metrics(
    host: &Host,
    window: &str,
    resource_id: String,
    metrics: Vec<String>,
    minutes: u32,
    interval_minutes: u32,
    filter: Option<String>,
) -> IdeResult<Vec<AzMetricSeries>> {
    let (_, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    monitor::metrics(&client, &resource_id, &metrics, minutes, interval_minutes, filter.as_deref(), &cancel).await
}

/// Runs a Kusto query on the environment's Application Insights over the last `minutes`.
#[command(trust = trusted)]
pub async fn azure_query(
    host: &Host,
    window: &str,
    env: String,
    query: String,
    minutes: u32,
    request_id: RequestId,
) -> IdeResult<AzTable> {
    let (config, client) = load(host, window).await?;
    let cancel = host.begin_project_read_request(window, request_id);
    let result = async {
        let components = insights(&client, &config, &env, &cancel).await?;
        let reads =
            components.iter().map(|c| monitor::table(&client, c, &query, minutes, &cancel).map(|r| r.map(|t| vec![t])));
        let tables = ide_azure::client::gather("Application Insights", futures::future::join_all(reads).await)?;
        IdeResult::<AzTable>::Ok(ide_azure::insights::merge_tables(tables))
    }
    .await;
    host.end_request(request_id);
    result
}

/// The environment's failed requests over the last `minutes`, the most frequent first.
#[command(trust = trusted)]
pub async fn azure_failures(host: &Host, window: &str, env: String, minutes: u32) -> IdeResult<Vec<AzFailure>> {
    let (config, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    let components = insights(&client, &config, &env, &cancel).await?;
    let reads = components.iter().map(|c| monitor::failures(&client, c, minutes, &cancel).map(|r| r.map(|f| vec![f])));
    let lists = ide_azure::client::gather("Application Insights", futures::future::join_all(reads).await)?;
    Ok(ide_azure::insights::merge_failures(lists))
}

/// Everything Application Insights recorded for one operation, in time order.
#[command(trust = trusted)]
pub async fn azure_trace(host: &Host, window: &str, env: String, operation_id: String) -> IdeResult<AzTrace> {
    let (config, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    let components = insights(&client, &config, &env, &cancel).await?;
    let reads =
        components.iter().map(|c| monitor::trace(&client, c, &operation_id, &cancel).map(|r| r.map(|t| vec![t])));
    let traces = ide_azure::client::gather("Application Insights", futures::future::join_all(reads).await)?;
    Ok(ide_azure::insights::merge_traces(operation_id.trim(), traces))
}

/// Alerts fired on the environments' resources in the last 7 days, and the rules scoped to them.
#[command(trust = trusted)]
pub async fn azure_alerts(host: &Host, window: &str) -> IdeResult<AzAlerts> {
    let (config, client) = load(host, window).await?;
    alerts::alerts(&client, &config, &CancellationToken::new()).await
}

/// Who changed what in the environment in the last `hours`, newest first.
#[command(trust = trusted)]
pub async fn azure_activity(host: &Host, window: &str, env: String, hours: u32) -> IdeResult<Vec<AzActivity>> {
    let (config, client) = load(host, window).await?;
    activity::activity(&client, &config, config.env(&env)?, hours, &CancellationToken::new()).await
}

/// App Configuration keys of `envs` side by side. What looks secret is masked; a Key Vault
/// reference shows its secret's URI only.
#[command(trust = trusted)]
pub async fn azure_config_keys(host: &Host, window: &str, envs: Vec<String>) -> IdeResult<AzConfigCompare> {
    let (config, client) = load(host, window).await?;
    appconfig::keys(&client, &config, &envs, &CancellationToken::new()).await
}

/// The revisions of one App Configuration key (`label` `None`: the one without a label).
#[command(trust = trusted)]
pub async fn azure_config_history(
    host: &Host,
    window: &str,
    env: String,
    key: String,
    label: Option<String>,
) -> IdeResult<Vec<AzConfigRevision>> {
    let (config, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    appconfig::history(&client, &config, config.env(&env)?, &key, label.as_deref(), &cancel).await
}

/// The properties of the environment's Key Vault secrets; never a value.
#[command(trust = trusted)]
pub async fn azure_secrets(host: &Host, window: &str, env: String) -> IdeResult<Vec<AzSecretMeta>> {
    let (config, client) = load(host, window).await?;
    keyvault::secrets(&client, &config, config.env(&env)?, &CancellationToken::new()).await
}

/// The environment's Service Bus topics, subscriptions and queues with their message counts.
#[command(trust = trusted)]
pub async fn azure_service_bus(host: &Host, window: &str, env: String) -> IdeResult<Vec<AzBusNamespace>> {
    let (config, client) = load(host, window).await?;
    servicebus::namespaces(&client, &config, config.env(&env)?, &CancellationToken::new()).await
}

/// The environment's PostgreSQL flexible servers and their databases.
#[command(trust = trusted)]
pub async fn azure_postgres(host: &Host, window: &str, env: String) -> IdeResult<Vec<AzPostgresServer>> {
    let (config, client) = load(host, window).await?;
    postgres::servers(&client, &config, config.env(&env)?, &CancellationToken::new()).await
}

/// A container registry of the project's subscriptions, its repositories and their newest tags.
#[command(trust = trusted)]
pub async fn azure_registry(host: &Host, window: &str, name: String) -> IdeResult<AzRegistry> {
    let (config, client) = load(host, window).await?;
    registry::registry(&client, &config, name.trim(), &CancellationToken::new()).await
}

/// The signed-in user's eligible and active Privileged Identity Management roles.
#[command(trust = trusted)]
pub async fn azure_pim(host: &Host, window: &str) -> IdeResult<AzPim> {
    let (config, client) = load(host, window).await?;
    pim::roles(&client, &config, &CancellationToken::new()).await
}

/// Cost of the month so far for the environment's resource groups (`None`: every environment's).
#[command(trust = trusted)]
pub async fn azure_cost(host: &Host, window: &str, env: Option<String>) -> IdeResult<AzCost> {
    let (config, client) = load(host, window).await?;
    cost::cost(&client, &config, env.as_deref(), &CancellationToken::new()).await
}

ide_command::domain!(
    azure:
    azure_activity,
    azure_alerts,
    azure_app,
    azure_config,
    azure_config_history,
    azure_config_keys,
    azure_cost,
    azure_discover,
    azure_failures,
    azure_metrics,
    azure_overview,
    azure_pim,
    azure_postgres,
    azure_query,
    azure_registry,
    azure_resource_groups,
    azure_save_config,
    azure_secrets,
    azure_service_bus,
    azure_status,
    azure_trace,
    azure_vpn_connect,
    azure_vpns,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_azure_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in [
            "azure_activity",
            "azure_alerts",
            "azure_app",
            "azure_config",
            "azure_config_history",
            "azure_config_keys",
            "azure_cost",
            "azure_failures",
            "azure_metrics",
            "azure_overview",
            "azure_pim",
            "azure_postgres",
            "azure_query",
            "azure_registry",
            "azure_resource_groups",
            "azure_save_config",
            "azure_secrets",
            "azure_service_bus",
            "azure_status",
            "azure_trace",
        ] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
    }
}
