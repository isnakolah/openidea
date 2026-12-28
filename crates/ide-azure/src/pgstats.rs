//! A PostgreSQL flexible server's Query Store and server logs, from the Log Analytics workspace its
//! diagnostic settings send them to: the slowest queries of the last day by total time, and the
//! errors and slow statements the server logged. Without such a setting, what there is to turn on:
//! the workspaces of the environment it could send to, and whether Query Store captures at all.
//! Read on open and on Refresh, never on a timer; an answer is kept for 10 minutes.

use crate::client::AzClient;
use crate::config::{AzureConfig, AzureEnvironment, check_name};
use crate::json::opt_text;
use crate::loganalytics::{self, DiagnosticTarget, Row, kql_string};
use crate::model::AzResourceKind;
use crate::monitor::KqlTable;
use crate::{now_rfc3339, resources};
use ide_core::{CancellationToken, IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::{Duration, Instant};

const SERVER_API: &str = "2023-06-01-preview";
pub const QUERY_STORE_CATEGORY: &str = "PostgreSQLFlexQueryStoreRuntime";
pub const LOGS_CATEGORY: &str = "PostgreSQLLogs";
/// The window read, in hours.
const HOURS: u32 = 24;
const MAX_QUERIES: usize = 25;
const MAX_LOG_LINES: usize = 50;
const MESSAGE_CHARS: usize = 2000;
const KEEP: Duration = Duration::from_secs(10 * 60);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzWorkspaceRef {
    pub id: String,
    pub name: String,
}

/// Whether the server sends what this page reads to a workspace.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AzPgSetup {
    Sent {
        /// The workspace's ARM id.
        workspace: String,
        /// The diagnostic setting's name.
        setting: String,
        /// Resource-specific tables (`PGSQLQueryStoreRuntime`), else `AzureDiagnostics`.
        dedicated: bool,
        query_store: bool,
        server_logs: bool,
    },
    /// No diagnostic setting sends Query Store or server logs to a workspace.
    NotSent {
        /// The environment's workspaces one could send to, for the command that turns it on.
        workspaces: Vec<AzWorkspaceRef>,
    },
}

