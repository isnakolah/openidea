//! A container app's console and system logs from its environment's Log Analytics workspace,
//! read a batch at a time with a cursor: each batch holds only the lines that arrived after the
//! last one (by ingestion time, so lines that arrive late are not missed).
//!
//! The workspace is the one the app's environment writes to: its `log-analytics` destination, or
//! with the `azure-monitor` destination the workspace its diagnostic settings send to. Its tables
//! are either the classic custom ones (`ContainerAppConsoleLogs_CL`, `_s` columns) or the newer
//! resource-specific ones (`ContainerAppConsoleLogs`); which exist is asked once and remembered.

use crate::client::AzClient;
use crate::config::{AzureConfig, AzureEnvironment, check_name};
use crate::json::opt_text;
use crate::loganalytics::{self, Row, is_missing_table, kql_string};
use crate::model::AzResourceKind;
use crate::monitor::KqlTable;
use crate::{apps, resources};
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::{Duration, Instant};

const ENVIRONMENTS_API: &str = "2024-03-01";
/// How far back the first batch looks, and how many lines it keeps at most (the newest).
const FIRST_MINUTES: u32 = 30;
const FIRST_LINES: usize = 300;
/// How far back a later batch looks for lines that arrived since the cursor, and its most lines.
const NEXT_MINUTES: u32 = 120;
const NEXT_LINES: usize = 1000;
/// The longest message kept of one line.
const MESSAGE_CHARS: usize = 8000;
/// How long where an app's logs go, and which tables a workspace has, are remembered.
const REMEMBER: Duration = Duration::from_secs(10 * 60);

/// The log tables the stream reads, classic first.
pub const TABLES: &[&str] =
    &["ContainerAppConsoleLogs_CL", "ContainerAppConsoleLogs", "ContainerAppSystemLogs_CL", "ContainerAppSystemLogs"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AzLogSource {
    /// What the app's containers wrote to stdout and stderr.
    Console,
    /// What Container Apps itself said about the app: revisions, replicas, probes, scaling.
    System,
}

/// One log line.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzLogLine {
    pub at: String,
    pub source: AzLogSource,
    pub revision: String,
    pub replica: String,
    pub container: String,
    /// `stdout` or `stderr` for console lines.
    pub stream: String,
    /// `error`, `warn` or `info` for system lines; empty for console lines (their text says it).
    pub level: String,
    pub message: String,
}

/// Whether the app's logs can be read, and where from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AzLogSetup {
    Ready {
        /// The workspace id the lines come from.
        workspace: String,
        /// The tables read, of [`TABLES`].
        tables: Vec<String>,
    },
    /// The environment keeps no logs in a workspace this sign-in can read, or none yet.
    NotSetUp { reason: String },
}

/// One batch of the stream.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzLogBatch {
    pub setup: AzLogSetup,
    /// Oldest first.
    pub lines: Vec<AzLogLine>,
    /// Pass back as `since` for the next batch; `None` until a line arrived.
    pub cursor: Option<String>,
    /// More lines arrived than one batch holds: the next batch continues.
    pub more: bool,
}

#[derive(Clone, Debug)]
enum Destination {
    Workspace(String),
    NotSetUp(String),
}

static DESTINATIONS: LazyLock<parking_lot::Mutex<HashMap<String, (Instant, Destination)>>> =
    LazyLock::new(Default::default);
type TablesRead = (Instant, Vec<String>);
static WORKSPACE_TABLES: LazyLock<parking_lot::Mutex<HashMap<String, TablesRead>>> = LazyLock::new(Default::default);

fn remembered<T: Clone>(map: &parking_lot::Mutex<HashMap<String, (Instant, T)>>, key: &str) -> Option<T> {
    map.lock().get(key).filter(|(at, _)| at.elapsed() < REMEMBER).map(|(_, v)| v.clone())
}

