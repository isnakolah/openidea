//! Azure Monitor metrics (`2023-10-01`) and Application Insights queries
//! (`api.applicationinsights.io`): request health, failures, an operation's trace, and any query.

use crate::auth::Resource;
use crate::client::AzClient;
use crate::json::{as_flag, as_number, cell_text, items, opt_text, text};
use crate::model::{
    AzColumn, AzFailure, AzHealth, AzHealthPoint, AzMetricPoint, AzMetricSeries, AzRoleHealth, AzSpan, AzSpanKind,
    AzTable, AzTrace,
};
use crate::now_rfc3339;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::{SignedDuration, Timestamp};
use reqwest::Url;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::LazyLock;

pub const METRICS_API: &str = "2023-10-01";
const COMPONENTS_API: &str = "2020-02-02";
const APP_INSIGHTS: &str = "https://api.applicationinsights.io";
/// The health window and how much of it is drawn minute by minute.
const HEALTH_MINUTES: u32 = 60;
const HEALTH_POINTS: i64 = 30;
/// How far back a trace is looked for.
const TRACE_MINUTES: u32 = 7 * 24 * 60;
/// The most rows a query returns.
const MAX_ROWS: usize = 10_000;
/// The metric grains Azure Monitor accepts, in minutes.
const GRAINS: &[(u32, &str)] = &[
    (1, "PT1M"),
    (5, "PT5M"),
    (15, "PT15M"),
    (30, "PT30M"),
    (60, "PT1H"),
    (360, "PT6H"),
    (720, "PT12H"),
    (1440, "P1D"),
];

/// The Application Insights app id of a component, by its ARM id (lower-case); it never changes.
static APP_IDS: LazyLock<parking_lot::Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

/// The smallest grain Azure Monitor accepts that is at least `minutes`.
pub fn grain(minutes: u32) -> &'static str {
    GRAINS.iter().find(|(m, _)| *m >= minutes).map_or("P1D", |(_, g)| *g)
}

/// `start/end` for the last `minutes`, as metrics want it.
fn timespan(minutes: u32) -> IdeResult<String> {
    let end = crate::whole_seconds(Timestamp::now());
    let start =
        end.checked_sub(SignedDuration::from_mins(i64::from(minutes))).map_err(|e| IdeError::invalid(e.to_string()))?;
    Ok(format!("{start}/{end}"))
}

/// Metrics of a resource over the last `minutes`, one point per `interval_minutes` (snapped to a
/// grain Azure Monitor accepts). `filter` splits or narrows by dimension, as in
/// `revisionName eq '*'`.
pub async fn metrics(
    client: &AzClient,
    resource_id: &str,
    names: &[String],
    minutes: u32,
    interval_minutes: u32,
    filter: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzMetricSeries>> {
    if !resource_id.starts_with("/subscriptions/") || resource_id.contains(['?', '#']) {
        return Err(IdeError::invalid(format!("not a resource id: {resource_id}")));
    }
    let names: Vec<&str> = names.iter().map(|n| n.trim()).filter(|n| !n.is_empty()).collect();
    if names.is_empty() {
        return Ok(Vec::new());
    }
    let span = timespan(minutes.clamp(1, 30 * 24 * 60))?;
    let joined = names.join(",");
    let mut query = vec![
        ("metricnames", joined.as_str()),
        ("timespan", span.as_str()),
        ("interval", grain(interval_minutes.max(1))),
        ("aggregation", "Total,Average,Maximum"),
    ];
    if let Some(f) = filter.map(str::trim).filter(|f| !f.is_empty()) {
        query.push(("$filter", f));
    }
    let path = format!("{}/providers/Microsoft.Insights/metrics", resource_id.trim_end_matches('/'));
    let url = crate::client::arm_url(&path, METRICS_API, &query)?;
    Ok(parse_metrics(&client.get(Resource::Arm, url, cancel).await?))
}

pub fn parse_metrics(v: &Value) -> Vec<AzMetricSeries> {
    let mut out = Vec::new();
    for metric in items(v, "/value") {
        let name = opt_text(metric, "/name/value").unwrap_or_else(|| text(metric, "/name/localizedValue"));
        let unit = text(metric, "/unit");
        let series = items(metric, "/timeseries");
        for ts in series {
            let dims: Vec<String> = items(ts, "/metadatavalues").iter().map(|m| text(m, "/value")).collect();
            let label = if series.len() > 1 && !dims.is_empty() {
                format!("{name} · {}", dims.join(", "))
            } else {
                name.clone()
            };
            let points = items(ts, "/data")
                .iter()
                .map(|p| AzMetricPoint {
                    t: text(p, "/timeStamp"),
                    total: p.get("total").and_then(as_number),
                    average: p.get("average").and_then(as_number),
                    maximum: p.get("maximum").and_then(as_number),
                })
                .collect();
            out.push(AzMetricSeries { name: label, unit: unit.clone(), points });
        }
    }
    out
}

/// The Application Insights app id of the component `component_id`.
pub async fn app_id(client: &AzClient, component_id: &str, cancel: &CancellationToken) -> IdeResult<String> {
    let key = component_id.to_lowercase();
    let known = APP_IDS.lock().get(&key).cloned();
    if let Some(id) = known {
        return Ok(id);
    }
    let component = client.arm_get(component_id, COMPONENTS_API, cancel).await?;
    let id = opt_text(&component, "/properties/AppId")
        .ok_or_else(|| IdeError::new(ErrorKind::Protocol, "the Application Insights component has no app id"))?;
    APP_IDS.lock().insert(key, id.clone());
    Ok(id)
}

/// A query result, cells as Azure sent them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct KqlTable {
    pub columns: Vec<(String, String)>,
    pub rows: Vec<Vec<Value>>,
}

