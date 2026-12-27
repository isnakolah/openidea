//! A container registry (`2023-07-01`) and its repositories and tags. The registry's data plane
//! wants a token of its own: the ARM token is exchanged for a refresh token, and that for an
//! access token per scope.

use crate::auth::{self, Resource};
use crate::client::{AzClient, all};
use crate::config::AzureConfig;
use crate::json::{items, opt_text, text};
use crate::model::{AzRegistry, AzRepository, AzTag};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::Url;
use serde_json::Value;

const API: &str = "2023-07-01";
/// The most repositories read, and tags per repository.
const MAX_REPOSITORIES: usize = 50;
const MAX_TAGS: u32 = 20;

pub fn parse_tag(v: &Value) -> AzTag {
    AzTag {
        name: text(v, "/name"),
        digest: text(v, "/digest"),
        created_time: text(v, "/createdTime"),
        updated_time: text(v, "/lastUpdateTime"),
    }
}

/// A repository name as the registry gives it: lower-case path segments.
pub(crate) fn is_repository(name: &str) -> bool {
    !name.is_empty()
        && !name.contains("..")
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "-_./".contains(c))
}

pub(crate) fn registry_url(login: &str, path: &str) -> IdeResult<Url> {
    Url::parse(&format!("https://{login}{path}")).map_err(|e| IdeError::internal(e.to_string()))
}

/// The registry named `name` in one of the config's subscriptions.
pub(crate) async fn find(
    client: &AzClient,
    config: &AzureConfig,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<Value> {
    for subscription in config.subscriptions() {
        let path = format!("/subscriptions/{subscription}/providers/Microsoft.ContainerRegistry/registries");
        let found = client.arm_list(&path, API, &[], cancel).await?;
        if let Some(r) = found.into_iter().find(|r| text(r, "/name").eq_ignore_ascii_case(name)) {
            return Ok(r);
        }
    }
    Err(IdeError::not_found(format!("No container registry \"{name}\" in the project's subscriptions")))
}

/// A refresh token for the registry, from the ARM token.
pub(crate) async fn refresh_token(client: &AzClient, login: &str, cancel: &CancellationToken) -> IdeResult<String> {
    let arm = auth::token(Resource::Arm, client.tenant(), cancel).await?;
    let tenant = match client.tenant() {
        Some(t) => t.to_owned(),
        None => auth::account(cancel).await?.tenant_id,
    };
    let mut form = vec![("grant_type", "access_token"), ("service", login), ("access_token", arm.as_str())];
    if !tenant.is_empty() {
        form.push(("tenant", tenant.as_str()));
    }
    let answer = client.post_form(registry_url(login, "/oauth2/exchange")?, &form, login, cancel).await?;
    opt_text(&answer, "/refresh_token")
        .ok_or_else(|| IdeError::new(ErrorKind::Protocol, "the registry gave no refresh token"))
}

/// An access token for one scope, such as `registry:catalog:*`.
pub(crate) async fn access_token(
    client: &AzClient,
    login: &str,
    refresh: &str,
    scope: &str,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    let form = [("grant_type", "refresh_token"), ("service", login), ("scope", scope), ("refresh_token", refresh)];
    let answer = client.post_form(registry_url(login, "/oauth2/token")?, &form, login, cancel).await?;
    opt_text(&answer, "/access_token")
        .ok_or_else(|| IdeError::new(ErrorKind::Protocol, "the registry gave no access token"))
}

async fn repository(
    client: &AzClient,
    login: &str,
    refresh: &str,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzRepository> {
    let token = access_token(client, login, refresh, &format!("repository:{name}:metadata_read"), cancel).await?;
    let url = registry_url(login, &format!("/acr/v1/{name}/_tags?orderby=timedesc&n={MAX_TAGS}"))?;
    let answer = client.get_with(url, &token, login, cancel).await?;
    Ok(AzRepository { name: name.to_owned(), tags: items(&answer, "/tags").iter().map(parse_tag).collect() })
}

/// The registry named `name`, its repositories and their newest tags.
pub async fn registry(
    client: &AzClient,
    config: &AzureConfig,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzRegistry> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(IdeError::invalid(format!("\"{name}\" is not a registry name")));
    }
    let found = find(client, config, name, cancel).await?;
    let login =
        opt_text(&found, "/properties/loginServer").unwrap_or_else(|| format!("{}.azurecr.io", name.to_lowercase()));
    if !login.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') {
        return Err(IdeError::new(ErrorKind::Protocol, format!("unexpected login server \"{login}\"")));
    }
    let refresh = refresh_token(client, &login, cancel).await?;
    let catalog_token = access_token(client, &login, &refresh, "registry:catalog:*", cancel).await?;
    let catalog = client
        .get_with(registry_url(&login, &format!("/v2/_catalog?n={MAX_REPOSITORIES}"))?, &catalog_token, &login, cancel)
        .await?;
    let names: Vec<String> = items(&catalog, "/repositories")
        .iter()
        .filter_map(Value::as_str)
        .filter(|n| is_repository(n))
        .take(MAX_REPOSITORIES)
        .map(str::to_owned)
        .collect();
    let reads = names
        .into_iter()
        .map(|repo| {
            let (client, login, refresh, cancel) = (client.clone(), login.clone(), refresh.clone(), cancel.clone());
            async move { repository(&client, &login, &refresh, &repo, &cancel).await }
        })
        .collect();
    let repositories = all(reads).await.into_iter().collect::<IdeResult<Vec<_>>>()?;
    Ok(AzRegistry { name: text(&found, "/name"), login_server: login, sku: text(&found, "/sku/name"), repositories })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_tags() {
        let answer = json!({
            "registry": "acrshop.azurecr.io",
            "imageName": "shop/api",
            "tags": [{"name": "1.4.2", "digest": "sha256:abc", "createdTime": "2026-12-20T10:00:00Z",
                "lastUpdateTime": "2026-12-20T10:00:01Z", "signed": false,
                "changeableAttributes": {"deleteEnabled": true}}]
        });
        let tags: Vec<AzTag> = items(&answer, "/tags").iter().map(parse_tag).collect();
        assert_eq!(tags[0].name, "1.4.2");
        assert_eq!(tags[0].updated_time, "2026-12-20T10:00:01Z");
    }

    #[test]
    fn checks_repository_names() {
        assert!(is_repository("shop/api"));
        assert!(!is_repository("../x"));
        assert!(!is_repository("Shop?x=1"));
    }
}