/// Where the logs of the managed environment `env_id` go.
async fn destination(client: &AzClient, env_id: &str, cancel: &CancellationToken) -> IdeResult<Destination> {
    let key = env_id.to_lowercase();
    if let Some(found) = remembered(&DESTINATIONS, &key) {
        return Ok(found);
    }
    let managed = client.arm_get(env_id, ENVIRONMENTS_API, cancel).await?;
    let kind = opt_text(&managed, "/properties/appLogsConfiguration/destination").unwrap_or_default();
    let found = match kind.to_ascii_lowercase().as_str() {
        "log-analytics" => {
            match opt_text(&managed, "/properties/appLogsConfiguration/logAnalyticsConfiguration/customerId") {
                Some(id) => Destination::Workspace(id),
                None => Destination::NotSetUp("The environment names no Log Analytics workspace".to_owned()),
            }
        }
        "azure-monitor" => {
            let targets = loganalytics::diagnostics(client, env_id, cancel).await?;
            let best = targets
                .iter()
                .find(|t| t.sends("ContainerAppConsoleLogs") || t.sends("ContainerAppSystemLogs"))
                .or(targets.first());
            match best {
                Some(t) => Destination::Workspace(loganalytics::customer_id(client, &t.workspace, cancel).await?),
                None => Destination::NotSetUp(
                    "The environment sends its logs to Azure Monitor, but no diagnostic setting sends them to a Log Analytics workspace"
                        .to_owned(),
                ),
            }
        }
        "" | "none" => Destination::NotSetUp("The environment does not keep its apps' logs".to_owned()),
        other => Destination::NotSetUp(format!("The environment sends its logs to {other}, not to Log Analytics")),
    };
    DESTINATIONS.lock().insert(key, (Instant::now(), found.clone()));
    Ok(found)
}

/// The query that tells which of [`TABLES`] the workspace has rows in.
pub fn tables_query() -> String {
    let legs: Vec<String> =
        TABLES.iter().map(|t| format!("({t} | take 1 | project found = {})", kql_string(t))).collect();
    format!("union isfuzzy=true {}\n| distinct found", legs.join(", "))
}

/// Which of [`TABLES`] the workspace has rows in, over the last week; empty when none.
async fn tables(client: &AzClient, workspace: &str, cancel: &CancellationToken) -> IdeResult<Vec<String>> {
    if let Some(found) = remembered(&WORKSPACE_TABLES, workspace) {
        return Ok(found);
    }
    let found = match loganalytics::query(client, workspace, &tables_query(), 7 * 24 * 60, cancel).await {
        Ok(t) => {
            let said: Vec<String> = Row::all(&t).map(|r| r.text("found")).collect();
            TABLES.iter().filter(|t| said.iter().any(|s| s == *t)).map(|t| (*t).to_owned()).collect()
        }
        Err(e) if is_missing_table(&e) => Vec::new(),
        Err(e) => return Err(e),
    };
    WORKSPACE_TABLES.lock().insert(workspace.to_owned(), (Instant::now(), found.clone()));
    Ok(found)
}

/// What the stream asks for.
#[derive(Clone, Debug, Default)]
pub struct LogQuery<'a> {
    pub app: &'a str,
    pub tables: &'a [String],
    /// The cursor of the last batch.
    pub since: Option<Timestamp>,
    pub revision: Option<&'a str>,
    pub replica: Option<&'a str>,
}

/// Column names of one table, in the order the query projects them.
struct Columns {
    app: &'static str,
    revision: &'static str,
    replica: &'static str,
    container: &'static str,
    stream: &'static str,
    level: &'static str,
    reason: &'static str,
    message: &'static str,
}

fn columns(table: &str) -> Option<(&'static str, Columns)> {
    Some(match table {
        "ContainerAppConsoleLogs_CL" => (
            "console",
            Columns {
                app: "ContainerAppName_s",
                revision: "RevisionName_s",
                replica: "ContainerGroupName_s",
                container: "ContainerName_s",
                stream: "Stream_s",
                level: "",
                reason: "",
                message: "Log_s",
            },
        ),
        "ContainerAppConsoleLogs" => (
            "console",
            Columns {
                app: "ContainerAppName",
                revision: "RevisionName",
                replica: "ContainerGroupName",
                container: "ContainerName",
                stream: "Stream",
                level: "",
                reason: "",
                message: "Log",
            },
        ),
        "ContainerAppSystemLogs_CL" => (
            "system",
            Columns {
                app: "ContainerAppName_s",
                revision: "RevisionName_s",
                replica: "ReplicaName_s",
                container: "",
                stream: "",
                level: "Type_s",
                reason: "Reason_s",
                message: "Log_s",
            },
        ),
        "ContainerAppSystemLogs" => (
            "system",
            Columns {
                app: "ContainerAppName",
                revision: "RevisionName",
                replica: "ReplicaName",
                container: "ContainerName",
                stream: "",
                level: "Type",
                reason: "Reason",
                message: "Log",
            },
        ),
        _ => return None,
    })
}