impl KqlTable {
    /// The first table of an answer.
    pub fn parse(v: &Value) -> Self {
        let Some(table) = items(v, "/tables").first() else { return Self::default() };
        let columns = items(table, "/columns").iter().map(|c| (text(c, "/name"), text(c, "/type"))).collect();
        let rows = items(table, "/rows").iter().take(MAX_ROWS).filter_map(|r| r.as_array().cloned()).collect();
        Self { columns, rows }
    }

    fn column(&self, name: &str) -> Option<usize> {
        self.columns.iter().position(|(n, _)| n == name)
    }

    /// The rows, for reading cells by column name.
    fn records(&self) -> Vec<Record<'_>> {
        self.rows.iter().map(|row| Record { table: self, row }).collect()
    }

    pub fn into_table(self) -> AzTable {
        AzTable {
            columns: self.columns.into_iter().map(|(name, type_)| AzColumn { name, type_ }).collect(),
            rows: self.rows.iter().map(|r| r.iter().map(cell_text).collect()).collect(),
        }
    }
}

static NULL: Value = Value::Null;

struct Record<'a> {
    table: &'a KqlTable,
    row: &'a [Value],
}

impl Record<'_> {
    fn get(&self, column: &str) -> &Value {
        self.table.column(column).and_then(|i| self.row.get(i)).unwrap_or(&NULL)
    }

    fn text(&self, column: &str) -> String {
        cell_text(self.get(column))
    }

    fn opt_text(&self, column: &str) -> Option<String> {
        Some(self.text(column)).filter(|s| !s.trim().is_empty())
    }

    fn number(&self, column: &str) -> f64 {
        as_number(self.get(column)).unwrap_or(0.0)
    }

    fn count(&self, column: &str) -> u64 {
        self.number(column).max(0.0) as u64
    }
}

/// Runs `kql` on the component's data over the last `minutes`.
pub async fn query(
    client: &AzClient,
    component_id: &str,
    kql: &str,
    minutes: u32,
    cancel: &CancellationToken,
) -> IdeResult<KqlTable> {
    let app = app_id(client, component_id, cancel).await?;
    let url =
        Url::parse(&format!("{APP_INSIGHTS}/v1/apps/{app}/query")).map_err(|e| IdeError::internal(e.to_string()))?;
    let body = json!({ "query": kql, "timespan": format!("PT{}M", minutes.max(1)) });
    Ok(KqlTable::parse(&client.query(Resource::AppInsights, url, &body, cancel).await?))
}

