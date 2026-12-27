//! Key Vault secrets through the data plane (`7.4`): their properties only. The list never
//! carries values, and nothing here asks for one.

use crate::auth::Resource;
use crate::client::{AzClient, all, encode_pairs, gather};
use crate::config::{AzureConfig, AzureEnvironment};
use crate::json::{flag, number, opt_text, text};
use crate::model::{AzResourceKind, AzSecretMeta};
use crate::resources;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::Timestamp;
use reqwest::Url;
use serde_json::Value;

const API: &str = "7.4";
/// 25 secrets a page.
const MAX_PAGES: usize = 40;

/// RFC 3339 for Unix seconds.
fn unix_time(v: &Value, ptr: &str) -> Option<String> {
    let seconds = number(v, ptr)?;
    Timestamp::from_second(seconds as i64).ok().map(|t| t.to_string())
}

/// One item of `GET /secrets`.
pub fn parse_secret(vault: &str, v: &Value) -> AzSecretMeta {
    let id = text(v, "/id");
    AzSecretMeta {
        vault: vault.to_owned(),
        name: id.rsplit_once("/secrets/").map_or_else(|| crate::json::last_segment(&id), |(_, n)| n.to_owned()),
        enabled: flag(v, "/attributes/enabled").unwrap_or(true),
        expires: unix_time(v, "/attributes/exp"),
        updated: unix_time(v, "/attributes/updated"),
        content_type: opt_text(v, "/contentType"),
        managed: flag(v, "/managed").unwrap_or(false),
    }
}

async fn vault_secrets(client: &AzClient, vault: &str, cancel: &CancellationToken) -> IdeResult<Vec<AzSecretMeta>> {
    let query = encode_pairs(&[("api-version", API), ("maxresults", "25")]);
    let url = Url::parse(&format!("https://{vault}.vault.azure.net/secrets?{query}"))
        .map_err(|e| IdeError::internal(e.to_string()))?;
    let items = client.list(Resource::KeyVault, url, "value", "nextLink", MAX_PAGES, cancel).await?;
    Ok(items.iter().map(|v| parse_secret(vault, v)).collect())
}

/// The secrets of every key vault of `env`, by vault and name. A vault that can't be read is
/// left out, unless none can be.
pub async fn secrets(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzSecretMeta>> {
    let vaults = resources::of_kind(client, config, env, AzResourceKind::KeyVault, cancel).await?;
    let reads = vaults
        .iter()
        .map(|v| {
            let (client, vault, cancel) = (client.clone(), v.name.to_lowercase(), cancel.clone());
            async move {
                vault_secrets(&client, &vault, &cancel).await.map_err(|e| {
                    let message = if e.kind == ErrorKind::PermissionDenied {
                        // Seeing a vault in its group does not let you list what it holds.
                        format!(
                            "{vault}: your sign-in can't list its secrets. It needs a Key Vault data role on \
                             the vault, such as Key Vault Reader or Key Vault Secrets User; activate one in \
                             Access if you are eligible"
                        )
                    } else {
                        format!("{vault}: {}", e.message)
                    };
                    IdeError { message, ..e }
                })
            }
        })
        .collect();
    let mut out = gather("key vaults", all(reads).await)?;
    out.sort_by(|a, b| (&a.vault, a.name.to_lowercase()).cmp(&(&b.vault, b.name.to_lowercase())));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_properties_only() {
        let v = json!({
            "id": "https://kv-shop-dev.vault.azure.net/secrets/db-password",
            "attributes": {"enabled": true, "exp": 1798761600, "created": 1766000000, "updated": 1766534400,
                "recoveryLevel": "Recoverable+Purgeable"},
            "contentType": "text/plain",
            "tags": {}
        });
        let s = parse_secret("kv-shop-dev", &v);
        assert_eq!(s.name, "db-password");
        assert!(s.enabled);
        assert_eq!(s.expires.as_deref(), Some("2027-01-01T00:00:00Z"));
        assert_eq!(s.updated.as_deref(), Some("2025-12-24T00:00:00Z"));
        assert_eq!(s.content_type.as_deref(), Some("text/plain"));
        assert!(!s.managed);
        let bare = parse_secret("kv", &json!({"id": "https://kv.vault.azure.net/secrets/x", "managed": true}));
        assert_eq!((bare.expires, bare.managed), (None, true));
    }
}
