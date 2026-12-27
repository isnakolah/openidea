//! Azure Cache for Redis and Storage accounts of an environment, read only through ARM: what they
//! are and how they are set up, and for a storage account the names of its containers, queues,
//! tables and file shares. Keys, blobs and messages are never read.

use crate::client::AzClient;
use crate::config::{AzureConfig, AzureEnvironment, check_name};
use crate::json::{flag, opt_text, text};
use crate::model::{AzResource, AzResourceKind};
use crate::resources;
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

const REDIS_API: &str = "2024-03-01";
const REDIS_ENTERPRISE_API: &str = "2024-02-01";
const STORAGE_API: &str = "2023-05-01";
/// The most names listed of each kind.
const MAX_NAMES: usize = 500;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzRedis {
    pub id: String,
    pub name: String,
    pub location: String,
    /// `Basic`, `Standard`, `Premium`, or an Enterprise SKU.
    pub sku: String,
    /// `C` or `P` and a size, as `C1`.
    pub size: String,
    pub enterprise: bool,
    pub version: String,
    pub state: String,
    pub host: String,
    pub ssl_port: Option<u64>,
    pub non_ssl_port: bool,
    pub min_tls: Option<String>,
    pub public_network: Option<String>,
    pub shards: Option<u64>,
    pub replicas: Option<u64>,
}

/// Names of one kind, at most 500, and whether there are more.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzNames {
    pub names: Vec<String>,
    pub more: bool,
    /// Why they could not be listed.
    pub error: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzStorage {
    pub id: String,
    pub name: String,
    pub location: String,
    /// `StorageV2`, `BlobStorage`…
    pub kind: String,
    /// `Standard_LRS`…
    pub sku: String,
    pub access_tier: Option<String>,
    pub state: String,
    pub https_only: bool,
    pub min_tls: Option<String>,
    pub public_blob_access: Option<bool>,
    pub shared_key_access: Option<bool>,
    pub public_network: Option<String>,
    pub hierarchical_namespace: bool,
    pub containers: AzNames,
    pub queues: AzNames,
    pub tables: AzNames,
    pub shares: AzNames,
}