/// Any query, every cell as text.
pub async fn table(
    client: &AzClient,
    component_id: &str,
    kql: &str,
    minutes: u32,
    cancel: &CancellationToken,
) -> IdeResult<AzTable> {
    if kql.trim().is_empty() {
        return Err(IdeError::invalid("The query is empty"));
    }
    Ok(query(client, component_id, kql, minutes.clamp(1, 90 * 24 * 60), cancel).await?.into_table())
}

const HEALTH_QUERY: &str = r#"let r = requests | where timestamp > ago(60m);
union
  (r | summarize requests = count(), failed = countif(toint(resultCode) >= 500), p95 = percentile(duration, 95)
     | extend part = "total"),
  (r | where timestamp > ago(30m)
     | summarize requests = count(), failed = countif(toint(resultCode) >= 500), p95 = percentile(duration, 95)
       by t = bin(timestamp, 1m)
     | extend part = "minute"),
  (r | summarize requests = count(), failed = countif(toint(resultCode) >= 500), p95 = percentile(duration, 95)
       by role = cloud_RoleName
     | extend part = "role")
| project part, t, role, requests, failed, p95"#;

/// Requests of the last hour: totals, the last 30 minutes minute by minute, and by role.
pub async fn health(client: &AzClient, component_id: &str, cancel: &CancellationToken) -> IdeResult<AzHealth> {
    let table = query(client, component_id, HEALTH_QUERY, HEALTH_MINUTES, cancel).await?;
    Ok(parse_health(&table, Timestamp::now()))
}

/// [`HEALTH_QUERY`]'s answer; minutes without requests up to `now` are filled with zeros.
pub fn parse_health(table: &KqlTable, now: Timestamp) -> AzHealth {
    let mut health = AzHealth {
        window_minutes: HEALTH_MINUTES,
        requests: 0,
        failed: 0,
        p95_ms: 0.0,
        per_minute: Vec::new(),
        by_role: Vec::new(),
    };
    let mut minutes: HashMap<i64, AzHealthPoint> = HashMap::new();
    for r in table.records() {
        match r.text("part").as_str() {
            "total" => {
                health.requests = r.count("requests");
                health.failed = r.count("failed");
                health.p95_ms = r.number("p95");
            }
            "minute" => {
                if let Ok(t) = r.text("t").parse::<Timestamp>() {
                    let point = AzHealthPoint {
                        t: String::new(),
                        requests: r.count("requests"),
                        failed: r.count("failed"),
                        p95_ms: r.number("p95"),
                    };
                    minutes.insert(t.as_second().div_euclid(60), point);
                }
            }
            "role" => health.by_role.push(AzRoleHealth {
                role: r.text("role"),
                requests: r.count("requests"),
                failed: r.count("failed"),
                p95_ms: r.number("p95"),
            }),
            _ => {}
        }
    }
    let last = now.as_second().div_euclid(60);
    for minute in (last - HEALTH_POINTS + 1)..=last {
        let mut point =
            minutes.remove(&minute).unwrap_or(AzHealthPoint { t: String::new(), requests: 0, failed: 0, p95_ms: 0.0 });
        point.t = Timestamp::from_second(minute * 60).map(|t| t.to_string()).unwrap_or_default();
        health.per_minute.push(point);
    }
    health.by_role.sort_by(|a, b| b.requests.cmp(&a.requests).then_with(|| a.role.cmp(&b.role)));
    health
}

const FAILURES_QUERY: &str = r#"let failed = requests
| where tostring(success) =~ "false"
| summarize n = count(), last_at = max(timestamp), example = take_any(operation_Id)
    by operation = name, code = resultCode, role = cloud_RoleName;
let problems = exceptions
| summarize problem_n = count() by operation = operation_Name, problem = problemId
| summarize arg_max(problem_n, problem) by operation;
failed
| join kind=leftouter problems on operation
| project operation, code, role, n, last_at, example, problem, problem_n
| order by n desc
| take 50"#;

