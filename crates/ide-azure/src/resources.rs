//! Resource groups and resources (ARM `2021-04-01`), what kind each resource is, and the
//! overview of every environment.

use crate::client::{AzClient, all};
use crate::config::{AzureConfig, AzureEnvironment, is_guid, subscription_and_group};
use crate::json::text;
use crate::model::{AzEnvOverview, AzOverview, AzResource, AzResourceGroup, AzResourceKind};
use crate::{apps, monitor, now_rfc3339};
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde_json::Value;
use std::collections::HashMap;

pub const API: &str = "2021-04-01";

/// The kind of an ARM resource type, such as `Microsoft.App/containerApps`.
pub fn classify(type_: &str) -> AzResourceKind {
    match type_.to_ascii_lowercase().as_str() {
        "microsoft.app/containerapps" => AzResourceKind::ContainerApp,
        "microsoft.app/managedenvironments" => AzResourceKind::ContainerAppEnvironment,
        "microsoft.insights/components" => AzResourceKind::AppInsights,
        "microsoft.operationalinsights/workspaces" => AzResourceKind::LogAnalytics,
        "microsoft.appconfiguration/configurationstores" => AzResourceKind::AppConfiguration,
        "microsoft.keyvault/vaults" => AzResourceKind::KeyVault,
        "microsoft.servicebus/namespaces" => AzResourceKind::ServiceBus,
        "microsoft.dbforpostgresql/flexibleservers" | "microsoft.dbforpostgresql/servers" => AzResourceKind::Postgres,
        "microsoft.containerregistry/registries" => AzResourceKind::Registry,
        "microsoft.cache/redis" | "microsoft.cache/redisenterprise" => AzResourceKind::Redis,
        "microsoft.storage/storageaccounts" => AzResourceKind::Storage,
        _ => AzResourceKind::Other,
    }
}

/// The resource type of an ARM id (`microsoft.app/containerapps`), from its last `providers`
/// segment; empty when it has none.
pub fn type_of_id(id: &str) -> String {
    let parts: Vec<&str> = id.split('/').filter(|p| !p.is_empty()).collect();
    match parts.iter().rposition(|p| p.eq_ignore_ascii_case("providers")) {
        Some(i) if i + 2 < parts.len() => format!("{}/{}", parts[i + 1], parts[i + 2]),
        _ => String::new(),
    }
}

pub fn parse_resource(v: &Value) -> AzResource {
    let id = text(v, "/id");
    let type_ = text(v, "/type");
    AzResource {
        resource_group: subscription_and_group(&id).map(|(_, rg)| rg.to_owned()).unwrap_or_default(),
        name: text(v, "/name"),
        kind: classify(&type_),
        type_,
        location: text(v, "/location"),
        id,
    }
}

/// The environment a resource group's name suggests, by a `-`, `_` or `.` separated part.
pub fn suggest_env(group: &str) -> Option<String> {
    let lower = group.to_ascii_lowercase();
    let parts: Vec<&str> = lower.split(['-', '_', '.']).collect();
    ENV_WORDS.iter().find(|(_, words)| parts.iter().any(|p| words.contains(p))).map(|(env, _)| (*env).to_owned())
}

/// Environments and the name parts that suggest them, the most specific first.
const ENV_WORDS: &[(&str, &[&str])] = &[
    ("nonprod", &["nonprod", "np", "nprd", "nonprd", "nonproduction"]),
    ("prod", &["prod", "prd", "production", "live", "prod01"]),
    ("staging", &["staging", "stage", "stg"]),
    ("uat", &["uat", "acc", "acceptance", "preprod"]),
    ("test", &["test", "tst", "qa", "test01"]),
    ("dev", &["dev", "development", "dev01", "develop"]),
];

