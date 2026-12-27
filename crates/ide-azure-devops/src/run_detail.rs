//! More of a pipeline run than `pipelines` reads: a log by line ranges (the tail first, earlier
//! pages on demand), and the earlier attempts of stages and jobs that were run again.

use crate::client::AdoClient;
use crate::model::{AdoRecordKind, AdoTimelineRecord};
use crate::pipelines::{parse_log, parse_timeline};
use ide_core::{CancellationToken, IdeResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

/// The most lines one page holds.
pub const MAX_PAGE_LINES: u32 = 5_000;
/// The earlier timelines read for one run.
const MAX_ATTEMPT_TIMELINES: usize = 8;

/// Some lines of a log.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoLogPage {
    /// The number of the first line, from 1.
    pub first_line: u32,
    pub lines: Vec<String>,
    /// How many lines the log has; when `counted` is false, only what was read.
    pub total_lines: u32,
    /// Azure DevOps said how long the log is (it does not while a step still writes it).
    pub counted: bool,
}

/// An earlier attempt of a stage or job that was run again.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdoAttempt {
    /// The record of the latest attempt, in the run's timeline.
    pub record_id: String,
    pub kind: AdoRecordKind,
    pub name: String,
    /// The latest attempt's number.
    pub current: u32,
    /// This earlier attempt's number.
    pub attempt: u32,
    pub timeline_id: String,
    /// The earlier attempt's record first, then everything under it; empty when its timeline could
    /// not be read.
    pub records: Vec<AdoTimelineRecord>,
}

/// The lines to read: `[start, end]` from 1, at most `page` of them; the tail without a start.
/// `None` for an empty log.
pub fn page_range(total: u32, start: Option<u32>, end: Option<u32>, page: u32) -> Option<(u32, u32)> {
    if total == 0 {
        return None;
    }
    let page = page.clamp(1, MAX_PAGE_LINES);
    let Some(start) = start else { return Some((total.saturating_sub(page) + 1, total)) };
    let start = start.clamp(1, total);
    let end = end.unwrap_or(start.saturating_add(page - 1)).clamp(start, total);
    Some((start, end.min(start + page - 1)))
}

/// The line count of log `log_id` in a run's list of logs.
pub fn line_count(logs: &Value, log_id: u32) -> Option<u32> {
    logs.get("value")?
        .as_array()?
        .iter()
        .find(|l| l.get("id").and_then(Value::as_u64) == Some(u64::from(log_id)))?
        .get("lineCount")
        .and_then(Value::as_u64)
        .map(|n| u32::try_from(n).unwrap_or(u32::MAX))
}

/// Lines `start..=end` of log `log_id` of run `run_id` (from 1), the last `page` without a
/// start.
#[allow(clippy::too_many_arguments)]
pub async fn log_page(
    client: &AdoClient,
    project: &str,
    run_id: u32,
    log_id: u32,
    start: Option<u32>,
    end: Option<u32>,
    page: u32,
    cancel: &CancellationToken,
) -> IdeResult<AdoLogPage> {
    let (run, log) = (run_id.to_string(), log_id.to_string());
    let (logs, _): (Value, _) = client.get(&[project, "_apis", "build", "builds", &run, "logs"], &[], cancel).await?;
    let Some(total) = line_count(&logs, log_id) else {
        // A log still being written is not counted yet: read what there is.
        let body = client.get_text(&[project, "_apis", "build", "builds", &run, "logs", &log], &[], cancel).await?;
        return Ok(uncounted_page(parse_log(&body), start, page));
    };
    let Some((from, to)) = page_range(total, start, end, page) else {
        return Ok(AdoLogPage { first_line: 1, lines: Vec::new(), total_lines: 0, counted: true });
    };
    let query = [("startLine", from.to_string()), ("endLine", to.to_string())];
    let body = client.get_text(&[project, "_apis", "build", "builds", &run, "logs", &log], &query, cancel).await?;
    let lines = parse_log(&body);
    Ok(AdoLogPage {
        first_line: from,
        total_lines: total.max(from.saturating_sub(1) + lines.len() as u32),
        lines,
        counted: true,
    })
}