/// A column as text, empty where the table has no such column.
fn col(name: &str) -> String {
    if name.is_empty() { "\"\"".to_owned() } else { format!("tostring(column_ifexists({}, \"\"))", kql_string(name)) }
}

/// The batch's query. Lines of the app (and of a revision and replica when given), oldest first:
/// the newest [`FIRST_LINES`] of the last [`FIRST_MINUTES`] without a cursor, else those ingested
/// after it, at most [`NEXT_LINES`].
pub fn build_query(q: &LogQuery<'_>) -> String {
    let window = match q.since {
        Some(t) => format!("where ingestion_time() > datetime({t})"),
        None => format!("where TimeGenerated > ago({FIRST_MINUTES}m)"),
    };
    let legs: Vec<String> = q
        .tables
        .iter()
        .filter_map(|t| columns(t).map(|(source, c)| (t, source, c)))
        .map(|(table, source, c)| {
            format!(
                "({table}\n  | {window}\n  | where {} == {}\n  | project at = TimeGenerated, ingested = ingestion_time(), source = \"{source}\", revision = {}, replica = {}, container = {}, stream = {}, level = {}, reason = {}, message = {})",
                col(c.app),
                kql_string(q.app),
                col(c.revision),
                col(c.replica),
                col(c.container),
                col(c.stream),
                col(c.level),
                col(c.reason),
                col(c.message),
            )
        })
        .collect();
    let mut kql = format!("union isfuzzy=true\n{}", legs.join(",\n"));
    if let Some(r) = q.revision {
        kql.push_str(&format!("\n| where revision == {}", kql_string(r)));
    }
    if let Some(r) = q.replica {
        kql.push_str(&format!("\n| where replica == {}", kql_string(r)));
    }
    match q.since {
        Some(_) => kql.push_str(&format!("\n| order by ingested asc, at asc\n| take {}", NEXT_LINES + 1)),
        None => kql.push_str(&format!("\n| top {} by at desc\n| order by at asc", FIRST_LINES + 1)),
    }
    kql
}

/// `Warning`, `Error`… of a system line as a level word.
pub fn level_word(said: &str) -> String {
    let s = said.trim().to_ascii_lowercase();
    if s.is_empty() {
        String::new()
    } else if s.starts_with("err") || s == "fatal" || s == "critical" {
        "error".to_owned()
    } else if s.starts_with("warn") {
        "warn".to_owned()
    } else {
        "info".to_owned()
    }
}

fn shorten(message: &str) -> String {
    if message.chars().count() <= MESSAGE_CHARS {
        return message.trim_end().to_owned();
    }
    let mut short: String = message.chars().take(MESSAGE_CHARS).collect();
    short.push('…');
    short
}

/// A batch out of [`build_query`]'s answer. The query asks for one line more than a batch holds,
/// to tell whether more wait; the cursor is the newest ingestion time of the lines kept, or
/// `since` when there are none.
pub fn parse_batch(table: &KqlTable, since: Option<Timestamp>, setup: AzLogSetup) -> AzLogBatch {
    let cap = if since.is_some() { NEXT_LINES } else { FIRST_LINES };
    let rows: Vec<Row<'_>> = Row::all(table).collect();
    let more = rows.len() > cap;
    // The first batch drops the oldest line it asked for too many; a later one the newest.
    let kept: Vec<&Row<'_>> = match (since.is_some(), more) {
        (true, true) => rows.iter().take(cap).collect(),
        (false, true) => rows.iter().skip(rows.len() - cap).collect(),
        _ => rows.iter().collect(),
    };
    let mut cursor = since;
    let mut lines = Vec::with_capacity(kept.len());
    for r in kept {
        if let Ok(t) = r.text("ingested").parse::<Timestamp>()
            && cursor.is_none_or(|c| t > c)
        {
            cursor = Some(t);
        }
        let system = r.text("source") == "system";
        let reason = r.text("reason");
        let log = r.text("message");
        let message = if reason.trim().is_empty() || log.contains(reason.trim()) {
            log
        } else {
            format!("{}: {log}", reason.trim())
        };
        lines.push(AzLogLine {
            at: r.text("at"),
            source: if system { AzLogSource::System } else { AzLogSource::Console },
            revision: r.text("revision"),
            replica: r.text("replica"),
            container: r.text("container"),
            stream: r.text("stream"),
            level: if system { level_word(&r.text("level")) } else { String::new() },
            message: shorten(&message),
        });
    }
    AzLogBatch { setup, lines, cursor: cursor.map(|t| t.to_string()), more }
}