/// The subscription's resource groups and how many resources each has.
pub async fn resource_groups(
    client: &AzClient,
    subscription: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzResourceGroup>> {
    if !is_guid(subscription) {
        return Err(IdeError::invalid(format!("\"{subscription}\" is not a subscription id")));
    }
    let groups_path = format!("/subscriptions/{subscription}/resourcegroups");
    let resources_path = format!("/subscriptions/{subscription}/resources");
    let (groups, resources) = futures::join!(
        client.arm_list(&groups_path, API, &[], cancel),
        client.arm_list(&resources_path, API, &[], cancel)
    );
    let mut counts: HashMap<String, u32> = HashMap::new();
    // The counts are a hint: without them the groups are still worth showing.
    for r in resources.unwrap_or_default() {
        if let Some((_, rg)) = subscription_and_group(&text(&r, "/id")) {
            *counts.entry(rg.to_lowercase()).or_default() += 1;
        }
    }
    let mut out: Vec<AzResourceGroup> = groups?
        .iter()
        .map(|g| {
            let name = text(g, "/name");
            AzResourceGroup {
                location: text(g, "/location"),
                resources: counts.get(&name.to_lowercase()).copied().unwrap_or(0),
                suggested_env: suggest_env(&name),
                name,
            }
        })
        .collect();
    out.sort_by_key(|g| g.name.to_lowercase());
    Ok(out)
}

/// The resources of one resource group, by name.
pub async fn in_group(
    client: &AzClient,
    subscription: &str,
    group: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzResource>> {
    let path = format!("/subscriptions/{subscription}/resourceGroups/{group}/resources");
    let mut out: Vec<AzResource> = client.arm_list(&path, API, &[], cancel).await?.iter().map(parse_resource).collect();
    out.sort_by_key(|r| r.name.to_lowercase());
    Ok(out)
}

/// The resources of every resource group of `env`; fails when none of the groups could be read.
pub async fn in_env(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzResource>> {
    let subscription = config.subscription_of(env).to_owned();
    let reads = env
        .resource_groups
        .iter()
        .map(|g| {
            let (client, subscription, group, cancel) =
                (client.clone(), subscription.clone(), g.clone(), cancel.clone());
            async move { in_group(&client, &subscription, &group, &cancel).await }
        })
        .collect();
    crate::client::gather("resource groups", all(reads).await)
}

/// The resources of `env` of one kind.
pub async fn of_kind(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    kind: AzResourceKind,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzResource>> {
    Ok(in_env(client, config, env, cancel).await?.into_iter().filter(|r| r.kind == kind).collect())
}

/// Every environment's resources, container apps and health, read in parallel. What fails is
/// reported in that environment's `errors`.
pub async fn overview(client: &AzClient, config: &AzureConfig, cancel: &CancellationToken) -> IdeResult<AzOverview> {
    let reads = config
        .environments
        .iter()
        .map(|env| {
            let (client, subscription, env, cancel) =
                (client.clone(), config.subscription_of(env).to_owned(), env.clone(), cancel.clone());
            async move { env_overview(&client, &subscription, &env, &cancel).await }
        })
        .collect();
    let environments = all(reads).await;
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    Ok(AzOverview { environments, fetched_at: now_rfc3339() })
}

async fn env_overview(
    client: &AzClient,
    subscription: &str,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> AzEnvOverview {
    let mut errors = Vec::new();
    let reads = env
        .resource_groups
        .iter()
        .map(|g| {
            let (client, subscription, group, cancel) =
                (client.clone(), subscription.to_owned(), g.clone(), cancel.clone());
            async move {
                let resources = in_group(&client, &subscription, &group, &cancel).await;
                let apps = apps::in_group(&client, &subscription, &group, &cancel).await;
                (group, resources, apps)
            }
        })
        .collect();
    let mut resources = Vec::new();
    let mut found_apps = Vec::new();
    for (group, r, a) in all(reads).await {
        match r {
            Ok(r) => resources.extend(r),
            Err(e) => errors.push(format!("Resource group {group}: {}", e.message)),
        }
        match a {
            Ok(a) => found_apps.extend(a),
            Err(e) => errors.push(format!("Container apps in {group}: {}", e.message)),
        }
    }
    let summaries = found_apps.iter().map(|a| apps::summary_of(a, &env.name)).collect::<Vec<_>>();
    let reads = summaries
        .into_iter()
        .map(|summary| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move {
                let revisions = apps::revisions(&client, &summary.id, &cancel).await;
                (summary, revisions)
            }
        })
        .collect();
    let mut apps_out = Vec::new();
    for (mut summary, revisions) in all(reads).await {
        match revisions {
            Ok(r) => summary.revisions = r.into_iter().filter(|r| r.active).collect(),
            Err(e) => errors.push(format!("Revisions of {}: {}", summary.name, e.message)),
        }
        apps_out.push(summary);
    }
    apps_out.sort_by_key(|a| a.name.to_lowercase());

    let insights = resources.iter().find(|r| r.kind == AzResourceKind::AppInsights).map(|r| r.id.clone());
    let health = match insights {
        Some(component) => match monitor::health(client, &component, cancel).await {
            Ok(h) => Some(h),
            Err(e) => {
                errors.push(format!("Health: {}", e.message));
                None
            }
        },
        None => None,
    };
    AzEnvOverview {
        name: env.name.clone(),
        label: env.title().to_owned(),
        prod: env.prod,
        resource_groups: env.resource_groups.clone(),
        resources,
        apps: apps_out,
        health,
        errors,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn classifies_resource_types() {
        assert_eq!(classify("Microsoft.App/containerApps"), AzResourceKind::ContainerApp);
        assert_eq!(classify("Microsoft.App/managedEnvironments"), AzResourceKind::ContainerAppEnvironment);
        assert_eq!(classify("microsoft.insights/components"), AzResourceKind::AppInsights);
        assert_eq!(classify("Microsoft.DBforPostgreSQL/flexibleServers"), AzResourceKind::Postgres);
        assert_eq!(classify("Microsoft.Web/sites"), AzResourceKind::Other);
    }

    #[test]
    fn parses_a_resource() {
        let v = json!({
            "id": "/subscriptions/s/resourceGroups/rg-shop-dev/providers/Microsoft.KeyVault/vaults/kv-shop-dev",
            "name": "kv-shop-dev",
            "type": "Microsoft.KeyVault/vaults",
            "location": "westeurope",
            "tags": {}
        });
        let r = parse_resource(&v);
        assert_eq!(r.kind, AzResourceKind::KeyVault);
        assert_eq!(r.resource_group, "rg-shop-dev");
        assert_eq!(r.name, "kv-shop-dev");
        assert_eq!(r.type_, "Microsoft.KeyVault/vaults");
    }

    #[test]
    fn reads_the_type_of_an_id() {
        let id = "/subscriptions/s/resourcegroups/rg/providers/microsoft.app/containerapps/ca-shop-api";
        assert_eq!(type_of_id(id), "microsoft.app/containerapps");
        assert_eq!(type_of_id("/subscriptions/s/resourcegroups/rg"), "");
    }

    #[test]
    fn suggests_an_environment_from_a_group_name() {
        assert_eq!(suggest_env("rg-shop-dev").as_deref(), Some("dev"));
        assert_eq!(suggest_env("RG_Shop_PRD_weu").as_deref(), Some("prod"));
        assert_eq!(suggest_env("shop.tst").as_deref(), Some("test"));
        assert_eq!(suggest_env("rg-shop-uat").as_deref(), Some("uat"));
        assert_eq!(suggest_env("rg-developers"), None);
        assert_eq!(suggest_env("rg-shared"), None);
    }
}