/// One query's numbers over the window, as Query Store aggregates them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzSlowQuery {
    pub query_id: String,
    /// The normalized text, when the server emits it (`pg_qs.emit_query_text`).
    pub text: Option<String>,
    /// `select`, `update`…
    pub kind: String,
    pub database: String,
    pub calls: u64,
    pub total_ms: f64,
    pub mean_ms: f64,
    pub max_ms: f64,
    pub rows: u64,
    pub last_at: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPgLogLine {
    pub at: String,
    pub level: String,
    pub message: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPgInsights {
    pub server_id: String,
    pub setup: AzPgSetup,
    /// `pg_qs.query_capture_mode`: `none` means Query Store captures nothing.
    pub capture_mode: Option<String>,
    pub hours: u32,
    /// The slowest by total time first.
    pub slow: Vec<AzSlowQuery>,
    /// Errors and slow statements the server logged, newest first.
    pub logs: Vec<AzPgLogLine>,
    /// Parts that could not be read.
    pub problems: Vec<String>,
    pub read_at: String,
}

static KEPT: LazyLock<parking_lot::Mutex<HashMap<String, (Instant, AzPgInsights)>>> = LazyLock::new(Default::default);

/// The setting that sends Query Store (first) or the server logs to a workspace.
pub fn pick_target(targets: &[DiagnosticTarget]) -> Option<&DiagnosticTarget> {
    targets.iter().find(|t| t.sends(QUERY_STORE_CATEGORY)).or_else(|| targets.iter().find(|t| t.sends(LOGS_CATEGORY)))
}

/// The slowest queries of `server`, by total time.
pub fn slow_query_kql(server: &str, dedicated: bool) -> String {
    let server = kql_string(server);
    let num = |c: &str| format!("todouble(column_ifexists({}, real(null)))", kql_string(c));
    let txt = |c: &str| format!("tostring(column_ifexists({}, \"\"))", kql_string(c));
    let (runtime, texts) = if dedicated {
        (
            format!(
                "PGSQLQueryStoreRuntime\n| where LogicalServerName =~ {server}\n| where {} != \"true\"\n| project QueryId = {}, Calls = {}, TotalMs = {}, MaxMs = {}, Rows = {}, Kind = {}, Db = {}, EndTime = todatetime(column_ifexists(\"EndTime\", TimeGenerated))",
                txt("IsSystemQuery"),
                txt("QueryId"),
                num("Calls"),
                num("TotalExecDurationMs"),
                num("MaxExecDurationMs"),
                num("Rows"),
                txt("QueryType"),
                txt("DatabaseName"),
            ),
            format!(
                "PGSQLQueryStoreQueryText | where LogicalServerName =~ {server} | project QueryId = {}, Text = {}",
                txt("QueryId"),
                txt("QueryText")
            ),
        )
    } else {
        (
            format!(
                "AzureDiagnostics\n| where Category == \"{QUERY_STORE_CATEGORY}\" and LogicalServerName_s =~ {server}\n| where {} != \"true\"\n| project QueryId = coalesce({}, tostring(tolong({}))), Calls = {}, TotalMs = {}, MaxMs = {}, Rows = {}, Kind = {}, Db = {}, EndTime = todatetime(column_ifexists(\"EndTime_t\", TimeGenerated))",
                txt("IsSystemQuery_b"),
                txt("QueryId_s"),
                num("QueryId_d"),
                num("Calls_d"),
                num("TotalExecDurationMs_d"),
                num("MaxExecDurationMs_d"),
                num("Rows_d"),
                txt("QueryType_s"),
                txt("DatabaseName_s"),
            ),
            format!(
                "AzureDiagnostics | where (Category endswith \"SqlText\" or Category endswith \"QueryText\") and LogicalServerName_s =~ {server} | project QueryId = coalesce({}, tostring(tolong({}))), Text = {}",
                txt("QueryId_s"),
                num("QueryId_d"),
                txt("QueryText_s")
            ),
        )
    };
    format!(
        "let rt = {runtime};
let texts = union isfuzzy=true ({texts}), (print QueryId = \"\", Text = \"\" | where false)
| summarize Text = take_any(Text) by QueryId;
rt
| summarize calls = sum(Calls), total_ms = sum(TotalMs), max_ms = max(MaxMs), rows = sum(Rows), query_kind = take_any(Kind),
    db = take_any(Db), last_at = max(EndTime) by QueryId
| where calls > 0
| extend mean_ms = total_ms / calls
| join kind=leftouter texts on QueryId
| project query_id = QueryId, text = Text, query_kind, db, calls, total_ms, mean_ms, max_ms, rows, last_at
| order by total_ms desc
| take {MAX_QUERIES}"
    )
}

/// The errors and slow statements `server` logged, newest first.
pub fn server_logs_kql(server: &str, dedicated: bool) -> String {
    let server = kql_string(server);
    let source = if dedicated {
        format!(
            "PGSQLServerLogs\n| where LogicalServerName =~ {server}\n| extend level = tostring(column_ifexists(\"ErrorLevel\", \"\")), message = tostring(column_ifexists(\"Message\", \"\"))"
        )
    } else {
        format!(
            "AzureDiagnostics\n| where Category == \"{LOGS_CATEGORY}\" and LogicalServerName_s =~ {server}\n| extend level = tostring(column_ifexists(\"errorLevel_s\", \"\")), message = tostring(column_ifexists(\"Message\", \"\"))"
        )
    };
    format!(
        "{source}
| where level in~ (\"ERROR\", \"FATAL\", \"PANIC\") or message has \"duration:\"
| project at = TimeGenerated, level, message
| order by at desc
| take {MAX_LOG_LINES}"
    )
}

pub fn parse_slow(table: &KqlTable) -> Vec<AzSlowQuery> {
    Row::all(table)
        .map(|r| AzSlowQuery {
            query_id: r.text("query_id"),
            text: r.opt_text("text"),
            kind: r.text("query_kind"),
            database: r.text("db"),
            calls: r.count("calls"),
            total_ms: r.number("total_ms"),
            mean_ms: r.number("mean_ms"),
            max_ms: r.number("max_ms"),
            rows: r.count("rows"),
            last_at: r.text("last_at"),
        })
        .collect()
}

pub fn parse_logs(table: &KqlTable) -> Vec<AzPgLogLine> {
    Row::all(table)
        .map(|r| {
            let message = r.text("message");
            let message = if message.chars().count() > MESSAGE_CHARS {
                let mut short: String = message.chars().take(MESSAGE_CHARS).collect();
                short.push('…');
                short
            } else {
                message
            };
            AzPgLogLine { at: r.text("at"), level: r.text("level").to_ascii_uppercase(), message }
        })
        .collect()
}

/// The server's Query Store and logs. `refresh` reads again even when a recent answer is kept.
pub async fn insights(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    server: &str,
    refresh: bool,
    cancel: &CancellationToken,
) -> IdeResult<AzPgInsights> {
    check_name("PostgreSQL server", server)?;
    let all = resources::in_env(client, config, env, cancel).await?;
    let id = all
        .iter()
        .find(|r| r.kind == AzResourceKind::Postgres && r.name.eq_ignore_ascii_case(server))
        .map(|r| r.id.clone())
        .ok_or_else(|| IdeError::not_found(format!("No PostgreSQL server \"{server}\" in {}", env.title())))?;
    let key = id.to_lowercase();
    if !refresh {
        let kept = KEPT.lock().get(&key).filter(|(at, _)| at.elapsed() < KEEP).map(|(_, v)| v.clone());
        if let Some(v) = kept {
            return Ok(v);
        }
    }
    let workspaces: Vec<AzWorkspaceRef> = all
        .iter()
        .filter(|r| r.kind == AzResourceKind::LogAnalytics)
        .map(|r| AzWorkspaceRef { id: r.id.clone(), name: r.name.clone() })
        .collect();
    let mode_path = format!("{id}/configurations/pg_qs.query_capture_mode");
    let (targets, mode) =
        futures::join!(loganalytics::diagnostics(client, &id, cancel), client.arm_get(&mode_path, SERVER_API, cancel));
    let mut problems = Vec::new();
    let capture_mode = match mode {
        Ok(v) => opt_text(&v, "/properties/value").map(|m| m.to_ascii_lowercase()),
        Err(e) => {
            problems.push(format!("Query Store setting: {}", e.message));
            None
        }
    };
    let targets = targets?;
    let mut out = AzPgInsights {
        server_id: id.clone(),
        setup: AzPgSetup::NotSent { workspaces },
        capture_mode,
        hours: HOURS,
        slow: Vec::new(),
        logs: Vec::new(),
        problems,
        read_at: now_rfc3339(),
    };
    if let Some(t) = pick_target(&targets) {
        let (query_store, server_logs) = (t.sends(QUERY_STORE_CATEGORY), t.sends(LOGS_CATEGORY));
        out.setup = AzPgSetup::Sent {
            workspace: t.workspace.clone(),
            setting: t.name.clone(),
            dedicated: t.dedicated,
            query_store,
            server_logs,
        };
        let workspace = loganalytics::customer_id(client, &t.workspace, cancel).await?;
        let minutes = HOURS * 60;
        let slow_kql = slow_query_kql(server, t.dedicated);
        let logs_kql = server_logs_kql(server, t.dedicated);
        let (slow, logs) = futures::join!(
            async {
                if query_store {
                    Some(loganalytics::query(client, &workspace, &slow_kql, minutes, cancel).await)
                } else {
                    None
                }
            },
            async {
                if server_logs {
                    Some(loganalytics::query(client, &workspace, &logs_kql, minutes, cancel).await)
                } else {
                    None
                }
            },
        );
        match slow {
            Some(Ok(t)) => out.slow = parse_slow(&t),
            Some(Err(e)) => out.problems.push(format!("Query Store: {}", e.message)),
            None => {}
        }
        match logs {
            Some(Ok(t)) => out.logs = parse_logs(&t),
            Some(Err(e)) => out.problems.push(format!("Server logs: {}", e.message)),
            None => {}
        }
    }
    KEPT.lock().insert(key, (Instant::now(), out.clone()));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn target(name: &str, categories: &[&str]) -> DiagnosticTarget {
        DiagnosticTarget {
            name: name.into(),
            workspace: format!("/w/{name}"),
            dedicated: true,
            categories: categories.iter().map(|c| (*c).to_owned()).collect(),
        }
    }

    #[test]
    fn picks_the_setting_with_query_store_first() {
        let logs = target("logs", &[LOGS_CATEGORY]);
        let qs = target("qs", &[QUERY_STORE_CATEGORY]);
        assert_eq!(pick_target(&[logs.clone(), qs]).unwrap().name, "qs");
        assert_eq!(pick_target(std::slice::from_ref(&logs)).unwrap().name, "logs");
        assert!(pick_target(&[target("other", &["PostgreSQLFlexSessions"])]).is_none());
    }

    #[test]
    fn builds_queries_for_both_table_kinds() {
        let dedicated = slow_query_kql("psql-shop-dev", true);
        assert!(dedicated.starts_with("let rt = PGSQLQueryStoreRuntime"));
        assert!(dedicated.contains("LogicalServerName =~ \"psql-shop-dev\""));
        assert!(dedicated.contains("(print QueryId = \"\", Text = \"\" | where false)"));
        assert!(dedicated.ends_with("| take 25"));
        let diagnostics = slow_query_kql("psql-shop-dev", false);
        assert!(diagnostics.contains("Category == \"PostgreSQLFlexQueryStoreRuntime\""));
        assert!(diagnostics.contains("column_ifexists(\"Calls_d\", real(null))"));
        assert!(server_logs_kql("psql-shop-dev", true).starts_with("PGSQLServerLogs"));
        assert!(server_logs_kql("psql-shop-dev", false).contains("Category == \"PostgreSQLLogs\""));
    }

    fn table(columns: &[&str], rows: Value) -> KqlTable {
        KqlTable::parse(&json!({"tables": [{
            "columns": columns.iter().map(|c| json!({"name": c, "type": "string"})).collect::<Vec<_>>(),
            "rows": rows
        }]}))
    }

    #[test]
    fn parses_slow_queries_and_log_lines() {
        let slow = parse_slow(&table(
            &["query_id", "text", "query_kind", "db", "calls", "total_ms", "mean_ms", "max_ms", "rows", "last_at"],
            json!([
                ["-123", "select * from cert where id = $1", "select", "ordersdb", 400, 8000.0, 20.0, 900.5, 400, "t"],
                ["77", "", "update", "ordersdb", 2, 10.0, 5.0, 6.0, 2, "t"]
            ]),
        ));
        assert_eq!(slow[0].calls, 400);
        assert_eq!(slow[0].text.as_deref(), Some("select * from cert where id = $1"));
        assert_eq!(slow[1].text, None);
        let logs = parse_logs(&table(&["at", "level", "message"], json!([["t", "error", "deadlock detected"]])));
        assert_eq!(logs[0].level, "ERROR");
    }
}