/// The app's id, by its name in `env`.
async fn app_id(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    name: &str,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    resources::of_kind(client, config, env, AzResourceKind::ContainerApp, cancel)
        .await?
        .into_iter()
        .find(|r| r.name.eq_ignore_ascii_case(name))
        .map(|r| r.id)
        .ok_or_else(|| IdeError::not_found(format!("No container app \"{name}\" in {}", env.title())))
}

/// The managed environment of an app, by the app's id.
async fn environment_of(client: &AzClient, app_id: &str, cancel: &CancellationToken) -> IdeResult<String> {
    let app = client.arm_get(app_id, apps::API, cancel).await?;
    opt_text(&app, "/properties/managedEnvironmentId")
        .or_else(|| opt_text(&app, "/properties/environmentId"))
        .ok_or_else(|| IdeError::not_found("The container app names no environment"))
}

/// Which lines of which app a batch is for.
#[derive(Clone, Copy, Debug, Default)]
pub struct LogRequest<'a> {
    pub app: &'a str,
    /// A cursor of an earlier batch.
    pub since: Option<&'a str>,
    pub revision: Option<&'a str>,
    pub replica: Option<&'a str>,
}

/// The next batch of the app's log lines, after the request's cursor.
pub async fn batch(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    request: LogRequest<'_>,
    cancel: &CancellationToken,
) -> IdeResult<AzLogBatch> {
    let LogRequest { app, since, revision, replica } = request;
    check_name("container app", app)?;
    for name in [revision, replica].into_iter().flatten() {
        check_name("revision or replica", name)?;
    }
    let since = match since.map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => Some(s.parse::<Timestamp>().map_err(|_| IdeError::invalid(format!("\"{s}\" is not a time")))?),
        None => None,
    };
    let not_set_up = |reason: String| AzLogBatch {
        setup: AzLogSetup::NotSetUp { reason },
        lines: Vec::new(),
        cursor: since.map(|t| t.to_string()),
        more: false,
    };
    let id = app_id(client, config, env, app, cancel).await?;
    let env_id = environment_of(client, &id, cancel).await?;
    let workspace = match destination(client, &env_id, cancel).await? {
        Destination::Workspace(w) => w,
        Destination::NotSetUp(reason) => return Ok(not_set_up(reason)),
    };
    let found = tables(client, &workspace, cancel).await?;
    if found.is_empty() {
        return Ok(not_set_up(
            "The environment's Log Analytics workspace has no container app logs from the last 7 days".to_owned(),
        ));
    }
    let kql = build_query(&LogQuery { app, tables: &found, since, revision, replica });
    let minutes = if since.is_some() { NEXT_MINUTES } else { FIRST_MINUTES };
    let table = loganalytics::query(client, &workspace, &kql, minutes, cancel).await?;
    Ok(parse_batch(&table, since, AzLogSetup::Ready { workspace, tables: found }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    const COLS: &[&str] =
        &["at", "ingested", "source", "revision", "replica", "container", "stream", "level", "reason", "message"];

    fn table(rows: Value) -> KqlTable {
        KqlTable::parse(&json!({"tables": [{
            "columns": COLS.iter().map(|c| json!({"name": c, "type": "string"})).collect::<Vec<_>>(),
            "rows": rows
        }]}))
    }

    fn ready() -> AzLogSetup {
        AzLogSetup::Ready { workspace: "w".into(), tables: vec!["ContainerAppConsoleLogs".into()] }
    }

    #[test]
    fn builds_the_first_query_over_the_tables_found() {
        let tables = vec!["ContainerAppConsoleLogs_CL".to_owned(), "ContainerAppSystemLogs".to_owned()];
        let kql = build_query(&LogQuery { app: "ca-shop-api", tables: &tables, ..Default::default() });
        assert!(kql.starts_with("union isfuzzy=true"));
        assert!(kql.contains("(ContainerAppConsoleLogs_CL"));
        assert!(kql.contains("tostring(column_ifexists(\"ContainerAppName_s\", \"\")) == \"ca-shop-api\""));
        assert!(kql.contains("replica = tostring(column_ifexists(\"ReplicaName\", \"\"))"));
        assert!(kql.contains("where TimeGenerated > ago(30m)"));
        assert!(kql.ends_with("| top 301 by at desc\n| order by at asc"));
        assert!(!kql.contains("ContainerAppConsoleLogs\n"));
    }

    #[test]
    fn builds_a_later_query_from_the_cursor() {
        let tables = vec!["ContainerAppConsoleLogs".to_owned()];
        let since: Timestamp = "2026-12-27T10:00:01.1234567Z".parse().unwrap();
        let kql = build_query(&LogQuery {
            app: "ca-shop-api",
            tables: &tables,
            since: Some(since),
            revision: Some("ca-shop-api--r7"),
            replica: Some("ca-shop-api--r7-abc"),
        });
        assert!(kql.contains("where ingestion_time() > datetime(2026-12-27T10:00:01.1234567Z)"));
        assert!(kql.contains("| where revision == \"ca-shop-api--r7\""));
        assert!(kql.contains("| where replica == \"ca-shop-api--r7-abc\""));
        assert!(kql.ends_with("| order by ingested asc, at asc\n| take 1001"));
    }

    #[test]
    fn asks_which_tables_have_rows() {
        let kql = tables_query();
        assert!(kql.contains("(ContainerAppSystemLogs_CL | take 1 | project found = \"ContainerAppSystemLogs_CL\")"));
        assert!(kql.ends_with("| distinct found"));
    }

    #[test]
    fn parses_lines_and_moves_the_cursor() {
        let t = table(json!([
            [
                "2026-12-27T10:00:00Z",
                "2026-12-27T10:00:05Z",
                "console",
                "r7",
                "rep1",
                "api",
                "stdout",
                "",
                "",
                "GET /health 200"
            ],
            [
                "2026-12-27T10:00:01Z",
                "2026-12-27T10:00:04Z",
                "system",
                "r7",
                "rep1",
                "",
                "",
                "Warning",
                "ProbeFailed",
                "Readiness probe failed"
            ]
        ]));
        let batch = parse_batch(&t, None, ready());
        assert_eq!(batch.lines.len(), 2);
        assert_eq!(batch.lines[0].source, AzLogSource::Console);
        assert_eq!(batch.lines[0].level, "");
        assert_eq!(batch.lines[1].level, "warn");
        assert_eq!(batch.lines[1].message, "ProbeFailed: Readiness probe failed");
        assert_eq!(batch.cursor.as_deref(), Some("2026-12-27T10:00:05Z"));
        assert!(!batch.more);
    }

    #[test]
    fn keeps_the_cursor_when_nothing_arrived() {
        let since: Timestamp = "2026-12-27T10:00:05Z".parse().unwrap();
        let batch = parse_batch(&table(json!([])), Some(since), ready());
        assert!(batch.lines.is_empty());
        assert_eq!(batch.cursor.as_deref(), Some("2026-12-27T10:00:05Z"));
        assert_eq!(parse_batch(&table(json!([])), None, ready()).cursor, None);
    }

    #[test]
    fn says_when_more_lines_wait() {
        let rows: Vec<Value> = (0..=NEXT_LINES)
            .map(|i| {
                let t = Timestamp::from_second(1_800_000_000 + i as i64).unwrap().to_string();
                json!([t, t, "console", "", "", "", "stdout", "", "", format!("line {i}")])
            })
            .collect();
        let since: Timestamp = "2020-01-01T00:00:00Z".parse().unwrap();
        let batch = parse_batch(&table(Value::Array(rows)), Some(since), ready());
        assert!(batch.more);
        assert_eq!(batch.lines.len(), NEXT_LINES);
        assert_eq!(batch.lines.last().unwrap().message, format!("line {}", NEXT_LINES - 1));
        let expected = Timestamp::from_second(1_800_000_000 + NEXT_LINES as i64 - 1).unwrap().to_string();
        assert_eq!(batch.cursor.as_deref(), Some(expected.as_str()));
    }

    #[test]
    fn reads_level_words() {
        assert_eq!(level_word("Error"), "error");
        assert_eq!(level_word("Warning"), "warn");
        assert_eq!(level_word("Normal"), "info");
        assert_eq!(level_word(" "), "");
    }
}
