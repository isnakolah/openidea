//! Pipeline runs (builds), their timelines and logs, and the approvals they wait for. Reads only:
//! an approval is given through `az` in the IDE terminal, where the person sees the command first.

use crate::client::{AdoClient, decode};
use crate::model::{
    AdoApproval, AdoRecordKind, AdoRecordState, AdoRun, AdoRunResult, AdoRunStatus, AdoTimelineRecord, branch_name,
    wire,
};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeResult};

/// The most runs one request asks for.
pub const MAX_RUNS: u32 = 200;

/// The lines of a log that are kept, from its end.
pub const MAX_LOG_LINES: usize = 20_000;

/// The api-version of approvals, still a preview resource.
const APPROVALS_API_VERSION: &str = "7.1-preview.1";

/// The runs whose timelines are read to name the stage an approval holds.
const MAX_APPROVAL_RUNS: usize = 10;

/// The issues kept of one timeline record.
const MAX_ISSUES: usize = 50;

/// The newest runs of `project`, the latest queued first; only those of `branch` and of pipeline
/// `definition` when given.
pub async fn runs(
    client: &AdoClient,
    project: &str,
    top: u32,
    branch: Option<&str>,
    definition: Option<u32>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoRun>> {
    let mut query = vec![("$top", top.clamp(1, MAX_RUNS).to_string())];
    if let Some(b) = branch.map(str::trim).filter(|b| !b.is_empty()) {
        query.push(("branchName", branch_ref(b)));
    }
    if let Some(d) = definition {
        query.push(("definitions", d.to_string()));
    }
    query.push(("queryOrder", "queueTimeDescending".to_owned()));
    let (list, _): (wire::List<wire::Build>, _) =
        client.get(&[project, "_apis", "build", "builds"], &query, cancel).await?;
    Ok(parse_runs(list))
}

pub fn parse_runs(list: wire::List<wire::Build>) -> Vec<AdoRun> {
    list.value.into_iter().map(run_of).collect()
}

/// `main` as the ref the builds API filters on; a full ref as it is.
fn branch_ref(branch: &str) -> String {
    if branch.starts_with("refs/") { branch.to_owned() } else { format!("refs/heads/{branch}") }
}

fn run_of(w: wire::Build) -> AdoRun {
    let definition = w.definition.unwrap_or_default();
    AdoRun {
        id: w.id,
        number: w.build_number,
        definition_id: definition.id,
        definition_name: definition.name,
        status: run_status(&w.status),
        result: run_result(w.result.as_deref()),
        pr_id: pr_number(&w.trigger_info, &w.source_branch),
        source_branch: branch_name(&w.source_branch),
        source_version: w.source_version,
        reason: w.reason,
        queued_at: w.queue_time.unwrap_or_default(),
        started_at: w.start_time.filter(|t| !t.is_empty()),
        finished_at: w.finish_time.filter(|t| !t.is_empty()),
        requested_for: w.requested_for.map(|r| r.display_name).unwrap_or_default(),
    }
}

/// The pull request a run validates: `triggerInfo["pr.number"]`, else a `refs/pull/{n}/merge` branch.
fn pr_number(trigger_info: &serde_json::Value, source_branch: &str) -> Option<u32> {
    trigger_info
        .get("pr.number")
        .and_then(number)
        .or_else(|| source_branch.strip_prefix("refs/pull/")?.split('/').next()?.parse().ok())
}

/// A number that Azure DevOps may send as text.
fn number(v: &serde_json::Value) -> Option<u32> {
    match v {
        serde_json::Value::String(s) => s.trim().parse().ok(),
        other => other.as_u64().and_then(|n| u32::try_from(n).ok()),
    }
}

fn run_status(s: &str) -> AdoRunStatus {
    match s.to_ascii_lowercase().as_str() {
        "notstarted" => AdoRunStatus::NotStarted,
        "inprogress" => AdoRunStatus::InProgress,
        "completed" => AdoRunStatus::Completed,
        "cancelling" => AdoRunStatus::Cancelling,
        "postponed" => AdoRunStatus::Postponed,
        _ => AdoRunStatus::None,
    }
}

/// A build's result, or a timeline record's, which can also be `succeededWithIssues`, `skipped`
/// or `abandoned`.
fn run_result(s: Option<&str>) -> Option<AdoRunResult> {
    let s = s.map(str::trim).filter(|s| !s.is_empty())?;
    Some(match s.to_ascii_lowercase().as_str() {
        "succeeded" => AdoRunResult::Succeeded,
        "partiallysucceeded" | "succeededwithissues" => AdoRunResult::PartiallySucceeded,
        "failed" => AdoRunResult::Failed,
        "canceled" | "abandoned" => AdoRunResult::Canceled,
        _ => AdoRunResult::None,
    })
}

/// The stages, jobs, tasks and checkpoints of run `run_id`, in the order Azure DevOps sends them;
/// none before the run has started.
pub async fn timeline(
    client: &AdoClient,
    project: &str,
    run_id: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<AdoTimelineRecord>> {
    let id = run_id.to_string();
    let body = client.get_text(&[project, "_apis", "build", "builds", &id, "timeline"], &[], cancel).await?;
    parse_timeline(&body)
}

/// A timeline's records; an empty answer or `null` has none.
pub fn parse_timeline(body: &str) -> IdeResult<Vec<AdoTimelineRecord>> {
    if body.trim().is_empty() {
        return Ok(Vec::new());
    }
    let timeline: Option<wire::Timeline> = decode(body)?;
    Ok(timeline.and_then(|t| t.records).unwrap_or_default().into_iter().map(record_of).collect())
}

pub fn record_kind(kind: &str) -> AdoRecordKind {
    match kind.to_ascii_lowercase().as_str() {
        "stage" => AdoRecordKind::Stage,
        "phase" => AdoRecordKind::Phase,
        "job" => AdoRecordKind::Job,
        "task" => AdoRecordKind::Task,
        k if k == "checkpoint" || k.starts_with("checkpoint.") => AdoRecordKind::Checkpoint,
        _ => AdoRecordKind::Other,
    }
}

fn record_state(s: Option<&str>) -> AdoRecordState {
    match s.unwrap_or_default().to_ascii_lowercase().as_str() {
        "inprogress" => AdoRecordState::InProgress,
        "completed" => AdoRecordState::Completed,
        _ => AdoRecordState::Pending,
    }
}

fn record_of(w: wire::TimelineRecord) -> AdoTimelineRecord {
    let issues = w
        .issues
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| i.message.map(|m| m.trim().to_owned()).filter(|m| !m.is_empty()))
        .take(MAX_ISSUES)
        .collect();
    AdoTimelineRecord {
        kind: record_kind(&w.kind),
        id: w.id,
        parent_id: w.parent_id.filter(|p| !p.is_empty()),
        name: w.name.unwrap_or_default(),
        identifier: w.identifier.filter(|i| !i.is_empty()),
        state: record_state(w.state.as_deref()),
        result: run_result(w.result.as_deref()),
        started_at: w.start_time.filter(|t| !t.is_empty()),
        finished_at: w.finish_time.filter(|t| !t.is_empty()),
        log_id: w.log.map(|l| l.id).filter(|id| *id > 0),
        order: w.order,
        error_count: w.error_count.unwrap_or(0),
        warning_count: w.warning_count.unwrap_or(0),
        issues,
    }
}

/// The last [`MAX_LOG_LINES`] lines of log `log_id` of run `run_id`.
pub async fn run_log(
    client: &AdoClient,
    project: &str,
    run_id: u32,
    log_id: u32,
    cancel: &CancellationToken,
) -> IdeResult<Vec<String>> {
    let (run, log) = (run_id.to_string(), log_id.to_string());
    let body = client.get_text(&[project, "_apis", "build", "builds", &run, "logs", &log], &[], cancel).await?;
    Ok(parse_log(&body))
}

/// A log's lines: a JSON list when Azure DevOps answers JSON, else the text's lines.
pub fn parse_log(body: &str) -> Vec<String> {
    let lines = match serde_json::from_str::<wire::List<String>>(body) {
        Ok(list) => list.value,
        Err(_) => body.trim_start_matches('\u{feff}').lines().map(str::to_owned).collect(),
    };
    tail(lines, MAX_LOG_LINES)
}

fn tail(mut lines: Vec<String>, keep: usize) -> Vec<String> {
    if lines.len() > keep {
        let cut = lines.len() - keep;
        lines.drain(..cut);
    }
    lines
}

/// The approvals in `project` that wait for somebody, oldest first, with the stage each holds.
pub async fn approvals(client: &AdoClient, project: &str, cancel: &CancellationToken) -> IdeResult<Vec<AdoApproval>> {
    let query = vec![("state", "pending".to_owned()), ("$expand", "steps".to_owned())];
    let list: wire::List<wire::Approval> = client
        .get_version(&[project, "_apis", "pipelines", "approvals"], &query, APPROVALS_API_VERSION, cancel)
        .await?;
    let mut found = parse_approvals(list);
    let mut run_ids: Vec<u32> = found.iter().filter_map(|a| a.run_id).collect();
    run_ids.sort_unstable_by_key(|r| std::cmp::Reverse(*r));
    run_ids.dedup();
    for run in run_ids.into_iter().take(MAX_APPROVAL_RUNS) {
        let records = match timeline(client, project, run, cancel).await {
            Ok(records) => records,
            Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
            Err(e) => {
                tracing::info!("azure devops: timeline of run {run}: {}", e.message);
                continue;
            }
        };
        for approval in found.iter_mut().filter(|a| a.run_id == Some(run)) {
            approval.stage_name = stage_of(&records, &approval.id);
        }
    }
    Ok(found)
}

/// The pending approvals, oldest first, without their stages.
pub fn parse_approvals(list: wire::List<wire::Approval>) -> Vec<AdoApproval> {
    let mut out: Vec<AdoApproval> = list.value.into_iter().filter_map(approval_of).collect();
    out.sort_by(|a, b| a.created_on.cmp(&b.created_on));
    out
}

fn approval_of(w: wire::Approval) -> Option<AdoApproval> {
    let status = w.status.unwrap_or_default();
    // Also when the server does not filter on `state`.
    if !status.is_empty() && !status.eq_ignore_ascii_case("pending") {
        return None;
    }
    let mut approvers: Vec<String> = Vec::new();
    for step in w.steps.unwrap_or_default() {
        let name = step.assigned_approver.map(|a| a.display_name).unwrap_or_default();
        if !name.is_empty() && !approvers.contains(&name) {
            approvers.push(name);
        }
    }
    let pipeline = w.pipeline.unwrap_or_default();
    Some(AdoApproval {
        id: w.id,
        status: if status.is_empty() { "pending".to_owned() } else { status },
        pipeline_name: pipeline.name.filter(|n| !n.is_empty()),
        run_id: pipeline.owner.and_then(|o| number(&o.id)),
        stage_name: None,
        created_on: w.created_on.unwrap_or_default(),
        instructions: w.instructions.map(|i| i.trim().to_owned()).filter(|i| !i.is_empty()),
        min_required_approvers: w.min_required_approvers.unwrap_or(1),
        approvers,
    })
}

/// The name of the stage that timeline record `id` is in. An approval's id is the id of its
/// `Checkpoint.Approval` record.
pub fn stage_of(records: &[AdoTimelineRecord], id: &str) -> Option<String> {
    let mut at = find(records, id)?;
    for _ in 0..records.len() {
        if at.kind == AdoRecordKind::Stage {
            return Some(at.name.clone()).filter(|n| !n.is_empty());
        }
        at = find(records, at.parent_id.as_deref()?)?;
    }
    None
}

fn find<'a>(records: &'a [AdoTimelineRecord], id: &str) -> Option<&'a AdoTimelineRecord> {
    records.iter().find(|r| r.id.eq_ignore_ascii_case(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn runs_of(value: serde_json::Value) -> Vec<AdoRun> {
        parse_runs(serde_json::from_value(json!({ "count": 1, "value": value })).unwrap())
    }

    #[test]
    fn a_run_is_read_with_its_pull_request() {
        let found = runs_of(json!([
            {
                "id": 51938,
                "buildNumber": "20261224.3",
                "definition": { "id": 12, "name": "orders-ci" },
                "status": "completed",
                "result": "partiallySucceeded",
                "sourceBranch": "refs/pull/8841/merge",
                "sourceVersion": "a1b2c3d",
                "reason": "pullRequest",
                "queueTime": "2026-12-24T10:00:00Z",
                "startTime": "2026-12-24T10:00:05Z",
                "finishTime": "2026-12-24T10:12:00Z",
                "requestedFor": { "id": "u1", "displayName": "Noor Bakr", "uniqueName": "noor@example.org" },
                "triggerInfo": { "pr.number": "8841", "pr.isFork": "False" }
            },
            { "id": 51937, "status": "inProgress", "sourceBranch": "refs/pull/77/merge" },
            { "id": 51936, "status": "notStarted", "sourceBranch": "refs/heads/main", "triggerInfo": {} },
            { "id": 51935, "status": "all", "result": "", "sourceBranch": "refs/heads/fix/ORD-1-x" },
        ]));
        let first = &found[0];
        assert_eq!((first.id, first.number.as_str()), (51938, "20261224.3"));
        assert_eq!((first.definition_id, first.definition_name.as_str()), (12, "orders-ci"));
        assert_eq!(first.status, AdoRunStatus::Completed);
        assert_eq!(first.result, Some(AdoRunResult::PartiallySucceeded));
        assert_eq!(first.pr_id, Some(8841));
        assert_eq!(first.source_branch, "refs/pull/8841/merge");
        assert_eq!(first.requested_for, "Noor Bakr");
        assert_eq!(first.started_at.as_deref(), Some("2026-12-24T10:00:05Z"));

        assert_eq!(found[1].pr_id, Some(77));
        assert_eq!((found[1].status, found[1].result), (AdoRunStatus::InProgress, None));
        assert_eq!(found[1].definition_id, 0);
        assert_eq!(found[1].finished_at, None);

        assert_eq!(found[2].pr_id, None);
        assert_eq!(found[2].source_branch, "main");
        assert_eq!(found[2].status, AdoRunStatus::NotStarted);

        assert_eq!((found[3].status, found[3].result), (AdoRunStatus::None, None));
        assert_eq!(found[3].source_branch, "fix/ORD-1-x");
    }

    #[test]
    fn a_pull_request_number_can_be_a_number() {
        assert_eq!(pr_number(&json!({ "pr.number": 12 }), "refs/heads/main"), Some(12));
        assert_eq!(pr_number(&json!({ "pr.number": "x" }), "refs/pull/5/merge"), Some(5));
        assert_eq!(pr_number(&serde_json::Value::Null, "refs/heads/main"), None);
    }

    #[test]
    fn a_branch_filter_is_a_full_ref() {
        assert_eq!(branch_ref("main"), "refs/heads/main");
        assert_eq!(branch_ref("refs/pull/7/merge"), "refs/pull/7/merge");
    }

    #[test]
    fn records_of_every_kind_are_read() {
        let body = json!({
            "id": "t1",
            "records": [
                { "id": "s1", "parentId": null, "type": "Stage", "name": "Deploy prod", "identifier": "DeployProd",
                  "state": "pending", "result": null, "order": 3, "errorCount": 0, "warningCount": 0 },
                { "id": "c1", "parentId": "s1", "type": "Checkpoint", "name": "Checkpoint", "state": "inProgress" },
                { "id": "A1", "parentId": "c1", "type": "Checkpoint.Approval", "name": "Approval", "state": "inProgress" },
                { "id": "p1", "parentId": "s0", "type": "Phase", "name": "Test", "state": "completed", "result": "succeededWithIssues" },
                { "id": "j1", "parentId": "p1", "type": "Job", "name": "Test", "state": "completed", "result": "failed",
                  "log": { "id": 7, "type": "Container" }, "errorCount": 2, "warningCount": 1,
                  "issues": [
                      { "type": "error", "message": "3 tests failed " },
                      { "type": "warning", "message": "" },
                      { "type": "warning" },
                  ] },
                { "id": "k1", "parentId": "j1", "type": "Task", "name": "Lint", "state": "completed", "result": "skipped",
                  "startTime": "2026-12-24T10:00:00Z", "finishTime": "2026-12-24T10:00:01Z" },
                { "id": "x1", "parentId": "j1", "type": "Something", "state": "completed", "result": "abandoned" },
            ]
        });
        let records = parse_timeline(&body.to_string()).unwrap();
        let kinds: Vec<_> = records.iter().map(|r| r.kind).collect();
        assert_eq!(
            kinds,
            [
                AdoRecordKind::Stage,
                AdoRecordKind::Checkpoint,
                AdoRecordKind::Checkpoint,
                AdoRecordKind::Phase,
                AdoRecordKind::Job,
                AdoRecordKind::Task,
                AdoRecordKind::Other,
            ]
        );
        let stage = &records[0];
        assert_eq!((stage.parent_id.as_deref(), stage.identifier.as_deref()), (None, Some("DeployProd")));
        assert_eq!((stage.state, stage.result, stage.order), (AdoRecordState::Pending, None, Some(3)));
        assert_eq!(records[1].state, AdoRecordState::InProgress);
        assert_eq!(records[3].result, Some(AdoRunResult::PartiallySucceeded));
        let job = &records[4];
        assert_eq!((job.log_id, job.error_count, job.warning_count), (Some(7), 2, 1));
        assert_eq!(job.result, Some(AdoRunResult::Failed));
        assert_eq!(job.issues, ["3 tests failed"]);
        let task = &records[5];
        assert_eq!((task.result, task.log_id), (Some(AdoRunResult::None), None));
        assert_eq!(task.finished_at.as_deref(), Some("2026-12-24T10:00:01Z"));
        assert_eq!(records[6].result, Some(AdoRunResult::Canceled));
        assert_eq!(records[6].name, "");

        assert_eq!(stage_of(&records, "a1").as_deref(), Some("Deploy prod"));
        assert_eq!(stage_of(&records, "k1"), None);
        assert_eq!(stage_of(&records, "nope"), None);
    }

    #[test]
    fn a_run_that_has_not_started_has_no_records() {
        for body in ["", "  ", "null", r#"{"records":null}"#, r#"{"id":"t1"}"#] {
            assert!(parse_timeline(body).unwrap().is_empty(), "{body:?}");
        }
        assert_eq!(parse_timeline("<html>").unwrap_err().kind, ErrorKind::Protocol);
    }

    #[test]
    fn checkpoint_types_are_checkpoints() {
        assert_eq!(record_kind("Checkpoint.TaskCheck"), AdoRecordKind::Checkpoint);
        assert_eq!(record_kind("Checkpoint.ExtendsCheck"), AdoRecordKind::Checkpoint);
        assert_eq!(record_kind("CheckpointLike"), AdoRecordKind::Other);
    }

    #[test]
    fn log_lines_come_from_json_or_text() {
        let json_log = json!({ "count": 2, "value": ["##[section]Starting: Build", "done"] }).to_string();
        assert_eq!(parse_log(&json_log), ["##[section]Starting: Build", "done"]);
        let text = "\u{feff}2026-12-24T10:00:00Z one\r\n2026-12-24T10:00:01Z two\n";
        assert_eq!(parse_log(text), ["2026-12-24T10:00:00Z one", "2026-12-24T10:00:01Z two"]);
        assert!(parse_log("").is_empty());
    }

    #[test]
    fn a_long_log_keeps_its_end() {
        let lines: Vec<String> = (0..10).map(|i| i.to_string()).collect();
        assert_eq!(tail(lines.clone(), 3), ["7", "8", "9"]);
        assert_eq!(tail(lines, 10).len(), 10);
        let long = (0..MAX_LOG_LINES + 5).map(|i| i.to_string()).collect::<Vec<_>>().join("\n");
        let kept = parse_log(&long);
        assert_eq!(kept.len(), MAX_LOG_LINES);
        assert_eq!(kept.first().map(String::as_str), Some("5"));
    }

    #[test]
    fn approvals_name_their_run_and_whom_they_ask() {
        let list = json!({
            "count": 3,
            "value": [
                {
                    "id": "a2",
                    "status": "pending",
                    "createdOn": "2026-12-24T10:30:00Z",
                    "instructions": "  Promote 2026.12.24 to prod  ",
                    "minRequiredApprovers": 1,
                    "pipeline": { "id": "12", "name": "orders-cd", "owner": { "id": 51938, "name": "20261224.3" } },
                    "steps": [
                        { "assignedApprover": { "id": "u1", "displayName": "Noor Bakr" }, "status": "pending" },
                        { "assignedApprover": { "id": "g1", "displayName": "[shop]\\Release Approvers" } },
                        { "assignedApprover": { "id": "u1", "displayName": "Noor Bakr" } },
                    ]
                },
                { "id": "a1", "createdOn": "2026-12-24T09:00:00Z", "pipeline": { "owner": { "id": "51900" } } },
                { "id": "a0", "status": "approved", "createdOn": "2026-12-23T09:00:00Z" },
            ]
        });
        let found = parse_approvals(serde_json::from_value(list).unwrap());
        let ids: Vec<_> = found.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["a1", "a2"]);
        let a1 = &found[0];
        assert_eq!((a1.status.as_str(), a1.run_id, a1.min_required_approvers), ("pending", Some(51900), 1));
        assert_eq!((a1.pipeline_name.as_deref(), a1.instructions.as_deref()), (None, None));
        assert!(a1.approvers.is_empty());
        let a2 = &found[1];
        assert_eq!(a2.pipeline_name.as_deref(), Some("orders-cd"));
        assert_eq!(a2.run_id, Some(51938));
        assert_eq!(a2.instructions.as_deref(), Some("Promote 2026.12.24 to prod"));
        assert_eq!(a2.approvers, ["Noor Bakr", "[shop]\\Release Approvers"]);
        assert_eq!(a2.stage_name, None);
    }
}
