//! The Azure view's operations pages beyond round one: alert processing rules (silences) and an
//! alert rule in full, identities, PIM roles at every scope and the access audit, the cost report
//! with budgets and idle resources, and Azure DevOps log pages, earlier attempts and service
//! connections.
//!
//! Everything here only reads. Silencing, activating a role or approving is an `az` command the
//! UI shows and runs in the terminal after the person said yes.

use super::azure::load;
use super::azure_devops::org_client;
use crate::Host;
use ide_azure::access::{self, AzAccessAudit, AzAccessRoles, AzIdentities};
use ide_azure::alerting::{self, AzAlertRuleDetail, AzSilences};
use ide_azure::idle::{self, AzIdleReport};
use ide_azure::spend::{self, AzCostReport};
use ide_azure_devops::endpoints::{self, AdoServiceConnection};
use ide_azure_devops::run_detail::{self, AdoAttempt, AdoLogPage};
use ide_command::command;
use ide_core::{CancellationToken, IdeResult};
use std::collections::HashMap;

/// Lines of a log page when the UI does not say.
const LOG_PAGE_LINES: u32 = 1_000;

/// The alert processing rules of the environments' subscriptions: silences and their schedules.
#[command(trust = trusted)]
pub async fn azure_silences(host: &Host, window: &str) -> IdeResult<AzSilences> {
    let (config, client) = load(host, window).await?;
    alerting::silences(&client, &config, &CancellationToken::new()).await
}

/// One alert rule in full: its condition, scopes, action groups (names only) and the firings of
/// the last 30 days.
#[command(trust = trusted)]
pub async fn azure_alert_rule(host: &Host, window: &str, rule_id: String) -> IdeResult<AzAlertRuleDetail> {
    let (config, client) = load(host, window).await?;
    alerting::rule(&client, &config, &rule_id, &CancellationToken::new()).await
}

/// The signed-in user's eligible and active PIM roles at every scope of the project, also those
/// that come through a group.
#[command(trust = trusted)]
pub async fn azure_access_roles(host: &Host, window: &str) -> IdeResult<AzAccessRoles> {
    let (config, client) = load(host, window).await?;
    access::roles(&client, &config, &CancellationToken::new()).await
}

/// The managed identities the environments' container apps run as, with their role assignments.
#[command(trust = trusted)]
pub async fn azure_identities(host: &Host, window: &str) -> IdeResult<AzIdentities> {
    let (config, client) = load(host, window).await?;
    access::identities(&client, &config, &CancellationToken::new()).await
}

/// Role assignments given and removed and PIM activations in the project's subscriptions over the
/// last `days`, newest first.
#[command(trust = trusted)]
pub async fn azure_access_audit(host: &Host, window: &str, days: u32) -> IdeResult<AzAccessAudit> {
    let (config, client) = load(host, window).await?;
    let cancel = CancellationToken::new();
    // Name the identities the changes are about, where they are the apps'.
    let principals: HashMap<String, String> = match access::identities(&client, &config, &cancel).await {
        Ok(found) => found
            .identities
            .into_iter()
            .filter(|i| !i.principal_id.is_empty())
            .map(|i| (i.principal_id.to_ascii_lowercase(), i.name))
            .collect(),
        Err(_) => HashMap::new(),
    };
    access::audit(&client, &config, days, &principals, &cancel).await
}

/// This month and last month's cost of the environment's resource groups (`None`: every
/// environment's) by day, resource and service, what moved, the forecast and the budgets. Kept for
/// 30 minutes; `refresh` reads again what is older than 5 minutes. When Cost Management refuses,
/// the last reading comes back marked `stale`.
#[command(trust = trusted)]
pub async fn azure_cost_report(
    host: &Host,
    window: &str,
    env: Option<String>,
    refresh: bool,
) -> IdeResult<AzCostReport> {
    let (config, client) = load(host, window).await?;
    let env = env.as_deref().map(str::trim).filter(|e| !e.is_empty());
    spend::report(&client, &config, env, refresh, &CancellationToken::new()).await
}

/// Unused public IPs and disks, empty App Service plans, and each app role's requests of the last
/// 7 days. Kept for 30 minutes; `refresh` reads again what is older than 5 minutes.
#[command(trust = trusted)]
pub async fn azure_idle(host: &Host, window: &str, refresh: bool) -> IdeResult<AzIdleReport> {
    let (config, client) = load(host, window).await?;
    idle::idle(&client, &config, refresh, &CancellationToken::new()).await
}

/// Lines of one log of a run, from 1: `start_line..=end_line`, or the last page without a start.
#[command(trust = trusted)]
pub async fn ado_run_log_page(
    host: &Host,
    org: String,
    project: String,
    run_id: u32,
    log_id: u32,
    start_line: Option<u32>,
    end_line: Option<u32>,
) -> IdeResult<AdoLogPage> {
    let client = org_client(host, &org, &project)?;
    let cancel = CancellationToken::new();
    run_detail::log_page(&client, project.trim(), run_id, log_id, start_line, end_line, LOG_PAGE_LINES, &cancel).await
}

/// The earlier attempts of a run's stages and jobs that were run again.
#[command(trust = trusted)]
pub async fn ado_run_attempts(host: &Host, org: String, project: String, run_id: u32) -> IdeResult<Vec<AdoAttempt>> {
    let client = org_client(host, &org, &project)?;
    run_detail::attempts(&client, project.trim(), run_id, &CancellationToken::new()).await
}

/// The project's service connections: their kind, subscription and identity; never a secret.
#[command(trust = trusted)]
pub async fn ado_service_connections(
    host: &Host,
    org: String,
    project: String,
) -> IdeResult<Vec<AdoServiceConnection>> {
    let client = org_client(host, &org, &project)?;
    endpoints::connections(&client, project.trim(), &CancellationToken::new()).await
}

ide_command::domain!(
    azure_ops:
    ado_run_attempts,
    ado_run_log_page,
    ado_service_connections,
    azure_access_audit,
    azure_access_roles,
    azure_alert_rule,
    azure_cost_report,
    azure_identities,
    azure_idle,
    azure_silences,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_azure_ops_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in [
            "ado_run_attempts",
            "ado_run_log_page",
            "ado_service_connections",
            "azure_access_audit",
            "azure_access_roles",
            "azure_alert_rule",
            "azure_cost_report",
            "azure_identities",
            "azure_idle",
            "azure_silences",
        ] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
    }
}
