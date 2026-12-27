//! Log Analytics workspaces: queries on a workspace (`api.loganalytics.azure.com`, by its workspace
//! id), the workspace a resource's diagnostic settings send logs to (`2021-05-01-preview`), and
//! reading cells of an answer by column name. Every query is bounded by a time window and `take`.

use crate::auth::Resource;
use crate::client::AzClient;
use crate::config::is_guid;
use crate::json::{as_flag, as_number, cell_text, items, opt_text, text};
use crate::monitor::KqlTable;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::Url;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::LazyLock;

const QUERY_API: &str = "https://api.loganalytics.azure.com/v1/workspaces";
const DIAGNOSTICS_API: &str = "2021-05-01-preview";
const WORKSPACES_API: &str = "2022-10-01";

/// The workspace id (`customerId`) of a workspace, by its ARM id (lower-case); it never changes.
static CUSTOMER_IDS: LazyLock<parking_lot::Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

/// Runs `kql` on the workspace `workspace_id` (its GUID) over the last `minutes`.
pub async fn query(
    client: &AzClient,
    workspace_id: &str,
    kql: &str,
    minutes: u32,
    cancel: &CancellationToken,
) -> IdeResult<KqlTable> {
    if !is_guid(workspace_id) {
        return Err(IdeError::invalid(format!("\"{workspace_id}\" is not a Log Analytics workspace id")));
    }
    let url =
        Url::parse(&format!("{QUERY_API}/{workspace_id}/query")).map_err(|e| IdeError::internal(e.to_string()))?;
    let body = json!({ "query": kql, "timespan": format!("PT{}M", minutes.clamp(1, 90 * 24 * 60)) });
    Ok(KqlTable::parse(&client.query(Resource::LogAnalytics, url, &body, cancel).await?))
}

/// The workspace id of the workspace with ARM id `arm_id`.
pub async fn customer_id(client: &AzClient, arm_id: &str, cancel: &CancellationToken) -> IdeResult<String> {
    let key = arm_id.to_lowercase();
    let known = CUSTOMER_IDS.lock().get(&key).cloned();
    if let Some(id) = known {
        return Ok(id);
    }
    let workspace = client.arm_get(arm_id, WORKSPACES_API, cancel).await?;
    let id = opt_text(&workspace, "/properties/customerId")
        .ok_or_else(|| IdeError::new(ErrorKind::Protocol, "the Log Analytics workspace has no workspace id"))?;
    CUSTOMER_IDS.lock().insert(key, id.clone());
    Ok(id)
}

/// Where one diagnostic setting of a resource sends its logs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DiagnosticTarget {
    /// The setting's name.
    pub name: String,
    /// The workspace's ARM id.
    pub workspace: String,
    /// Logs go to resource-specific tables rather than `AzureDiagnostics`.
    pub dedicated: bool,
    /// The log categories it sends, as Azure names them; a category group (`allLogs`, `audit`)
    /// stands for every category in it.
    pub categories: Vec<String>,
}

impl DiagnosticTarget {
    /// Whether it sends `category`: by name, or through the `allLogs` group.
    pub fn sends(&self, category: &str) -> bool {
        self.categories.iter().any(|c| c.eq_ignore_ascii_case(category) || c.eq_ignore_ascii_case("allLogs"))
    }
}

/// The diagnostic settings of a resource that send logs to a Log Analytics workspace.
pub fn parse_diagnostics(v: &Value) -> Vec<DiagnosticTarget> {
    items(v, "/value")
        .iter()
        .filter_map(|s| {
            let workspace = opt_text(s, "/properties/workspaceId")?;
            let categories = items(s, "/properties/logs")
                .iter()
                .filter(|l| l.get("enabled").and_then(as_flag).unwrap_or(false))
                .filter_map(|l| opt_text(l, "/category").or_else(|| opt_text(l, "/categoryGroup")))
                .collect();
            Some(DiagnosticTarget {
                name: text(s, "/name"),
                workspace,
                dedicated: opt_text(s, "/properties/logAnalyticsDestinationType")
                    .is_some_and(|t| t.eq_ignore_ascii_case("Dedicated")),
                categories,
            })
        })
        .collect()
}

