//! Tokens and account details from the Azure CLI (`az`). A token is cached per resource (and
//! tenant) until shortly before it expires; parallel callers wait for one `az` run.

use crate::json::{opt_text, text};
use crate::model::{AzAccount, AzStatus, AzSubscription};
use ide_azure_devops::auth::{AzToken, az_error_line, find_az, parse_az_token};
use ide_core::cli_process::{CliTool, Decoding};
use ide_core::error::{ErrorData, ErrorKind};
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde_json::Value;
use std::collections::HashMap;
use std::process::Command;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const AZ_TIMEOUT: Duration = Duration::from_secs(30);
/// A cached token is used until this long before it expires.
const EXPIRY_MARGIN: i64 = 5 * 60;

/// What a token is for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Resource {
    Arm,
    AppInsights,
    AppConfig,
    KeyVault,
    LogAnalytics,
    ServiceBus,
}

impl Resource {
    /// The audience `az account get-access-token --resource` is asked for.
    pub fn audience(self) -> &'static str {
        match self {
            Self::Arm => "https://management.azure.com/",
            Self::AppInsights => "https://api.applicationinsights.io",
            Self::AppConfig => "https://azconfig.io",
            Self::KeyVault => "https://vault.azure.net",
            Self::LogAnalytics => "https://api.loganalytics.io",
            Self::ServiceBus => "https://servicebus.azure.net",
        }
    }

    /// What its answers are asked for as: App Configuration answers with media types of its own.
    pub fn accept(self) -> &'static str {
        match self {
            Self::AppConfig => {
                "application/vnd.microsoft.appconfig.kvset+json, application/problem+json, application/json"
            }
            _ => "application/json",
        }
    }

    /// The service's name in messages.
    pub fn service(self) -> &'static str {
        match self {
            Self::Arm => "Azure Resource Manager",
            Self::AppInsights => "Application Insights",
            Self::AppConfig => "App Configuration",
            Self::KeyVault => "Key Vault",
            Self::LogAnalytics => "Log Analytics",
            Self::ServiceBus => "Service Bus",
        }
    }
}

type Slot = Arc<tokio::sync::Mutex<Option<AzToken>>>;

/// A token's resource and tenant.
type TokenKey = (Resource, Option<String>);
static TOKENS: LazyLock<parking_lot::Mutex<HashMap<TokenKey, Slot>>> = LazyLock::new(Default::default);

fn slot(resource: Resource, tenant: Option<&str>) -> Slot {
    TOKENS.lock().entry((resource, tenant.map(str::to_owned))).or_default().clone()
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// A token for `resource`, in `tenant` when given (else `az`'s current one).
pub async fn token(resource: Resource, tenant: Option<&str>, cancel: &CancellationToken) -> IdeResult<String> {
    let slot = slot(resource, tenant);
    let mut cached = slot.lock().await;
    if let Some(t) = cached.as_ref()
        && t.expires_on - EXPIRY_MARGIN > now()
    {
        return Ok(t.token.clone());
    }
    let (cancel, tenant) = (cancel.clone(), tenant.map(str::to_owned));
    let fresh = tokio::task::spawn_blocking(move || {
        let mut args = vec!["account", "get-access-token", "--resource", resource.audience(), "-o", "json"];
        if let Some(t) = tenant.as_deref() {
            args.extend(["--tenant", t]);
        }
        parse_az_token(&run_az(&args, &cancel)?, now())
    })
    .await
    .map_err(|e| IdeError::internal(e.to_string()))??;
    let token = fresh.token.clone();
    *cached = Some(fresh);
    Ok(token)
}

/// Drops every cached token: after a group membership changed, which tokens name.
pub fn forget_all() {
    TOKENS.lock().clear();
}

/// Drops the cached token (the service rejected it).
pub async fn forget(resource: Resource, tenant: Option<&str>) {
    *slot(resource, tenant).lock().await = None;
}

/// Runs `az` with `args` and returns what it printed.
fn run_az(args: &[&str], cancel: &CancellationToken) -> IdeResult<String> {
    let az = find_az().ok_or_else(|| IdeError::missing_tool("az"))?;
    let mut cmd = Command::new(az);
    cmd.args(args);
    let out = CliTool::new("az", Decoding::Utf8Lossy).run(cmd, AZ_TIMEOUT, Some(cancel))?;
    if !out.success {
        return Err(IdeError::new(ErrorKind::PermissionDenied, az_error_line(&out.stderr)).with_tool("az"));
    }
    Ok(out.stdout)
}

/// `az {args} -o json`, parsed, off the async runtime.
async fn az_json(args: &'static [&'static str], cancel: &CancellationToken) -> IdeResult<Value> {
    let cancel = cancel.clone();
    let out = tokio::task::spawn_blocking(move || run_az(args, &cancel))
        .await
        .map_err(|e| IdeError::internal(e.to_string()))??;
    serde_json::from_str(&out)
        .map_err(|e| IdeError::new(ErrorKind::Protocol, format!("unexpected output from az: {e}")))
}

