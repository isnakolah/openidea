//! Container apps, their revisions and replicas (`Microsoft.App` `2024-03-01`). Environment
//! variable values and secret values are never read out of the answers.

use crate::appconfig::{looks_secret, value_looks_secret};
use crate::client::{AzClient, all};
use crate::config::{AzureConfig, AzureEnvironment, check_name};
use crate::json::{count32, flag, items, opt_text, text};
use crate::model::{
    AzAppDetail, AzAppSummary, AzEnvSource, AzEnvVar, AzIngress, AzKv, AzReplica, AzReplicaContainer, AzRevision,
    AzScale, AzScaleRule, AzSecretRef,
};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde_json::Value;

pub const API: &str = "2024-03-01";

/// Parts of an app's name that say which environment it is in, not what it is.
const ENV_WORDS: &[&str] = &["dev", "test", "tst", "qa", "uat", "stg", "staging", "prod", "prd", "live", "ca", "app"];

/// The container apps of one resource group, as ARM returns them.
pub async fn in_group(
    client: &AzClient,
    subscription: &str,
    group: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<Value>> {
    let path = format!("/subscriptions/{subscription}/resourceGroups/{group}/providers/Microsoft.App/containerApps");
    client.arm_list(&path, API, &[], cancel).await
}

/// The short part of an app's name that says what it is: its last `-` part that is not the
/// environment, an environment word or a number (`ca-shop-api-dev` in `dev` is `api`).
pub fn role_of(name: &str, env: &str) -> String {
    name.split('-')
        .rev()
        .find(|p| {
            !p.is_empty()
                && !p.eq_ignore_ascii_case(env)
                && !ENV_WORDS.iter().any(|w| p.eq_ignore_ascii_case(w))
                && !p.bytes().all(|b| b.is_ascii_digit())
        })
        .unwrap_or(name)
        .to_owned()
}

/// An app as the overview shows it, without its revisions.
pub fn summary_of(app: &Value, env: &str) -> AzAppSummary {
    let name = text(app, "/name");
    AzAppSummary {
        id: text(app, "/id"),
        role: role_of(&name, env),
        latest_revision: text(app, "/properties/latestRevisionName"),
        running_status: opt_text(app, "/properties/runningStatus")
            .or_else(|| opt_text(app, "/properties/provisioningState"))
            .unwrap_or_default(),
        fqdn: opt_text(app, "/properties/configuration/ingress/fqdn"),
        revisions: Vec::new(),
        name,
    }
}

pub fn parse_revision(v: &Value) -> AzRevision {
    AzRevision {
        name: text(v, "/name"),
        active: flag(v, "/properties/active").unwrap_or(false),
        traffic_weight: count32(v, "/properties/trafficWeight"),
        image: text(v, "/properties/template/containers/0/image"),
        created_time: text(v, "/properties/createdTime"),
        health_state: text(v, "/properties/healthState"),
        provisioning_state: text(v, "/properties/provisioningState"),
        running_state: text(v, "/properties/runningState"),
        replicas: count32(v, "/properties/replicas"),
    }
}

/// Every revision of the app, newest first.
pub async fn revisions(client: &AzClient, app_id: &str, cancel: &CancellationToken) -> IdeResult<Vec<AzRevision>> {
    let mut out: Vec<AzRevision> =
        client.arm_list(&format!("{app_id}/revisions"), API, &[], cancel).await?.iter().map(parse_revision).collect();
    out.sort_by(|a, b| b.created_time.cmp(&a.created_time));
    Ok(out)
}

pub fn parse_replica(v: &Value, revision: &str) -> AzReplica {
    AzReplica {
        name: text(v, "/name"),
        revision: revision.to_owned(),
        created_time: text(v, "/properties/createdTime"),
        running_state: text(v, "/properties/runningState"),
        containers: items(v, "/properties/containers")
            .iter()
            .map(|c| AzReplicaContainer {
                name: text(c, "/name"),
                ready: flag(c, "/ready").unwrap_or(false),
                restart_count: count32(c, "/restartCount"),
            })
            .collect(),
    }
}

async fn replicas(
    client: &AzClient,
    app_id: &str,
    revision: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzReplica>> {
    let path = format!("{app_id}/revisions/{revision}/replicas");
    Ok(client.arm_list(&path, API, &[], cancel).await?.iter().map(|r| parse_replica(r, revision)).collect())
}

pub fn scale_of(app: &Value) -> AzScale {
    let rules = items(app, "/properties/template/scale/rules")
        .iter()
        .map(|rule| {
            let (kind, metadata) = if let Some(custom) = rule.get("custom") {
                (text(custom, "/type"), custom.get("metadata"))
            } else if let Some(http) = rule.get("http") {
                ("http".to_owned(), http.get("metadata"))
            } else if let Some(tcp) = rule.get("tcp") {
                ("tcp".to_owned(), tcp.get("metadata"))
            } else if let Some(queue) = rule.get("azureQueue") {
                ("azureQueue".to_owned(), Some(queue))
            } else {
                (String::new(), None)
            };
            let metadata = metadata
                .and_then(Value::as_object)
                .map(|m| {
                    m.iter()
                        .filter(|(k, v)| !v.is_object() && !v.is_array() && !looks_secret(k))
                        .map(|(k, v)| AzKv { key: k.clone(), value: crate::json::cell_text(v) })
                        .filter(|kv| !value_looks_secret(&kv.value))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            AzScaleRule { name: text(rule, "/name"), kind, metadata }
        })
        .collect();
    AzScale {
        min: count32(app, "/properties/template/scale/minReplicas"),
        max: crate::json::number(app, "/properties/template/scale/maxReplicas").map_or(10, |n| n.max(0.0) as u32),
        rules,
    }
}

pub fn ingress_of(app: &Value) -> Option<AzIngress> {
    let ingress = app.pointer("/properties/configuration/ingress").filter(|i| i.is_object())?;
    Some(AzIngress {
        external: flag(ingress, "/external").unwrap_or(false),
        fqdn: text(ingress, "/fqdn"),
        target_port: count32(ingress, "/targetPort"),
        transport: text(ingress, "/transport"),
    })
}

/// The environment variables of every container: name and source. A `value` is never read.
pub fn env_of(app: &Value) -> Vec<AzEnvVar> {
    let mut out = Vec::new();
    for container in items(app, "/properties/template/containers") {
        let container_name = text(container, "/name");
        for var in items(container, "/env") {
            let source = match opt_text(var, "/secretRef") {
                Some(name) => AzEnvSource::Secret { name },
                None => AzEnvSource::Value,
            };
            out.push(AzEnvVar { container: container_name.clone(), name: text(var, "/name"), source });
        }
    }
    out
}

/// The app's secrets: name and Key Vault reference. A `value` is never read.
pub fn secrets_of(app: &Value) -> Vec<AzSecretRef> {
    items(app, "/properties/configuration/secrets")
        .iter()
        .map(|s| AzSecretRef {
            name: text(s, "/name"),
            key_vault_url: opt_text(s, "/keyVaultUrl"),
            identity: opt_text(s, "/identity"),
        })
        .collect()
}

/// The app named `name` in one of `env`'s resource groups.
async fn find(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<Value> {
    let subscription = config.subscription_of(env);
    for group in &env.resource_groups {
        let path = format!(
            "/subscriptions/{subscription}/resourceGroups/{group}/providers/Microsoft.App/containerApps/{name}"
        );
        match client.arm_get(&path, API, cancel).await {
            Ok(app) => return Ok(app),
            Err(e) if e.kind == ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
    }
    Err(IdeError::not_found(format!("No container app \"{name}\" in {}", env.title())))
}

/// The app in full: every revision, the replicas of the active ones, scale, ingress, and the
/// names and sources of its environment variables and secrets.
pub async fn detail(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzAppDetail> {
    check_name("container app", name)?;
    let app = find(client, config, env, name, cancel).await?;
    let mut summary = summary_of(&app, &env.name);
    let all_revisions = revisions(client, &summary.id, cancel).await?;
    let active: Vec<AzRevision> = all_revisions.iter().filter(|r| r.active).cloned().collect();
    let reads = active
        .iter()
        .map(|r| {
            let (client, id, revision, cancel) = (client.clone(), summary.id.clone(), r.name.clone(), cancel.clone());
            async move { replicas(&client, &id, &revision, &cancel).await }
        })
        .collect();
    let found_replicas = crate::client::gather("replicas", all(reads).await)?;
    summary.revisions = active;
    Ok(AzAppDetail {
        summary,
        revisions: all_revisions,
        replicas: found_replicas,
        scale: scale_of(&app),
        ingress: ingress_of(&app),
        env: env_of(&app),
        secrets: secrets_of(&app),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn app() -> Value {
        json!({
            "id": "/subscriptions/s/resourceGroups/rg-shop-dev/providers/Microsoft.App/containerApps/ca-shop-api-dev",
            "name": "ca-shop-api-dev",
            "properties": {
                "provisioningState": "Succeeded",
                "runningStatus": "Running",
                "latestRevisionName": "ca-shop-api-dev--r7",
                "configuration": {
                    "activeRevisionsMode": "Multiple",
                    "ingress": {"external": true, "fqdn": "ca-shop-api-dev.example.azurecontainerapps.io",
                        "targetPort": 8080, "transport": "Auto"},
                    "secrets": [
                        {"name": "db-password", "keyVaultUrl": "https://kv.vault.azure.net/secrets/db", "identity": "system"},
                        {"name": "plain", "value": "hunter2"}
                    ]
                },
                "template": {
                    "containers": [{
                        "name": "api",
                        "image": "acr.azurecr.io/shop/api:1.4.2",
                        "env": [
                            {"name": "ASPNETCORE_ENVIRONMENT", "value": "Development"},
                            {"name": "DB_PASSWORD", "secretRef": "db-password"}
                        ]
                    }],
                    "scale": {
                        "minReplicas": 1,
                        "maxReplicas": 5,
                        "rules": [
                            {"name": "http", "http": {"metadata": {"concurrentRequests": "50"}}},
                            {"name": "bus", "custom": {"type": "azure-servicebus",
                                "metadata": {"topicName": "orders", "messageCount": "20", "connection": "Endpoint=sb://x;SharedAccessKey=k"},
                                "auth": [{"secretRef": "bus", "triggerParameter": "connection"}]}}
                        ]
                    }
                }
            }
        })
    }

    #[test]
    fn names_the_role_of_an_app() {
        assert_eq!(role_of("ca-shop-api-dev", "dev"), "api");
        assert_eq!(role_of("shop-bff", "test"), "bff");
        assert_eq!(role_of("shop-fe-prod-01", "prod"), "fe");
        assert_eq!(role_of("dev", "dev"), "dev");
    }

    #[test]
    fn summarizes_an_app() {
        let s = summary_of(&app(), "dev");
        assert_eq!(s.name, "ca-shop-api-dev");
        assert_eq!(s.role, "api");
        assert_eq!(s.latest_revision, "ca-shop-api-dev--r7");
        assert_eq!(s.running_status, "Running");
        assert_eq!(s.fqdn.as_deref(), Some("ca-shop-api-dev.example.azurecontainerapps.io"));
    }

    #[test]
    fn never_reads_values_of_variables_or_secrets() {
        let env = env_of(&app());
        assert_eq!(env[0].source, AzEnvSource::Value);
        assert_eq!(env[1].source, AzEnvSource::Secret { name: "db-password".into() });
        let secrets = secrets_of(&app());
        assert_eq!(secrets[0].key_vault_url.as_deref(), Some("https://kv.vault.azure.net/secrets/db"));
        assert_eq!(secrets[1].key_vault_url, None);
        let shown = serde_json::to_string(&(env, secrets, scale_of(&app()))).unwrap();
        for secret in ["Development", "hunter2", "SharedAccessKey"] {
            assert!(!shown.contains(secret), "{shown}");
        }
    }

    #[test]
    fn reads_scale_and_ingress() {
        let scale = scale_of(&app());
        assert_eq!((scale.min, scale.max), (1, 5));
        assert_eq!(scale.rules[0].kind, "http");
        assert_eq!(scale.rules[0].metadata, [AzKv { key: "concurrentRequests".into(), value: "50".into() }]);
        assert_eq!(scale.rules[1].kind, "azure-servicebus");
        assert_eq!(scale.rules[1].metadata.len(), 2);
        let ingress = ingress_of(&app()).unwrap();
        assert!(ingress.external);
        assert_eq!(ingress.target_port, 8080);
        assert!(ingress_of(&json!({"properties": {"configuration": {"ingress": null}}})).is_none());
    }

    #[test]
    fn parses_revisions_and_replicas() {
        let rev = parse_revision(&json!({
            "name": "ca-shop-api-dev--r7",
            "properties": {"active": true, "trafficWeight": 80, "createdTime": "2026-12-20T10:00:00+00:00",
                "healthState": "Healthy", "provisioningState": "Provisioned", "runningState": "Running", "replicas": 2,
                "template": {"containers": [{"image": "acr.azurecr.io/shop/api:1.4.2"}]}}
        }));
        assert!(rev.active);
        assert_eq!((rev.traffic_weight, rev.replicas), (80, 2));
        assert_eq!(rev.image, "acr.azurecr.io/shop/api:1.4.2");
        let replica = parse_replica(
            &json!({"name": "r7-abc", "properties": {"createdTime": "t", "runningState": "Running",
                "containers": [{"name": "api", "ready": true, "restartCount": 3}]}}),
            "ca-shop-api-dev--r7",
        );
        assert_eq!(replica.containers, [AzReplicaContainer { name: "api".into(), ready: true, restart_count: 3 }]);
    }
}