/// Failed requests over the last `minutes`, grouped by operation, result code and role, the most
/// frequent first.
pub async fn failures(
    client: &AzClient,
    component_id: &str,
    minutes: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AzFailure>> {
    let table = query(client, component_id, FAILURES_QUERY, minutes.clamp(5, 30 * 24 * 60), cancel).await?;
    Ok(parse_failures(&table))
}

pub fn parse_failures(table: &KqlTable) -> Vec<AzFailure> {
    table
        .records()
        .iter()
        .map(|r| AzFailure {
            operation_name: r.text("operation"),
            result_code: r.text("code"),
            role: r.text("role"),
            count: r.count("n"),
            last_at: r.text("last_at"),
            sample_operation_id: r.text("example"),
            problem: r.opt_text("problem"),
            problem_count: r.count("problem_n"),
        })
        .collect()
}

/// An operation id as Application Insights writes them (W3C trace ids, older `|…` ids).
pub fn is_operation_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.|:".contains(c))
}

/// Everything recorded for one operation, in time order.
pub async fn trace(
    client: &AzClient,
    component_id: &str,
    operation_id: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzTrace> {
    let operation_id = operation_id.trim();
    if !is_operation_id(operation_id) {
        return Err(IdeError::invalid(format!("\"{operation_id}\" is not an operation id")));
    }
    let kql = format!(
        r#"union requests, dependencies, exceptions, traces
| where operation_Id == "{operation_id}"
| project timestamp, itemType, id, itemId, operation_ParentId, name, cloud_RoleName, target, duration, success,
    resultCode, type, data, outerMessage, problemId, message
| order by timestamp asc
| take 500"#
    );
    let table = query(client, component_id, &kql, TRACE_MINUTES, cancel).await?;
    Ok(parse_trace(operation_id, &table))
}

/// The longest name a trace message gets; the whole message is its detail.
const NAME_CHARS: usize = 120;

pub fn parse_trace(operation_id: &str, table: &KqlTable) -> AzTrace {
    let records = table.records();
    let first = records.iter().find_map(|r| r.text("timestamp").parse::<Timestamp>().ok());
    let spans = records
        .iter()
        .filter_map(|r| {
            let kind = match r.text("itemType").as_str() {
                "request" => AzSpanKind::Request,
                "dependency" => AzSpanKind::Dependency,
                "exception" => AzSpanKind::Exception,
                "trace" => AzSpanKind::Trace,
                _ => return None,
            };
            let timestamp = r.text("timestamp");
            let start_ms = match (first, timestamp.parse::<Timestamp>()) {
                (Some(first), Ok(at)) => at.duration_since(first).as_secs_f64() * 1000.0,
                _ => 0.0,
            };
            let message = r.opt_text("message");
            let (name, detail) = match kind {
                AzSpanKind::Request => (r.text("name"), None),
                AzSpanKind::Dependency => (r.text("name"), r.opt_text("data").map(|d| redact_url_secrets(&d))),
                AzSpanKind::Exception => (
                    r.opt_text("type").or_else(|| r.opt_text("problemId")).unwrap_or_default(),
                    r.opt_text("outerMessage"),
                ),
                AzSpanKind::Trace => (message.as_deref().map(|m| shorten(m, NAME_CHARS)).unwrap_or_default(), message),
            };
            let success = match kind {
                AzSpanKind::Request | AzSpanKind::Dependency => as_flag(r.get("success")),
                AzSpanKind::Exception => Some(false),
                AzSpanKind::Trace => None,
            };
            Some(AzSpan {
                id: r.opt_text("id").unwrap_or_else(|| r.text("itemId")),
                parent_id: r.opt_text("operation_ParentId").filter(|p| p != operation_id),
                kind,
                name,
                role: r.text("cloud_RoleName"),
                target: r.opt_text("target"),
                start_ms,
                duration_ms: r.number("duration"),
                success,
                result_code: r.opt_text("resultCode"),
                detail,
                timestamp,
            })
        })
        .collect();
    AzTrace {
        operation_id: operation_id.to_owned(),
        started_at: first.map(|t| t.to_string()).unwrap_or_else(now_rfc3339),
        spans,
    }
}

fn shorten(text: &str, max: usize) -> String {
    let line = text.lines().next().unwrap_or_default();
    if line.chars().count() <= max && line.len() == text.len() {
        return line.to_owned();
    }
    let mut short: String = line.chars().take(max).collect();
    short.push('…');
    short
}

/// Query parameters that carry credentials (`sig` of a SAS, `code` of a function key…) with
/// their values replaced.
pub fn redact_url_secrets(text: &str) -> String {
    const NAMES: &[&str] =
        &["sig", "code", "token", "access_token", "password", "pwd", "key", "apikey", "api_key", "secret"];
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(['?', '&']) {
        out.push_str(&rest[..=at]);
        rest = &rest[at + 1..];
        let end = rest.find(['&', ' ', '#', '"', '\'']).unwrap_or(rest.len());
        let (param, tail) = rest.split_at(end);
        match param.split_once('=') {
            Some((name, value)) if !value.is_empty() && NAMES.iter().any(|n| name.eq_ignore_ascii_case(n)) => {
                out.push_str(name);
                out.push_str("=***");
            }
            _ => out.push_str(param),
        }
        rest = tail;
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(columns: &[&str], rows: Value) -> KqlTable {
        KqlTable::parse(&json!({
            "tables": [{
                "name": "PrimaryResult",
                "columns": columns.iter().map(|c| json!({"name": c, "type": "string"})).collect::<Vec<_>>(),
                "rows": rows
            }]
        }))
    }

    #[test]
    fn snaps_intervals_to_grains() {
        assert_eq!(grain(1), "PT1M");
        assert_eq!(grain(2), "PT5M");
        assert_eq!(grain(60), "PT1H");
        assert_eq!(grain(90), "PT6H");
        assert_eq!(grain(5000), "P1D");
    }

    #[test]
    fn parses_metric_series() {
        let v = json!({
            "value": [{
                "name": {"value": "Requests", "localizedValue": "Requests"},
                "unit": "Count",
                "timeseries": [
                    {"metadatavalues": [{"name": {"value": "revisionName"}, "value": "r1"}],
                     "data": [{"timeStamp": "2026-12-26T10:00:00Z", "total": 12.0}]},
                    {"metadatavalues": [{"name": {"value": "revisionName"}, "value": "r2"}],
                     "data": [{"timeStamp": "2026-12-26T10:00:00Z"}]}
                ]
            }, {
                "name": {"value": "CpuPercentage"},
                "unit": "Percent",
                "timeseries": [{"metadatavalues": [], "data": [{"timeStamp": "t", "average": 3.5, "maximum": 9}]}]
            }]
        });
        let series = parse_metrics(&v);
        assert_eq!(series.len(), 3);
        assert_eq!(series[0].name, "Requests · r1");
        assert_eq!(series[0].points[0].total, Some(12.0));
        assert_eq!(series[1].points[0].total, None);
        assert_eq!(series[2].name, "CpuPercentage");
        assert_eq!(series[2].points[0].maximum, Some(9.0));
    }

    #[test]
    fn reads_health_and_fills_quiet_minutes() {
        let now: Timestamp = "2026-12-26T10:30:20Z".parse().unwrap();
        let t = table(
            &["part", "t", "role", "requests", "failed", "p95"],
            json!([
                ["total", null, null, 120, 3, 250.5],
                ["minute", "2026-12-26T10:30:00Z", null, 10, 1, 300.0],
                ["minute", "2026-12-26T10:29:00Z", null, 4, 0, 120.0],
                ["role", null, "ca-shop-bff", 20, 0, 80.0],
                ["role", null, "ca-shop-api", 100, 3, 260.0]
            ]),
        );
        let h = parse_health(&t, now);
        assert_eq!((h.requests, h.failed, h.p95_ms), (120, 3, 250.5));
        assert_eq!(h.per_minute.len(), 30);
        assert_eq!(h.per_minute[29].t, "2026-12-26T10:30:00Z");
        assert_eq!(h.per_minute[29].requests, 10);
        assert_eq!(h.per_minute[28].requests, 4);
        assert_eq!(h.per_minute[0].t, "2026-12-26T10:01:00Z");
        assert_eq!(h.per_minute[0].requests, 0);
        assert_eq!(h.by_role[0].role, "ca-shop-api");
    }

    #[test]
    fn parses_failures() {
        let t = table(
            &["operation", "code", "role", "n", "last_at", "example", "problem", "problem_n"],
            json!([
                [
                    "POST /orders",
                    "500",
                    "ca-shop-api",
                    7,
                    "2026-12-26T10:00:00Z",
                    "abc123",
                    "System.TimeoutException at Db",
                    5
                ],
                ["GET /health", "503", "ca-shop-bff", 2, "2026-12-26T09:00:00Z", "def456", null, null]
            ]),
        );
        let f = parse_failures(&t);
        assert_eq!(f[0].count, 7);
        assert_eq!(f[0].problem.as_deref(), Some("System.TimeoutException at Db"));
        assert_eq!(f[1].problem, None);
        assert_eq!(f[1].problem_count, 0);
    }

    #[test]
    fn builds_a_trace() {
        let cols = [
            "timestamp",
            "itemType",
            "id",
            "itemId",
            "operation_ParentId",
            "name",
            "cloud_RoleName",
            "target",
            "duration",
            "success",
            "resultCode",
            "type",
            "data",
            "outerMessage",
            "problemId",
            "message",
        ];
        let t = table(
            &cols,
            json!([
                [
                    "2026-12-26T10:00:00.0000000Z",
                    "request",
                    "r1",
                    "i1",
                    "op1",
                    "POST /orders",
                    "api",
                    null,
                    812.5,
                    "False",
                    "500",
                    null,
                    null,
                    null,
                    null,
                    null
                ],
                [
                    "2026-12-26T10:00:00.1000000Z",
                    "dependency",
                    "d1",
                    "i2",
                    "r1",
                    "SQL: shop",
                    "api",
                    "db.postgres",
                    700.0,
                    false,
                    "",
                    "SQL",
                    "https://x.blob.core.windows.net/c?sv=1&sig=abc&se=2",
                    null,
                    null,
                    null
                ],
                [
                    "2026-12-26T10:00:00.8000000Z",
                    "exception",
                    "",
                    "i3",
                    "r1",
                    null,
                    "api",
                    null,
                    null,
                    null,
                    null,
                    "System.TimeoutException",
                    null,
                    "Timed out",
                    "p1",
                    null
                ],
                [
                    "2026-12-26T10:00:00.9000000Z",
                    "trace",
                    "",
                    "i4",
                    "r1",
                    null,
                    "api",
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    "Order failed"
                ]
            ]),
        );
        let trace = parse_trace("op1", &t);
        assert_eq!(trace.started_at, "2026-12-26T10:00:00Z");
        assert_eq!(trace.spans.len(), 4);
        let [request, dependency, exception, log] = &trace.spans[..] else { panic!() };
        assert_eq!(request.parent_id, None);
        assert_eq!(request.success, Some(false));
        assert_eq!(dependency.parent_id.as_deref(), Some("r1"));
        assert!((dependency.start_ms - 100.0).abs() < 0.001);
        assert_eq!(dependency.detail.as_deref(), Some("https://x.blob.core.windows.net/c?sv=1&sig=***&se=2"));
        assert_eq!(exception.id, "i3");
        assert_eq!(exception.name, "System.TimeoutException");
        assert_eq!(exception.success, Some(false));
        assert_eq!(log.kind, AzSpanKind::Trace);
        assert_eq!(log.name, "Order failed");
        assert_eq!(log.success, None);
    }

    #[test]
    fn turns_a_query_answer_into_text_cells() {
        let t = table(&["a", "b", "c"], json!([["x", 1.5, null], [true, {"k": 1}, "y"]]));
        let out = t.into_table();
        assert_eq!(out.columns[0], AzColumn { name: "a".into(), type_: "string".into() });
        assert_eq!(out.rows, [vec!["x", "1.5", ""], vec!["true", "{\"k\":1}", "y"]]);
        assert_eq!(KqlTable::parse(&json!({})), KqlTable::default());
    }

    #[test]
    fn checks_operation_ids() {
        assert!(is_operation_id("4bf92f3577b34da6a3ce929d0e0e4736"));
        assert!(is_operation_id("|abc.1."));
        assert!(!is_operation_id("x\" | take 1"));
        assert!(!is_operation_id(""));
    }

    #[test]
    fn redacts_credentials_in_urls() {
        assert_eq!(
            redact_url_secrets("GET https://f.net/api/x?code=k1&name=a"),
            "GET https://f.net/api/x?code=***&name=a"
        );
        assert_eq!(redact_url_secrets("no query here"), "no query here");
        assert_eq!(redact_url_secrets("https://a/b?Token=t#frag"), "https://a/b?Token=***#frag");
    }
}
