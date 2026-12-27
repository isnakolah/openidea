//! The service connections of a project (`_apis/serviceendpoint/endpoints`): what each one is, and
//! which subscription and identity it signs in as. Their secrets are never read: of the
//! authorization only the scheme, the service principal's id and the tenant are kept.

use crate::client::AdoClient;
use ide_core::{CancellationToken, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

const API_VERSION: &str = "7.1-preview.4";

/// A service connection.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoServiceConnection {
    pub id: String,
    pub name: String,
    /// `azurerm`, `dockerregistry`, `github`, `generic`…
    pub kind: String,
    /// `WorkloadIdentityFederation`, `ServicePrincipal`, `ManagedServiceIdentity`…
    pub scheme: String,
    pub description: Option<String>,
    pub ready: bool,
    pub shared: bool,
    pub subscription_id: Option<String>,
    pub subscription_name: Option<String>,
    /// `Subscription`, `ManagementGroup` or `AzureMLWorkspace`.
    pub scope_level: Option<String>,
    /// The application (client) id of the service principal it signs in as.
    pub principal_id: Option<String>,
    pub tenant_id: Option<String>,
    pub created_by: Option<String>,
}

fn opt(v: &Value, ptr: &str) -> Option<String> {
    v.pointer(ptr).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

/// A service connection, without anything secret.
pub fn parse_connection(v: &Value) -> AdoServiceConnection {
    let param = |name: &str| {
        // Parameter names differ in case between kinds; only these two are ever read.
        v.pointer("/authorization/parameters")
            .and_then(Value::as_object)
            .and_then(|m| m.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)))
            .and_then(|(_, x)| x.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    AdoServiceConnection {
        id: opt(v, "/id").unwrap_or_default(),
        name: opt(v, "/name").unwrap_or_default(),
        kind: opt(v, "/type").unwrap_or_default(),
        scheme: opt(v, "/authorization/scheme").unwrap_or_default(),
        description: opt(v, "/description"),
        ready: v.get("isReady").and_then(Value::as_bool).unwrap_or(true),
        shared: v.get("isShared").and_then(Value::as_bool).unwrap_or(false),
        subscription_id: opt(v, "/data/subscriptionId"),
        subscription_name: opt(v, "/data/subscriptionName"),
        scope_level: opt(v, "/data/scopeLevel"),
        principal_id: param("serviceprincipalid"),
        tenant_id: param("tenantid"),
        created_by: opt(v, "/createdBy/displayName"),
    }
}

/// The project's service connections, by name.
pub async fn connections(
    client: &AdoClient,
    project: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoServiceConnection>> {
    let list: Value =
        client.get_version(&[project, "_apis", "serviceendpoint", "endpoints"], &[], API_VERSION, cancel).await?;
    let mut out: Vec<AdoServiceConnection> = list
        .get("value")
        .and_then(Value::as_array)
        .map(|v| v.iter().map(parse_connection).collect())
        .unwrap_or_default();
    out.sort_by_key(|c| c.name.to_lowercase());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_who_it_signs_in_as_and_never_a_secret() {
        let v = json!({
            "id": "e1", "name": "sc-orders-nonprod", "type": "azurerm", "isReady": true, "isShared": false,
            "authorization": {"scheme": "ServicePrincipal", "parameters": {
                "tenantid": "t1", "serviceprincipalid": "app-1", "serviceprincipalkey": "super-secret", "authenticationType": "spnKey"}},
            "data": {"subscriptionId": "s1", "subscriptionName": "sub-orders-nonprod", "scopeLevel": "Subscription"},
            "createdBy": {"displayName": "Pipeline Admin", "uniqueName": "admin@example.org"}
        });
        let c = parse_connection(&v);
        assert_eq!((c.kind.as_str(), c.scheme.as_str()), ("azurerm", "ServicePrincipal"));
        assert_eq!((c.principal_id.as_deref(), c.tenant_id.as_deref()), (Some("app-1"), Some("t1")));
        assert_eq!(c.subscription_name.as_deref(), Some("sub-orders-nonprod"));
        let shown = serde_json::to_string(&c).unwrap();
        assert!(!shown.contains("super-secret"));
        assert!(!shown.contains("example.org"));

        let federated = json!({"id": "e2", "name": "wif", "type": "azurerm",
            "authorization": {"scheme": "WorkloadIdentityFederation", "parameters": {"servicePrincipalId": "app-2", "tenantId": "t2"}}});
        let c = parse_connection(&federated);
        assert_eq!(c.principal_id.as_deref(), Some("app-2"));
        assert!(c.ready);
    }
}
