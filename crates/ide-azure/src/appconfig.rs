//! App Configuration key-values through the data plane (`api-version=1.0`): keys side by side
//! across environments, and a key's history. A value whose key, content type or text looks
//! secret is masked, and a Key Vault reference shows its secret's URI only.

use crate::auth::Resource;
use crate::client::{AzClient, all, encode_pairs};
use crate::config::{AzureConfig, AzureEnvironment};
use crate::json::{flag, opt_text, text};
use crate::model::{AzConfigCell, AzConfigCompare, AzConfigKeyRow, AzConfigRevision, AzResourceKind};
use crate::resources;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::Url;
use serde_json::Value;
use std::collections::BTreeMap;

const API: &str = "1.0";
const KEY_VAULT_REF: &str = "application/vnd.microsoft.appconfig.keyvaultref+json";
/// 100 key-values a page.
const MAX_PAGES: usize = 50;
const MAX_REVISIONS: usize = 50;

/// Whether a key or content type looks like it names a secret.
pub fn looks_secret(text: &str) -> bool {
    const NEEDLES: &[&str] = &[
        "secret",
        "password",
        "passwd",
        "pwd",
        "token",
        "apikey",
        "api_key",
        "connectionstring",
        "connection_string",
        "sas",
        "credential",
    ];
    let lower = text.to_lowercase();
    NEEDLES.iter().any(|n| lower.contains(n))
}

/// Whether a value carries a credential whatever its key: a connection string with a password
/// or an account key, a SAS signature, a private key.
pub fn value_looks_secret(value: &str) -> bool {
    const NEEDLES: &[&str] = &["password=", "pwd=", "accountkey=", "sharedaccesskey=", "sig=", "secret=", "-----begin"];
    let lower = value.to_lowercase();
    NEEDLES.iter().any(|n| lower.contains(n))
}

/// What may be shown of a key-value.
#[derive(Debug, PartialEq)]
struct Shown {
    value: Option<String>,
    masked: bool,
    key_vault_ref: Option<String>,
    content_type: Option<String>,
}

fn shown(item: &Value) -> Shown {
    let key = text(item, "/key");
    let content_type = opt_text(item, "/content_type");
    let value = item.get("value").and_then(Value::as_str);
    if content_type.as_deref().is_some_and(|c| c.to_ascii_lowercase().starts_with(KEY_VAULT_REF)) {
        let uri = value.and_then(|v| serde_json::from_str::<Value>(v).ok()).and_then(|v| opt_text(&v, "/uri"));
        return Shown { value: None, masked: false, key_vault_ref: uri, content_type };
    }
    let masked = looks_secret(&key)
        || content_type.as_deref().is_some_and(looks_secret)
        || value.is_some_and(value_looks_secret);
    Shown { value: if masked { None } else { value.map(str::to_owned) }, masked, key_vault_ref: None, content_type }
}

pub fn parse_cell(env: &str, item: &Value) -> AzConfigCell {
    let s = shown(item);
    AzConfigCell {
        env: env.to_owned(),
        present: true,
        value: s.value,
        masked: s.masked,
        key_vault_ref: s.key_vault_ref,
        content_type: s.content_type,
        last_modified: opt_text(item, "/last_modified"),
        locked: flag(item, "/locked").unwrap_or(false),
    }
}

fn absent(env: &str) -> AzConfigCell {
    AzConfigCell {
        env: env.to_owned(),
        present: false,
        value: None,
        masked: false,
        key_vault_ref: None,
        content_type: None,
        last_modified: None,
        locked: false,
    }
}

pub fn parse_revision(item: &Value) -> AzConfigRevision {
    let s = shown(item);
    AzConfigRevision {
        at: text(item, "/last_modified"),
        value: s.value,
        masked: s.masked,
        key_vault_ref: s.key_vault_ref,
        content_type: s.content_type,
    }
}

