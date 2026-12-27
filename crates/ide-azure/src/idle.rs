//! What runs and costs without doing anything: public IP addresses nothing uses, disks attached to
//! nothing, App Service plans without an app, and how many requests each app's role answered in
//! the last 7 days (the Cost page adds stopped and scaled-to-nothing apps from the overview).
//!
//! Only the resource types an environment has are listed, and the answer is kept for 30 minutes.

use crate::client::{AzClient, all};
use crate::config::AzureConfig;
use crate::json::{as_number, cell_text, count32, opt_text, text};
use crate::model::AzResourceKind;
use crate::{monitor, now_rfc3339, resources};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeResult};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::{Duration, Instant};

const IP_API: &str = "2023-09-01";
const DISK_API: &str = "2023-04-02";
const PLAN_API: &str = "2023-01-01";
const KEEP_FOR: Duration = Duration::from_secs(30 * 60);
const REFRESH_AFTER: Duration = Duration::from_secs(5 * 60);
/// 7 days, in minutes.
const WEEK_MINUTES: u32 = 7 * 24 * 60;
const REQUESTS_QUERY: &str =
    "requests | where timestamp > ago(7d) | summarize requests = count() by role = cloud_RoleName | take 500";

static READS: LazyLock<Mutex<HashMap<String, (Instant, AzIdleReport)>>> = LazyLock::new(Default::default);

