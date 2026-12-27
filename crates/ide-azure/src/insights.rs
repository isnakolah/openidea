//! An environment can hold more than one Application Insights component (one per app, or one for
//! the front end and one for the services). Reads about the environment ask every component and
//! merge the answers; reads about one app find their rows in whichever component has them.

use crate::client::{AzClient, all};
use crate::config::{AzureConfig, AzureEnvironment};
use crate::model::{AzFailure, AzResourceKind, AzTable, AzTrace};
use crate::monitor::{self, KqlTable};
use crate::resources;
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::Timestamp;

/// The most rows a merged table keeps, as one query does.
const MAX_ROWS: usize = 10_000;
/// The most failures a merged list keeps.
const MAX_FAILURES: usize = 50;

/// The ARM ids of `env`'s Application Insights components; fails when it has none.
pub async fn components(
    client: &AzClient,
    config: &AzureConfig,
    env: &AzureEnvironment,
    cancel: &CancellationToken,
) -> IdeResult<Vec<String>> {
    let found: Vec<String> = resources::of_kind(client, config, env, AzResourceKind::AppInsights, cancel)
        .await?
        .into_iter()
        .map(|r| r.id)
        .collect();
    if found.is_empty() {
        return Err(IdeError::not_found(format!("{} has no Application Insights", env.title())));
    }
    Ok(found)
}

/// Runs `kql` on every component; fails only when every component failed.
pub async fn query_all(
    client: &AzClient,
    components: &[String],
    kql: &str,
    minutes: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<KqlTable>> {
    let reads = components
        .iter()
        .map(|c| {
            let (client, component, kql, cancel) = (client.clone(), c.clone(), kql.to_owned(), cancel.clone());
            async move { monitor::query(&client, &component, &kql, minutes, &cancel).await.map(|t| vec![t]) }
        })
        .collect();
    crate::client::gather("Application Insights", all(reads).await)
}

/// One table out of the same query's answers: rows of tables with the same columns follow each
/// other; a table with other columns is left out unless it is the only one with rows.
pub fn merge_tables(tables: Vec<AzTable>) -> AzTable {
    let mut tables = tables.into_iter();
    let Some(mut out) = tables.next() else { return AzTable { columns: Vec::new(), rows: Vec::new() } };
    for t in tables {
        if t.columns == out.columns {
            out.rows.extend(t.rows);
        } else if out.rows.is_empty() && !t.rows.is_empty() {
            out = t;
        }
    }
    out.rows.truncate(MAX_ROWS);
    out
}

/// Failures of every component, the most frequent first.
pub fn merge_failures(lists: Vec<Vec<AzFailure>>) -> Vec<AzFailure> {
    let mut out: Vec<AzFailure> = lists.into_iter().flatten().collect();
    out.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| b.last_at.cmp(&a.last_at)));
    out.truncate(MAX_FAILURES);
    out
}

/// One operation's spans from every component that saw part of it, in time order, timed from
/// the first of them.
pub fn merge_traces(operation_id: &str, traces: Vec<AzTrace>) -> AzTrace {
    let mut spans: Vec<_> = traces.into_iter().flat_map(|t| t.spans).collect();
    let at = |s: &str| s.parse::<Timestamp>().ok();
    spans.sort_by(|a, b| match (at(&a.timestamp), at(&b.timestamp)) {
        (Some(x), Some(y)) => x.cmp(&y),
        _ => a.timestamp.cmp(&b.timestamp),
    });
    let first = spans.iter().find_map(|s| at(&s.timestamp));
    if let Some(first) = first {
        for s in &mut spans {
            if let Some(t) = at(&s.timestamp) {
                s.start_ms = t.duration_since(first).as_secs_f64() * 1000.0;
            }
        }
    }
    AzTrace {
        operation_id: operation_id.to_owned(),
        started_at: first.map(|t| t.to_string()).unwrap_or_else(crate::now_rfc3339),
        spans,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{AzColumn, AzSpan, AzSpanKind};

    fn col(name: &str) -> AzColumn {
        AzColumn { name: name.into(), type_: "string".into() }
    }

    #[test]
    fn merges_tables_of_the_same_query() {
        let a = AzTable { columns: vec![col("x")], rows: vec![vec!["1".into()]] };
        let b = AzTable { columns: vec![col("x")], rows: vec![vec!["2".into()]] };
        let other = AzTable { columns: vec![col("y")], rows: vec![vec!["3".into()]] };
        let merged = merge_tables(vec![a, b, other.clone()]);
        assert_eq!(merged.rows, [vec!["1"], vec!["2"]]);
        let empty = AzTable { columns: vec![col("x")], rows: vec![] };
        assert_eq!(merge_tables(vec![empty, other.clone()]), other);
        assert!(merge_tables(Vec::new()).columns.is_empty());
    }

    fn failure(op: &str, n: u64) -> AzFailure {
        AzFailure {
            operation_name: op.into(),
            result_code: "500".into(),
            role: "api".into(),
            count: n,
            last_at: String::new(),
            sample_operation_id: String::new(),
            problem: None,
            problem_count: 0,
        }
    }

    #[test]
    fn merges_failures_by_count() {
        let merged = merge_failures(vec![vec![failure("a", 2)], vec![failure("b", 9), failure("c", 1)]]);
        assert_eq!(merged.iter().map(|f| f.operation_name.as_str()).collect::<Vec<_>>(), ["b", "a", "c"]);
    }

    fn span(id: &str, at: &str) -> AzSpan {
        AzSpan {
            id: id.into(),
            parent_id: None,
            kind: AzSpanKind::Request,
            name: id.into(),
            role: String::new(),
            target: None,
            start_ms: 0.0,
            duration_ms: 1.0,
            success: Some(true),
            result_code: None,
            detail: None,
            timestamp: at.into(),
        }
    }

    #[test]
    fn merges_the_parts_of_a_trace() {
        let bff = AzTrace {
            operation_id: "op".into(),
            started_at: String::new(),
            spans: vec![span("bff", "2026-12-26T10:00:00Z")],
        };
        let api = AzTrace {
            operation_id: "op".into(),
            started_at: String::new(),
            spans: vec![span("api", "2026-12-26T10:00:00.250Z")],
        };
        let merged = merge_traces("op", vec![api, bff]);
        assert_eq!(merged.started_at, "2026-12-26T10:00:00Z");
        assert_eq!(merged.spans[0].id, "bff");
        assert!((merged.spans[1].start_ms - 250.0).abs() < 0.001);
    }
}