/// `\`, `*` and `,` escaped, as key and label filters want them.
pub fn escape_filter(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if matches!(c, '\\' | '*' | ',') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// The data-plane endpoint of the environment's App Configuration store; `None` when it has none.
async fn store(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> IdeResult<Option<String>> {
    let stores = resources::of_kind(client, config, env, AzResourceKind::AppConfiguration, cancel).await?;
    Ok(stores.first().map(|s| format!("https://{}.azconfig.io", s.name.to_lowercase())))
}

fn url(endpoint: &str, path: &str, query: &[(&str, &str)]) -> IdeResult<Url> {
    let mut pairs = vec![("api-version", API)];
    pairs.extend_from_slice(query);
    Url::parse(&format!("{endpoint}{path}?{}", encode_pairs(&pairs))).map_err(|e| IdeError::internal(e.to_string()))
}

/// Every key-value of the environment's store, any label; empty when it has no store.
async fn key_values(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> IdeResult<Vec<Value>> {
    let Some(endpoint) = store(client, config, env, cancel).await? else { return Ok(Vec::new()) };
    let url = url(&endpoint, "/kv", &[("key", "*"), ("label", "*")])?;
    client.list(Resource::AppConfig, url, "items", "@nextLink", MAX_PAGES, cancel).await
}

/// Builds the side-by-side table from each environment's key-values.
pub fn compare(envs: &[String], values: &[Vec<Value>]) -> AzConfigCompare {
    let mut rows: BTreeMap<(String, Option<String>), Vec<AzConfigCell>> = BTreeMap::new();
    for (i, (env, items)) in envs.iter().zip(values).enumerate() {
        for item in items {
            let key = text(item, "/key");
            let label = opt_text(item, "/label");
            let cells = rows.entry((key, label)).or_insert_with(|| envs.iter().map(|e| absent(e)).collect());
            cells[i] = parse_cell(env, item);
        }
    }
    AzConfigCompare {
        envs: envs.to_vec(),
        keys: rows.into_iter().map(|((key, label), cells)| AzConfigKeyRow { key, label, cells }).collect(),
    }
}

/// The key-values of each of `envs` side by side, by key and label.
pub async fn keys(
    client: &AzClient,
    config: &AzureConfig,
    envs: &[String],
    cancel: &CancellationToken,
) -> IdeResult<AzConfigCompare> {
    let chosen: Vec<AzureEnvironment> = envs.iter().map(|e| config.env(e).cloned()).collect::<IdeResult<_>>()?;
    let reads = chosen
        .iter()
        .map(|env| {
            let (client, config, env, cancel) = (client.clone(), config.clone(), env.clone(), cancel.clone());
            async move { key_values(&client, &config, &env, &cancel).await }
        })
        .collect();
    let values = all(reads).await.into_iter().collect::<IdeResult<Vec<_>>>()?;
    let names: Vec<String> = chosen.iter().map(|e| e.name.clone()).collect();
    Ok(compare(&names, &values))
}

/// The revisions of one key-value (`label` `None`: the one without a label), newest first.
pub async fn history(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    key: &str,
    label: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzConfigRevision>> {
    if key.is_empty() {
        return Err(IdeError::invalid("No key given"));
    }
    let endpoint = store(client, config, env, cancel)
        .await?
        .ok_or_else(|| IdeError::not_found(format!("{} has no App Configuration store", env.title())))?;
    let key = escape_filter(key);
    // `\0` stands for no label.
    let label = label.map_or_else(|| "\0".to_owned(), escape_filter);
    let url = url(&endpoint, "/revisions", &[("key", key.as_str()), ("label", label.as_str())])?;
    let mut out: Vec<AzConfigRevision> = client
        .list(Resource::AppConfig, url, "items", "@nextLink", 1, cancel)
        .await?
        .iter()
        .map(parse_revision)
        .collect();
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out.truncate(MAX_REVISIONS);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn masks_what_looks_secret() {
        for key in ["Db:Password", "Stripe:ApiKey", "Storage:ConnectionString", "Blob:SasUrl", "Auth:ClientSecret"] {
            assert!(looks_secret(key), "{key}");
        }
        assert!(!looks_secret("Features:NewCheckout"));
        let cell = parse_cell("dev", &json!({"key": "Db:Password", "value": "hunter2", "label": null}));
        assert!(cell.masked);
        assert_eq!(cell.value, None);
        let by_value = parse_cell("dev", &json!({"key": "Db:Main", "value": "Host=db;Username=app;Password=hunter2"}));
        assert!(by_value.masked);
        assert_eq!(by_value.value, None);
        let plain = parse_cell(
            "dev",
            &json!({"key": "Api:BaseUrl", "value": "https://api", "locked": true,
            "last_modified": "2026-12-20T10:00:00+00:00"}),
        );
        assert_eq!((plain.value.as_deref(), plain.masked, plain.locked), (Some("https://api"), false, true));
    }

    #[test]
    fn shows_only_the_uri_of_a_key_vault_reference() {
        let item = json!({
            "key": "Db:Main",
            "content_type": "application/vnd.microsoft.appconfig.keyvaultref+json;charset=utf-8",
            "value": "{\"uri\":\"https://kv-shop-dev.vault.azure.net/secrets/db-main\"}"
        });
        let cell = parse_cell("dev", &item);
        assert_eq!(cell.key_vault_ref.as_deref(), Some("https://kv-shop-dev.vault.azure.net/secrets/db-main"));
        assert_eq!(cell.value, None);
        assert!(!cell.masked);
        assert_eq!(parse_revision(&item).key_vault_ref, cell.key_vault_ref);
    }

    #[test]
    fn lines_keys_up_across_environments() {
        let envs = ["dev".to_owned(), "prod".to_owned()];
        let values = [
            vec![json!({"key": "A", "value": "1"}), json!({"key": "B", "label": "eu", "value": "x"})],
            vec![json!({"key": "A", "value": "2"})],
        ];
        let c = compare(&envs, &values);
        assert_eq!(c.keys.len(), 2);
        assert_eq!(c.keys[0].key, "A");
        assert_eq!(c.keys[0].cells[1].value.as_deref(), Some("2"));
        assert_eq!(c.keys[1].label.as_deref(), Some("eu"));
        assert!(c.keys[1].cells[0].present);
        assert!(!c.keys[1].cells[1].present);
        assert_eq!(c.keys[1].cells[1].env, "prod");
    }

    #[test]
    fn escapes_filters() {
        assert_eq!(escape_filter(r"a*b,c\d"), r"a\*b\,c\\d");
    }
}