/// Why a resource looks idle.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AzIdleReason {
    /// A public IP address no network interface, load balancer or gateway uses.
    UnusedPublicIp { sku: Option<String> },
    /// A managed disk attached to no machine.
    UnattachedDisk { size_gb: u32, sku: Option<String> },
    /// An App Service plan without an app.
    EmptyPlan { sku: Option<String> },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzIdle {
    pub id: String,
    pub name: String,
    pub environment: String,
    pub resource_group: String,
    pub reason: AzIdleReason,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRoleCount {
    /// `cloud_RoleName` as Application Insights recorded it.
    pub role: String,
    pub requests: u64,
}

/// The requests of one environment's roles over the last 7 days.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzEnvRequests {
    pub environment: String,
    /// They were read: the environment has Application Insights and it answered.
    pub read: bool,
    pub roles: Vec<AzRoleCount>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzIdleReport {
    pub findings: Vec<AzIdle>,
    pub requests: Vec<AzEnvRequests>,
    pub fetched_at: String,
    pub errors: Vec<String>,
}

fn sku(v: &Value) -> Option<String> {
    opt_text(v, "/sku/name").or_else(|| opt_text(v, "/sku/tier"))
}

/// The resource group of an id.
fn group_of(id: &str) -> String {
    crate::config::subscription_and_group(id).map(|(_, g)| g.to_owned()).unwrap_or_default()
}

/// A public IP address nothing uses; `None` when something does.
pub fn unused_ip(v: &Value, env: &str) -> Option<AzIdle> {
    let used = ["/properties/ipConfiguration", "/properties/natGateway", "/properties/linkedPublicIPAddress"]
        .iter()
        .any(|p| v.pointer(p).is_some_and(|x| !x.is_null()));
    if used {
        return None;
    }
    let id = text(v, "/id");
    Some(AzIdle {
        name: text(v, "/name"),
        environment: env.to_owned(),
        resource_group: group_of(&id),
        reason: AzIdleReason::UnusedPublicIp { sku: sku(v) },
        id,
    })
}

/// A disk attached to nothing; `None` when it is attached.
pub fn unattached_disk(v: &Value, env: &str) -> Option<AzIdle> {
    let state = text(v, "/properties/diskState");
    let attached = v.pointer("/managedBy").is_some_and(|m| m.as_str().is_some_and(|s| !s.is_empty()));
    if attached || !(state.is_empty() || state.eq_ignore_ascii_case("Unattached")) {
        return None;
    }
    let id = text(v, "/id");
    Some(AzIdle {
        name: text(v, "/name"),
        environment: env.to_owned(),
        resource_group: group_of(&id),
        reason: AzIdleReason::UnattachedDisk { size_gb: count32(v, "/properties/diskSizeGB"), sku: sku(v) },
        id,
    })
}

/// An App Service plan without an app; `None` when it has one.
pub fn empty_plan(v: &Value, env: &str) -> Option<AzIdle> {
    if v.pointer("/properties/numberOfSites").and_then(as_number).is_none_or(|n| n > 0.0) {
        return None;
    }
    let id = text(v, "/id");
    Some(AzIdle {
        name: text(v, "/name"),
        environment: env.to_owned(),
        resource_group: group_of(&id),
        reason: AzIdleReason::EmptyPlan { sku: sku(v) },
        id,
    })
}

/// The role counts of the requests query.
pub fn parse_role_counts(table: &monitor::KqlTable) -> Vec<AzRoleCount> {
    let at = |name: &str| table.columns.iter().position(|(n, _)| n == name);
    let (role, requests) = (at("role"), at("requests"));
    let mut out: Vec<AzRoleCount> = table
        .rows
        .iter()
        .map(|r| AzRoleCount {
            role: role.and_then(|i| r.get(i)).map(cell_text).unwrap_or_default(),
            requests: requests.and_then(|i| r.get(i)).and_then(as_number).map_or(0, |n| n.max(0.0) as u64),
        })
        .collect();
    out.sort_by_key(|r| std::cmp::Reverse(r.requests));
    out
}

/// What one environment has that looks idle, and its roles' requests.
async fn env_idle(
    client: &AzClient,
    config: &AzureConfig,
    env: &crate::config::AzureEnvironment,
    cancel: &CancellationToken,
) -> (Vec<AzIdle>, AzEnvRequests, Vec<String>) {
    let mut errors = Vec::new();
    let mut findings = Vec::new();
    let found = match resources::in_env(client, config, env, cancel).await {
        Ok(found) => found,
        Err(e) => {
            errors.push(format!("{}: {}", env.title(), e.message));
            Vec::new()
        }
    };
    let subscription = config.subscription_of(env);
    // Only the types the environment has, per resource group.
    let mut lists: Vec<(String, &'static str, &'static str)> = Vec::new();
    for r in &found {
        let provider = match r.type_.to_ascii_lowercase().as_str() {
            "microsoft.network/publicipaddresses" => Some(("Microsoft.Network/publicIPAddresses", IP_API)),
            "microsoft.compute/disks" => Some(("Microsoft.Compute/disks", DISK_API)),
            "microsoft.web/serverfarms" => Some(("Microsoft.Web/serverfarms", PLAN_API)),
            _ => None,
        };
        if let Some((provider, api)) = provider {
            let path =
                format!("/subscriptions/{subscription}/resourceGroups/{}/providers/{provider}", r.resource_group);
            if !lists.iter().any(|(p, _, _)| p.eq_ignore_ascii_case(&path)) {
                lists.push((path, provider, api));
            }
        }
    }
    for (path, provider, api) in &lists {
        match client.arm_list(path, api, &[], cancel).await {
            Ok(list) => findings.extend(list.iter().filter_map(|v| match *provider {
                "Microsoft.Network/publicIPAddresses" => unused_ip(v, &env.name),
                "Microsoft.Compute/disks" => unattached_disk(v, &env.name),
                _ => empty_plan(v, &env.name),
            })),
            Err(e) if e.kind == ErrorKind::Cancelled => break,
            Err(e) => errors.push(format!("{provider} in {}: {}", env.title(), e.message)),
        }
    }
    let insights = found.iter().find(|r| r.kind == AzResourceKind::AppInsights).map(|r| r.id.clone());
    let requests = match insights {
        None => AzEnvRequests { environment: env.name.clone(), read: false, roles: Vec::new(), error: None },
        Some(component) => match monitor::query(client, &component, REQUESTS_QUERY, WEEK_MINUTES, cancel).await {
            Ok(table) => AzEnvRequests {
                environment: env.name.clone(),
                read: true,
                roles: parse_role_counts(&table),
                error: None,
            },
            Err(e) => {
                AzEnvRequests { environment: env.name.clone(), read: false, roles: Vec::new(), error: Some(e.message) }
            }
        },
    };
    (findings, requests, errors)
}

/// Idle resources and the last week's requests of every environment, kept for 30 minutes.
pub async fn idle(
    client: &AzClient,
    config: &AzureConfig,
    refresh: bool,
    cancel: &CancellationToken,
) -> IdeResult<AzIdleReport> {
    let key = format!(
        "{}|{}",
        client.tenant().unwrap_or_default(),
        config
            .environments
            .iter()
            .map(|e| format!("{}:{}", config.subscription_of(e), e.resource_groups.join(",")))
            .collect::<Vec<_>>()
            .join(";")
            .to_lowercase()
    );
    if let Some((at, report)) = READS.lock().get(&key)
        && at.elapsed() < KEEP_FOR
        && !(refresh && at.elapsed() > REFRESH_AFTER)
    {
        return Ok(report.clone());
    }
    let reads = config
        .environments
        .iter()
        .map(|env| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move { env_idle(&client, config, env, &cancel).await }
        })
        .collect();
    let mut report =
        AzIdleReport { findings: Vec::new(), requests: Vec::new(), fetched_at: now_rfc3339(), errors: Vec::new() };
    for (findings, requests, errors) in all(reads).await {
        report.findings.extend(findings);
        report.requests.push(requests);
        report.errors.extend(errors);
    }
    if cancel.is_cancelled() {
        return Err(ide_core::IdeError::cancelled());
    }
    READS.lock().insert(key, (Instant::now(), report.clone()));
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const RG: &str = "/subscriptions/s/resourceGroups/rg-dev/providers";

    #[test]
    fn finds_unused_public_ips() {
        let free = json!({"id": format!("{RG}/Microsoft.Network/publicIPAddresses/pip-old"), "name": "pip-old",
            "sku": {"name": "Standard"}, "properties": {"ipAddress": "203.0.113.7"}});
        let idle = unused_ip(&free, "dev").unwrap();
        assert_eq!((idle.name.as_str(), idle.resource_group.as_str()), ("pip-old", "rg-dev"));
        assert_eq!(idle.reason, AzIdleReason::UnusedPublicIp { sku: Some("Standard".into()) });
        let used = json!({"id": "x", "properties": {"ipConfiguration": {"id": "/nic/ipconfig1"}}});
        assert!(unused_ip(&used, "dev").is_none());
        let nat = json!({"id": "x", "properties": {"natGateway": {"id": "/nat"}}});
        assert!(unused_ip(&nat, "dev").is_none());
    }

    #[test]
    fn finds_unattached_disks() {
        let free = json!({"id": format!("{RG}/Microsoft.Compute/disks/d1"), "name": "d1", "sku": {"name": "Premium_LRS"},
            "properties": {"diskState": "Unattached", "diskSizeGB": 128}});
        let idle = unattached_disk(&free, "dev").unwrap();
        assert_eq!(idle.reason, AzIdleReason::UnattachedDisk { size_gb: 128, sku: Some("Premium_LRS".into()) });
        let attached = json!({"id": "x", "managedBy": "/vm/1", "properties": {"diskState": "Attached"}});
        assert!(unattached_disk(&attached, "dev").is_none());
        let reserved = json!({"id": "x", "properties": {"diskState": "Reserved"}});
        assert!(unattached_disk(&reserved, "dev").is_none());
    }

    #[test]
    fn finds_empty_plans() {
        let empty = json!({"id": format!("{RG}/Microsoft.Web/serverfarms/plan"), "name": "plan", "sku": {"name": "P1v3"},
            "properties": {"numberOfSites": 0}});
        assert_eq!(empty_plan(&empty, "dev").unwrap().reason, AzIdleReason::EmptyPlan { sku: Some("P1v3".into()) });
        assert!(empty_plan(&json!({"properties": {"numberOfSites": 2}}), "dev").is_none());
        assert!(empty_plan(&json!({"properties": {}}), "dev").is_none());
    }

    #[test]
    fn reads_role_counts_most_first() {
        let table = monitor::KqlTable {
            columns: vec![("role".into(), "string".into()), ("requests".into(), "long".into())],
            rows: vec![vec![json!("bff"), json!(12)], vec![json!("api"), json!(340)]],
        };
        let counts = parse_role_counts(&table);
        assert_eq!(counts[0], AzRoleCount { role: "api".into(), requests: 340 });
        assert_eq!(counts[1].requests, 12);
    }
}