/// The resource of `kind` named `name` in `env`.
async fn find(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    kind: AzResourceKind,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzResource> {
    check_name("resource", name)?;
    resources::of_kind(client, config, env, kind, cancel)
        .await?
        .into_iter()
        .find(|r| r.name.eq_ignore_ascii_case(name))
        .ok_or_else(|| IdeError::not_found(format!("No {name} in {}", env.title())))
}

pub fn parse_redis(v: &Value, enterprise: bool) -> AzRedis {
    let family = text(v, "/sku/family");
    let capacity = v.pointer("/sku/capacity").map(crate::json::cell_text).unwrap_or_default();
    AzRedis {
        id: text(v, "/id"),
        name: text(v, "/name"),
        location: text(v, "/location"),
        sku: text(v, "/sku/name"),
        size: if family.is_empty() { capacity } else { format!("{family}{capacity}") },
        enterprise,
        version: opt_text(v, "/properties/redisVersion").unwrap_or_default(),
        state: opt_text(v, "/properties/provisioningState")
            .or_else(|| opt_text(v, "/properties/resourceState"))
            .unwrap_or_default(),
        host: opt_text(v, "/properties/hostName").unwrap_or_default(),
        ssl_port: v.pointer("/properties/sslPort").and_then(crate::json::as_number).map(|n| n as u64),
        non_ssl_port: flag(v, "/properties/enableNonSslPort").unwrap_or(false),
        min_tls: opt_text(v, "/properties/minimumTlsVersion"),
        public_network: opt_text(v, "/properties/publicNetworkAccess"),
        shards: v.pointer("/properties/shardCount").and_then(crate::json::as_number).map(|n| n as u64),
        replicas: v.pointer("/properties/replicasPerMaster").and_then(crate::json::as_number).map(|n| n as u64),
    }
}

/// A Redis cache of `env`, by name.
pub async fn redis(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzRedis> {
    let found = find(client, config, env, AzResourceKind::Redis, name, cancel).await?;
    let enterprise = found.type_.to_ascii_lowercase().contains("redisenterprise");
    let api = if enterprise { REDIS_ENTERPRISE_API } else { REDIS_API };
    Ok(parse_redis(&client.arm_get(&found.id, api, cancel).await?, enterprise))
}

/// Names out of list answers, at most [`MAX_NAMES`].
pub fn names_of(list: IdeResult<Vec<Value>>) -> AzNames {
    match list {
        Ok(found) => {
            let mut names: Vec<String> = found.iter().map(|v| text(v, "/name")).filter(|n| !n.is_empty()).collect();
            names.sort_by_key(|n| n.to_lowercase());
            let more = names.len() > MAX_NAMES;
            names.truncate(MAX_NAMES);
            AzNames { names, more, error: None }
        }
        Err(e) => AzNames { names: Vec::new(), more: false, error: Some(e.message) },
    }
}

pub fn parse_storage(v: &Value, containers: AzNames, queues: AzNames, tables: AzNames, shares: AzNames) -> AzStorage {
    AzStorage {
        id: text(v, "/id"),
        name: text(v, "/name"),
        location: text(v, "/location"),
        kind: text(v, "/kind"),
        sku: text(v, "/sku/name"),
        access_tier: opt_text(v, "/properties/accessTier"),
        state: opt_text(v, "/properties/provisioningState").unwrap_or_default(),
        https_only: flag(v, "/properties/supportsHttpsTrafficOnly").unwrap_or(true),
        min_tls: opt_text(v, "/properties/minimumTlsVersion"),
        public_blob_access: flag(v, "/properties/allowBlobPublicAccess"),
        shared_key_access: flag(v, "/properties/allowSharedKeyAccess"),
        public_network: opt_text(v, "/properties/publicNetworkAccess"),
        hierarchical_namespace: flag(v, "/properties/isHnsEnabled").unwrap_or(false),
        containers,
        queues,
        tables,
        shares,
    }
}

/// A storage account of `env`, by name, with the names of what it holds.
pub async fn storage(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzStorage> {
    let found = find(client, config, env, AzResourceKind::Storage, name, cancel).await?;
    let id = found.id;
    let (containers_path, queues_path, tables_path, shares_path) = (
        format!("{id}/blobServices/default/containers"),
        format!("{id}/queueServices/default/queues"),
        format!("{id}/tableServices/default/tables"),
        format!("{id}/fileServices/default/shares"),
    );
    let (account, containers, queues, tables, shares) = futures::join!(
        client.arm_get(&id, STORAGE_API, cancel),
        client.arm_list(&containers_path, STORAGE_API, &[], cancel),
        client.arm_list(&queues_path, STORAGE_API, &[], cancel),
        client.arm_list(&tables_path, STORAGE_API, &[], cancel),
        client.arm_list(&shares_path, STORAGE_API, &[], cancel),
    );
    Ok(parse_storage(&account?, names_of(containers), names_of(queues), names_of(tables), names_of(shares)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_a_redis_cache() {
        let r = parse_redis(
            &json!({
                "id": "/subscriptions/s/resourceGroups/rg/providers/Microsoft.Cache/Redis/redis-shop-dev",
                "name": "redis-shop-dev", "location": "eastus",
                "sku": {"name": "Standard", "family": "C", "capacity": 1},
                "properties": {"redisVersion": "6.0.14", "provisioningState": "Succeeded",
                    "hostName": "redis-shop-dev.redis.cache.windows.net", "sslPort": 6380, "enableNonSslPort": false,
                    "minimumTlsVersion": "1.2", "publicNetworkAccess": "Disabled"}
            }),
            false,
        );
        assert_eq!((r.sku.as_str(), r.size.as_str(), r.version.as_str()), ("Standard", "C1", "6.0.14"));
        assert_eq!(r.ssl_port, Some(6380));
        assert!(!r.non_ssl_port);
        assert_eq!(r.shards, None);
    }

    #[test]
    fn parses_a_storage_account_with_names_only() {
        let containers = names_of(Ok(vec![json!({"name": "uploads"}), json!({"name": "Backups"})]));
        assert_eq!(containers.names, ["Backups", "uploads"]);
        let denied = names_of(Err(IdeError::not_found("no")));
        assert_eq!(denied.error.as_deref(), Some("no"));
        let s = parse_storage(
            &json!({"id": "x", "name": "stshopdev", "kind": "StorageV2", "sku": {"name": "Standard_LRS"},
                "properties": {"accessTier": "Hot", "allowBlobPublicAccess": false, "isHnsEnabled": true}}),
            containers,
            denied.clone(),
            denied.clone(),
            denied,
        );
        assert_eq!(s.sku, "Standard_LRS");
        assert_eq!(s.public_blob_access, Some(false));
        assert!(s.https_only && s.hierarchical_namespace);
    }
}