/// The account `az` is signed in with (`az account show`).
pub async fn account(cancel: &CancellationToken) -> IdeResult<AzAccount> {
    az_json(&["account", "show", "-o", "json"], cancel).await.map(|v| parse_account(&v))
}

/// The enabled subscriptions `az` knows (`az account list`).
pub async fn subscriptions(cancel: &CancellationToken) -> IdeResult<Vec<AzSubscription>> {
    az_json(&["account", "list", "-o", "json"], cancel).await.map(|v| parse_subscriptions(&v))
}

fn is_missing(e: &IdeError) -> bool {
    matches!(e.data, Some(ErrorData::Tool { missing: true, .. }))
}

/// Whether `az` is installed and signed in: `az account show` only reads its profile, so an
/// ARM token is asked for too, which fails once the sign-in has expired.
pub async fn status(tenant: Option<&str>, cancel: &CancellationToken) -> AzStatus {
    let not_signed_in = |e: IdeError| {
        if is_missing(&e) { AzStatus::Missing } else { AzStatus::NotSignedIn { message: e.message } }
    };
    let account = match account(cancel).await {
        Ok(a) => a,
        Err(e) => return not_signed_in(e),
    };
    if let Err(e) = token(Resource::Arm, tenant, cancel).await {
        return not_signed_in(e);
    }
    let subscriptions = subscriptions(cancel).await.unwrap_or_default();
    AzStatus::SignedIn { account, subscriptions }
}

/// Parses `az account show -o json`.
pub fn parse_account(v: &Value) -> AzAccount {
    AzAccount {
        user: text(v, "/user/name"),
        tenant_id: text(v, "/tenantId"),
        subscription_id: text(v, "/id"),
        subscription_name: text(v, "/name"),
    }
}

/// Parses `az account list -o json`, keeping the enabled subscriptions.
pub fn parse_subscriptions(v: &Value) -> Vec<AzSubscription> {
    let mut out: Vec<AzSubscription> = v
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter(|s| opt_text(s, "/state").is_none_or(|state| state.eq_ignore_ascii_case("enabled")))
        .map(|s| AzSubscription {
            id: text(s, "/id"),
            name: text(s, "/name"),
            tenant_id: text(s, "/tenantId"),
            is_default: s.get("isDefault").and_then(Value::as_bool).unwrap_or(false),
        })
        .filter(|s| !s.id.is_empty())
        .collect();
    out.sort_by(|a, b| b.is_default.cmp(&a.is_default).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_the_signed_in_account() {
        let v = json!({
            "environmentName": "AzureCloud",
            "id": "00000000-0000-0000-0000-000000000001",
            "isDefault": true,
            "name": "Shop Dev",
            "state": "Enabled",
            "tenantId": "00000000-0000-0000-0000-0000000000aa",
            "user": {"name": "dev@example.com", "type": "user"}
        });
        assert_eq!(
            parse_account(&v),
            AzAccount {
                user: "dev@example.com".into(),
                tenant_id: "00000000-0000-0000-0000-0000000000aa".into(),
                subscription_id: "00000000-0000-0000-0000-000000000001".into(),
                subscription_name: "Shop Dev".into(),
            }
        );
    }

    #[test]
    fn keeps_enabled_subscriptions_default_first() {
        let v = json!([
            {"id": "b", "name": "beta", "tenantId": "t", "isDefault": false, "state": "Enabled"},
            {"id": "c", "name": "gone", "tenantId": "t", "isDefault": false, "state": "Disabled"},
            {"id": "a", "name": "Alpha", "tenantId": "t", "isDefault": false, "state": "Enabled"},
            {"id": "d", "name": "zeta", "tenantId": "t", "isDefault": true, "state": "Enabled"}
        ]);
        let ids: Vec<String> = parse_subscriptions(&v).into_iter().map(|s| s.id).collect();
        assert_eq!(ids, ["d", "a", "b"]);
        assert!(parse_subscriptions(&json!({})).is_empty());
    }

    #[test]
    fn audiences_are_the_ones_az_issues_tokens_for() {
        assert_eq!(Resource::Arm.audience(), "https://management.azure.com/");
        assert_eq!(Resource::AppConfig.audience(), "https://azconfig.io");
    }

    #[test]
    fn a_missing_az_is_told_apart_from_a_failed_one() {
        assert!(is_missing(&IdeError::missing_tool("az")));
        assert!(!is_missing(&IdeError::new(ErrorKind::PermissionDenied, "AADSTS70043").with_tool("az")));
    }
}