/// A page cut from a whole log that Azure DevOps did not count.
pub fn uncounted_page(all: Vec<String>, start: Option<u32>, page: u32) -> AdoLogPage {
    let total = all.len() as u32;
    match page_range(total, start, None, page) {
        None => AdoLogPage { first_line: 1, lines: Vec::new(), total_lines: 0, counted: false },
        Some((from, to)) => AdoLogPage {
            first_line: from,
            lines: all[(from - 1) as usize..to as usize].to_vec(),
            total_lines: total,
            counted: false,
        },
    }
}

/// A retried record of a timeline: its id, kind, name, attempt, and its earlier attempts as
/// `(attempt, timeline id, record id)`.
pub type Retried = (String, AdoRecordKind, String, u32, Vec<(u32, String, String)>);

/// The stages and jobs of a timeline that have earlier attempts.
pub fn retried(body: &Value) -> Vec<Retried> {
    let Some(records) = body.get("records").and_then(Value::as_array) else { return Vec::new() };
    let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).unwrap_or_default().to_owned();
    records
        .iter()
        .filter_map(|r| {
            let kind = crate::pipelines::record_kind(&text(r, "type"));
            if !matches!(kind, AdoRecordKind::Stage | AdoRecordKind::Phase | AdoRecordKind::Job) {
                return None;
            }
            let earlier: Vec<(u32, String, String)> = r
                .get("previousAttempts")
                .and_then(Value::as_array)?
                .iter()
                .filter_map(|p| {
                    let attempt = u32::try_from(p.get("attempt")?.as_u64()?).ok()?;
                    let timeline = text(p, "timelineId");
                    let record = text(p, "recordId");
                    (!timeline.is_empty() && !record.is_empty()).then_some((attempt, timeline, record))
                })
                .collect();
            if earlier.is_empty() {
                return None;
            }
            let current = r.get("attempt").and_then(Value::as_u64).and_then(|a| u32::try_from(a).ok()).unwrap_or(1);
            Some((text(r, "id"), kind, text(r, "name"), current, earlier))
        })
        .collect()
}

/// Record `root` of `records` and everything under it, the root first.
pub fn subtree(records: &[AdoTimelineRecord], root: &str) -> Vec<AdoTimelineRecord> {
    let Some(first) = records.iter().find(|r| r.id.eq_ignore_ascii_case(root)) else { return Vec::new() };
    let mut out = vec![first.clone()];
    let mut i = 0;
    while i < out.len() {
        let id = out[i].id.clone();
        out.extend(
            records.iter().filter(|r| r.parent_id.as_deref().is_some_and(|p| p.eq_ignore_ascii_case(&id))).cloned(),
        );
        i += 1;
        if out.len() > records.len() {
            break;
        }
    }
    out
}