/// The diagnostic settings of `resource_id` that send to a workspace.
pub async fn diagnostics(
    client: &AzClient,
    resource_id: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<DiagnosticTarget>> {
    let path = format!("{}/providers/Microsoft.Insights/diagnosticSettings", resource_id.trim_end_matches('/'));
    Ok(parse_diagnostics(&client.arm_get(&path, DIAGNOSTICS_API, cancel).await?))
}

/// Whether a failed query failed because a table or column it names does not exist.
pub fn is_missing_table(e: &IdeError) -> bool {
    let m = e.message.to_ascii_lowercase();
    e.kind == ErrorKind::InvalidInput && (m.contains("failed to resolve") || m.contains("could not be found"))
}

/// A row of a query answer, cells by column name.
pub(crate) struct Row<'a> {
    table: &'a KqlTable,
    row: &'a [Value],
}

static NULL: Value = Value::Null;

impl<'a> Row<'a> {
    pub(crate) fn all(table: &'a KqlTable) -> impl Iterator<Item = Row<'a>> {
        table.rows.iter().map(move |row| Row { table, row })
    }

    pub(crate) fn get(&self, column: &str) -> &'a Value {
        self.table.columns.iter().position(|(n, _)| n == column).and_then(|i| self.row.get(i)).unwrap_or(&NULL)
    }

    pub(crate) fn text(&self, column: &str) -> String {
        cell_text(self.get(column))
    }

    pub(crate) fn opt_text(&self, column: &str) -> Option<String> {
        Some(self.text(column)).map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
    }

    pub(crate) fn number(&self, column: &str) -> f64 {
        as_number(self.get(column)).unwrap_or(0.0)
    }

    pub(crate) fn count(&self, column: &str) -> u64 {
        self.number(column).max(0.0) as u64
    }
}

/// `s` as a KQL string literal: in double quotes, with backslashes and quotes escaped and line
/// breaks dropped.
pub fn kql_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' | '\r' => out.push(' '),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_where_diagnostic_settings_send_logs() {
        let v = json!({"value": [
            {"name": "to-law", "properties": {
                "workspaceId": "/subscriptions/s/resourceGroups/rg/providers/Microsoft.OperationalInsights/workspaces/law",
                "logAnalyticsDestinationType": "Dedicated",
                "logs": [
                    {"category": "PostgreSQLLogs", "enabled": true},
                    {"category": "PostgreSQLFlexQueryStoreRuntime", "enabled": false},
                    {"categoryGroup": "audit", "enabled": true}
                ]}},
            {"name": "to-storage", "properties": {"storageAccountId": "/subscriptions/s/x", "logs": []}}
        ]});
        let found = parse_diagnostics(&v);
        assert_eq!(found.len(), 1);
        assert!(found[0].dedicated);
        assert!(found[0].sends("postgresqllogs"));
        assert!(!found[0].sends("PostgreSQLFlexQueryStoreRuntime"));
        let all = DiagnosticTarget { categories: vec!["allLogs".into()], ..found[0].clone() };
        assert!(all.sends("PostgreSQLFlexQueryStoreRuntime"));
    }

    #[test]
    fn quotes_kql_strings() {
        assert_eq!(kql_string("ca-shop-api"), "\"ca-shop-api\"");
        assert_eq!(kql_string("a\"b\\c\nd"), "\"a\\\"b\\\\c d\"");
    }

    #[test]
    fn tells_a_missing_table() {
        let e =
            IdeError::invalid("The request had some invalid properties: Failed to resolve table expression named 'X'");
        assert!(is_missing_table(&e));
        assert!(!is_missing_table(&IdeError::not_found("x")));
    }
}
