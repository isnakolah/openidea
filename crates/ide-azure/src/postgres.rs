//! Azure Database for PostgreSQL flexible servers of an environment (`2023-06-01-preview`) and
//! their databases.

use crate::client::{AzClient, all, gather};
use crate::config::{AzureConfig, AzureEnvironment};
use crate::json::{count, count32, opt_text, text};
use crate::model::AzPostgresServer;
use ide_core::{CancellationToken, IdeResult};
use serde_json::Value;

const API: &str = "2023-06-01-preview";
/// Databases every flexible server has for itself.
const SYSTEM_DATABASES: &[&str] = &["azure_maintenance", "azure_sys"];

fn enabled(v: &Value, ptr: &str) -> bool {
    opt_text(v, ptr).is_some_and(|s| s.eq_ignore_ascii_case("enabled"))
}

pub fn parse_server(v: &Value, databases: Vec<String>) -> AzPostgresServer {
    AzPostgresServer {
        id: text(v, "/id"),
        name: text(v, "/name"),
        version: text(v, "/properties/version"),
        sku: text(v, "/sku/name"),
        tier: text(v, "/sku/tier"),
        state: text(v, "/properties/state"),
        ha_mode: opt_text(v, "/properties/highAvailability/mode").unwrap_or_else(|| "Disabled".to_owned()),
        storage_gb: count(v, "/properties/storage/storageSizeGB"),
        backup_retention_days: count32(v, "/properties/backup/backupRetentionDays"),
        fqdn: text(v, "/properties/fullyQualifiedDomainName"),
        entra_auth: enabled(v, "/properties/authConfig/activeDirectoryAuth"),
        // Password sign-in is on unless turned off.
        password_auth: opt_text(v, "/properties/authConfig/passwordAuth")
            .is_none_or(|s| s.eq_ignore_ascii_case("enabled")),
        databases,
    }
}

/// The databases of a server, without the server's own.
pub fn database_names(items: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = items
        .iter()
        .map(|d| text(d, "/name"))
        .filter(|n| !n.is_empty() && !SYSTEM_DATABASES.contains(&n.as_str()))
        .collect();
    out.sort();
    out
}

async fn server(client: &AzClient, v: Value, cancel: &CancellationToken) -> IdeResult<AzPostgresServer> {
    let databases = client.arm_list(&format!("{}/databases", text(&v, "/id")), API, &[], cancel).await?;
    Ok(parse_server(&v, database_names(&databases)))
}

/// Every flexible server in `env`'s resource groups. A group that can't be read is left out,
/// unless none can be.
pub async fn servers(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzPostgresServer>> {
    let subscription = config.subscription_of(env).to_owned();
    let lists = env
        .resource_groups
        .iter()
        .map(|g| {
            let (client, cancel) = (client.clone(), cancel.clone());
            let path = format!(
                "/subscriptions/{subscription}/resourceGroups/{g}/providers/Microsoft.DBforPostgreSQL/flexibleServers"
            );
            async move { client.arm_list(&path, API, &[], &cancel).await }
        })
        .collect();
    let found = gather("PostgreSQL servers", all(lists).await)?;
    let reads = found
        .into_iter()
        .map(|v| {
            let (client, cancel) = (client.clone(), cancel.clone());
            async move { server(&client, v, &cancel).await }
        })
        .collect();
    let mut out = all(reads).await.into_iter().collect::<IdeResult<Vec<_>>>()?;
    out.sort_by_key(|s| s.name.to_lowercase());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_a_flexible_server() {
        let v = json!({
            "id": "/subscriptions/s/resourceGroups/rg/providers/Microsoft.DBforPostgreSQL/flexibleServers/psql-shop-dev",
            "name": "psql-shop-dev",
            "sku": {"name": "Standard_B1ms", "tier": "Burstable"},
            "properties": {
                "version": "16", "state": "Ready",
                "fullyQualifiedDomainName": "psql-shop-dev.postgres.database.azure.com",
                "storage": {"storageSizeGB": 32},
                "backup": {"backupRetentionDays": 7, "geoRedundantBackup": "Disabled"},
                "highAvailability": {"mode": "Disabled"},
                "authConfig": {"activeDirectoryAuth": "Enabled", "passwordAuth": "Disabled"}
            }
        });
        let dbs = database_names(&[json!({"name": "shop"}), json!({"name": "azure_sys"}), json!({"name": "postgres"})]);
        let s = parse_server(&v, dbs);
        assert_eq!(
            (s.version.as_str(), s.tier.as_str(), s.storage_gb, s.backup_retention_days),
            ("16", "Burstable", 32, 7)
        );
        assert!(s.entra_auth);
        assert!(!s.password_auth);
        assert_eq!(s.databases, ["postgres", "shop"]);
    }
}