/// The earlier attempts of the run's retried stages and jobs, newest attempt first per record.
pub async fn attempts(
    client: &AdoClient,
    project: &str,
    run_id: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoAttempt>> {
    let run = run_id.to_string();
    let body = client.get_text(&[project, "_apis", "build", "builds", &run, "timeline"], &[], cancel).await?;
    if body.trim().is_empty() {
        return Ok(Vec::new());
    }
    let timeline: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
    let found = retried(&timeline);
    let mut timeline_ids: Vec<String> = Vec::new();
    for (_, _, _, _, earlier) in &found {
        for (_, t, _) in earlier {
            if !timeline_ids.iter().any(|x| x.eq_ignore_ascii_case(t)) {
                timeline_ids.push(t.clone());
            }
        }
    }
    let mut timelines: Vec<(String, Vec<AdoTimelineRecord>)> = Vec::new();
    for t in timeline_ids.into_iter().take(MAX_ATTEMPT_TIMELINES) {
        match client.get_text(&[project, "_apis", "build", "builds", &run, "timeline", &t], &[], cancel).await {
            Ok(text) => timelines.push((t, parse_timeline(&text).unwrap_or_default())),
            Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled => return Err(e),
            Err(e) => tracing::info!("azure devops: timeline {t} of run {run_id}: {}", e.message),
        }
    }
    let mut out = Vec::new();
    for (record_id, kind, name, current, mut earlier) in found {
        earlier.sort_by_key(|e| std::cmp::Reverse(e.0));
        for (attempt, timeline_id, earlier_id) in earlier {
            let records = timelines
                .iter()
                .find(|(t, _)| t.eq_ignore_ascii_case(&timeline_id))
                .map(|(_, records)| subtree(records, &earlier_id))
                .unwrap_or_default();
            out.push(AdoAttempt {
                record_id: record_id.clone(),
                kind,
                name: name.clone(),
                current,
                attempt,
                timeline_id,
                records,
            });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn pages_from_the_tail() {
        assert_eq!(page_range(0, None, None, 100), None);
        assert_eq!(page_range(250, None, None, 100), Some((151, 250)));
        assert_eq!(page_range(50, None, None, 100), Some((1, 50)));
        // An earlier page.
        assert_eq!(page_range(250, Some(51), Some(150), 100), Some((51, 150)));
        assert_eq!(page_range(250, Some(1), None, 100), Some((1, 100)));
        // Out of range asks are pulled in.
        assert_eq!(page_range(250, Some(0), Some(10), 100), Some((1, 10)));
        assert_eq!(page_range(250, Some(240), Some(900), 100), Some((240, 250)));
        assert_eq!(page_range(250, Some(10), Some(5), 100), Some((10, 10)));
        // Never more than a page.
        assert_eq!(page_range(100_000, Some(1), Some(99_999), 100_000), Some((1, MAX_PAGE_LINES)));
    }

    #[test]
    fn counts_lines_of_a_log() {
        let logs = json!({"count": 2, "value": [{"id": 3, "lineCount": 812}, {"id": 7, "lineCount": 40}]});
        assert_eq!(line_count(&logs, 7), Some(40));
        assert_eq!(line_count(&logs, 9), None);
        assert_eq!(line_count(&json!({}), 7), None);
    }

    #[test]
    fn cuts_a_page_of_an_uncounted_log() {
        let all: Vec<String> = (1..=10).map(|i| format!("line {i}")).collect();
        let tail = uncounted_page(all.clone(), None, 4);
        assert_eq!((tail.first_line, tail.total_lines, tail.counted), (7, 10, false));
        assert_eq!(tail.lines, ["line 7", "line 8", "line 9", "line 10"]);
        let head = uncounted_page(all, Some(2), 3);
        assert_eq!(head.lines, ["line 2", "line 3", "line 4"]);
        assert!(uncounted_page(Vec::new(), None, 4).lines.is_empty());
    }

    #[test]
    fn finds_retried_stages_and_jobs() {
        let body = json!({"records": [
            {"id": "s1", "type": "Stage", "name": "Deploy nonprod", "attempt": 2,
             "previousAttempts": [{"attempt": 1, "timelineId": "t-old", "recordId": "s1-old"}]},
            {"id": "j1", "type": "Job", "name": "Deploy", "attempt": 1, "previousAttempts": []},
            {"id": "k1", "type": "Task", "name": "Step", "attempt": 2,
             "previousAttempts": [{"attempt": 1, "timelineId": "t-old", "recordId": "k1-old"}]},
            {"id": "s2", "type": "Stage", "name": "Build"}
        ]});
        let found = retried(&body);
        assert_eq!(found.len(), 1);
        let (id, kind, name, current, earlier) = &found[0];
        assert_eq!((id.as_str(), *kind, name.as_str(), *current), ("s1", AdoRecordKind::Stage, "Deploy nonprod", 2));
        assert_eq!(earlier, &[(1, "t-old".to_owned(), "s1-old".to_owned())]);
        assert!(retried(&json!(null)).is_empty());
    }

    #[test]
    fn takes_a_record_and_what_is_under_it() {
        let body = json!({"records": [
            {"id": "s1-old", "type": "Stage", "name": "Deploy", "state": "completed", "result": "failed"},
            {"id": "j1", "parentId": "p1", "type": "Job", "name": "Deploy app"},
            {"id": "p1", "parentId": "S1-OLD", "type": "Phase", "name": "Deploy"},
            {"id": "x", "parentId": "other", "type": "Job", "name": "Elsewhere"}
        ]});
        let records = parse_timeline(&body.to_string()).unwrap();
        let ids: Vec<String> = subtree(&records, "s1-old").into_iter().map(|r| r.id).collect();
        assert_eq!(ids, ["s1-old", "p1", "j1"]);
        assert!(subtree(&records, "nope").is_empty());
    }
}
