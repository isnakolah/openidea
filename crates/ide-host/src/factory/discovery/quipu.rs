//! Shows the board of a project that Quipu runs. Quipu stays in charge: this only reads its
//! Issues from GitHub and never changes a file, an Issue or the Project.

use ide_agent::automation::parse_iso_timestamp_ms;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::setup::{scrub, short};
use ide_factory::{
    BriefLine, Briefing, ColumnState, ExternalMode, ExternalRef, FactoryHost, FactoryKind, FactorySnapshot, Flow,
    FlowState, HoldReason, Source, SourceState, State, TaskCard, TaskHold, TaskPriority, TaskRecord, TaskState,
};
use ide_github::GhApiRequest;
use serde_json::{Value, json};
use std::path::Path;

const CONFIGS: &[&str] =
    &["quipu.yml", "quipu.yaml", ".quipu/config.yaml", ".quipu/config.yml", ".github/quipu/config.yaml"];
/// Pages of 50 open Issues.
const PAGES: usize = 10;
const DONE_SHOWN: usize = 30;

/// What the board needs of Quipu's settings.
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Project {
    pub owner: String,
    pub repository: String,
    pub project: String,
    pub title: String,
}

/// Quipu's settings of the project at `root`; `None` when Quipu doesn't run it.
pub(super) fn find(root: &Path) -> Option<Project> {
    CONFIGS.iter().find_map(|file| parse(&std::fs::read_to_string(root.join(file)).ok()?))
}

/// The few scalars needed of the YAML file: top-level ones and those right under `project:`.
fn parse(text: &str) -> Option<Project> {
    let mut p = Project::default();
    let mut in_project = false;
    for line in text.lines() {
        let indent = line.len() - line.trim_start().len();
        let Some((key, value)) = line.trim().split_once(':') else { continue };
        let value = value.split(" #").next().unwrap_or_default().trim().trim_matches(['"', '\'']);
        match (indent, key) {
            (0, "owner") => p.owner = value.into(),
            (0, "repository") => p.repository = value.rsplit('/').next().unwrap_or(value).into(),
            (2 | 4, "id") if in_project => p.project = value.into(),
            (2 | 4, "title") if in_project => p.title = value.into(),
            _ => {}
        }
        if indent == 0 {
            in_project = key == "project";
        }
    }
    let plain = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    (plain(&p.owner) && plain(&p.repository) && plain(&p.project)).then_some(p)
}

const QUERY: &str = "query($owner:String!,$name:String!,$after:String,$states:[IssueState!],$first:Int!){
repository(owner:$owner,name:$name){issues(first:$first,after:$after,states:$states,orderBy:{field:UPDATED_AT,direction:DESC}){
pageInfo{hasNextPage endCursor}
nodes{number title url updatedAt createdAt closedAt state stateReason
blockedBy(first:20){nodes{number state}}
labels(first:20){nodes{name}}
projectItems(first:20){nodes{project{id} fieldValues(first:30){nodes{
... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2SingleSelectField{name}}}
... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2Field{name}}}}}}}}}}}";

/// Reads the board as it is on GitHub now.
pub(super) fn read(root: &Path, p: &Project, cancel: &CancellationToken) -> IdeResult<Vec<Value>> {
    let ask = |variables: Value| -> IdeResult<Value> {
        let text = ide_github::api(
            root,
            &GhApiRequest {
                method: "POST".into(),
                endpoint: "graphql".into(),
                body: Some(json!({ "query": QUERY, "variables": variables }).to_string()),
                paginate: false,
                host: None,
            },
        )?;
        let answer: Value =
            serde_json::from_str(&text).map_err(|e| IdeError::internal(format!("GitHub's answer: {e}")))?;
        answer.pointer("/data/repository/issues").filter(|i| i.is_object()).cloned().ok_or_else(|| {
            let why =
                answer.pointer("/errors/0/message").and_then(Value::as_str).unwrap_or("the repository can't be read");
            IdeError::unavailable(format!("Quipu's board could not be read from GitHub: {why}"))
        })
    };
    let mut all = Vec::new();
    let mut after = Value::Null;
    for _ in 0..PAGES {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let page =
            ask(json!({ "owner": p.owner, "name": p.repository, "after": after, "states": ["OPEN"], "first": 50 }))?;
        all.extend(page["nodes"].as_array().cloned().unwrap_or_default());
        if page.pointer("/pageInfo/hasNextPage") != Some(&Value::Bool(true)) {
            break;
        }
        after = page.pointer("/pageInfo/endCursor").cloned().unwrap_or(Value::Null);
    }
    let done = ask(
        json!({ "owner": p.owner, "name": p.repository, "after": null, "states": ["CLOSED"], "first": DONE_SHOWN }),
    )?;
    all.extend(done["nodes"].as_array().cloned().unwrap_or_default());
    Ok(all)
}

/// One Issue as a card, in Quipu's own words; `None` for what is not on the board.
fn card(issue: &Value, project: &str) -> Option<TaskCard> {
    let number = u32::try_from(issue["number"].as_u64()?).ok()?;
    let item = issue
        .pointer("/projectItems/nodes")?
        .as_array()?
        .iter()
        .find(|i| i.pointer("/project/id").and_then(Value::as_str) == Some(project))?;
    let field = |name: &str| {
        item.pointer("/fieldValues/nodes")?.as_array()?.iter().find_map(|v| {
            (v.pointer("/field/name")?.as_str()? == name).then(|| v["name"].as_str().or_else(|| v["text"].as_str()))?
        })
    };
    let labels: Vec<&str> = issue
        .pointer("/labels/nodes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|l| l["name"].as_str())
        .collect();
    let status = field("Status").unwrap_or("Backlog");
    if matches!(status, "Archived" | "Cancelled") || labels.contains(&"quipu:digest") {
        return None;
    }
    let blockers: Vec<u32> = issue
        .pointer("/blockedBy/nodes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|b| b["state"] != "CLOSED")
        .filter_map(|b| u32::try_from(b["number"].as_u64()?).ok())
        .collect();
    let holder = field("Lease holder").filter(|h| !h.is_empty());
    let mut pending = None;
    let mut line = String::new();
    let state = if status == "Done" {
        TaskState::Done
    } else if labels.contains(&"quipu:needs-owner") {
        line = "Waits for an owner's approval on GitHub".into();
        TaskState::NeedsYou
    } else {
        match status {
            "Claimed" | "In progress" => {
                line = holder.map(|h| format!("Claimed by {h}")).unwrap_or_default();
                TaskState::Building
            }
            // Never shown as done or passed before Quipu's Writer has recorded it.
            "In review" => {
                pending = Some("Proof not recorded yet".to_owned());
                line = "Pull request open. Its proof has not arrived.".into();
                TaskState::Testing
            }
            "Evidence pending" => {
                pending = Some("Not done yet".to_owned());
                line = "Merged. Waiting for the Writer's receipt.".into();
                TaskState::Testing
            }
            _ => TaskState::Planned,
        }
    };
    let time = |name: &str| issue[name].as_str().and_then(|t| parse_iso_timestamp_ms(t).ok()).unwrap_or(0.0);
    let since = if state == TaskState::Done { time("closedAt") } else { time("updatedAt") };
    let mut card = TaskRecord::new(number, &short(issue["title"].as_str().unwrap_or_default(), 200), since).card;
    if status == "Blocked" || (state == TaskState::Planned && !blockers.is_empty()) {
        let text = if blockers.is_empty() {
            "Blocked".to_owned()
        } else {
            format!("Blocked by {}", blockers.iter().map(|n| format!("#{n}")).collect::<Vec<_>>().join(", "))
        };
        line.clone_from(&text);
        card.hold = Some(TaskHold { reason: HoldReason::Blocked, text, since_ms: since });
    }
    card.line = line;
    card.state = state;
    card.after = blockers;
    card.priority = match field("Priority").unwrap_or_default().to_lowercase().as_str() {
        "p0" | "p1" | "urgent" | "critical" | "high" => TaskPriority::High,
        "p3" | "p4" | "low" => TaskPriority::Low,
        _ => TaskPriority::Normal,
    };
    card.external = Some(ExternalRef {
        provider: "GitHub".into(),
        label: format!("#{number}"),
        url: issue["url"].as_str().map(Into::into),
        state: Some(status.to_owned()),
        pending,
    });
    Some(card)
}

/// The board as the window shows it.
pub(super) fn snapshot(
    p: &Project,
    issues: &[Value],
    kind: FactoryKind,
    host: FactoryHost,
    now_ms: f64,
) -> FactorySnapshot {
    let title = if p.title.is_empty() { &p.repository } else { &p.title };
    let empty = State::new(&format!("quipu:{}/{}", p.owner, p.repository), &scrub(title), &kind.id);
    let mut cards: Vec<TaskCard> = issues.iter().filter_map(|i| card(i, &p.project)).collect();
    cards.sort_by(|a, b| {
        let done = a.state == TaskState::Done && b.state == TaskState::Done;
        if done { b.since_ms.total_cmp(&a.since_ms) } else { (b.priority, a.id).cmp(&(a.priority, b.id)) }
    });
    for (i, c) in cards.iter_mut().enumerate() {
        c.order = i as u32;
    }
    let line =
        |c: &TaskCard, text: String| BriefLine { text, task: Some(c.id), message: None, at_ms: Some(c.since_ms) };
    let in_state = |s: TaskState| cards.iter().filter(move |c| c.state == s);
    let mut watch = Vec::new();
    for c in &cards {
        match c.external.as_ref().and_then(|e| e.state.as_deref()) {
            Some("Evidence pending") => watch.push(line(
                c,
                format!(
                    "#{} is merged, but the Writer has not sent its receipt. It moves to Done when that arrives.",
                    c.id
                ),
            )),
            Some("In review") => {
                watch.push(line(c, format!("The proof of #{} has not arrived. It is missing, not passed.", c.id)));
            }
            _ => {}
        }
    }
    let day = 24.0 * 60.0 * 60.0 * 1000.0;
    let state = if in_state(TaskState::Building).next().is_some() { FlowState::Flowing } else { FlowState::Idle };
    let states = [TaskState::Planned, TaskState::Building, TaskState::Testing, TaskState::NeedsYou, TaskState::Done];
    FactorySnapshot {
        repositories: Vec::new(),
        machine: Default::default(),
        network: Default::default(),
        lessons: Vec::new(),
        outside: None,
        tickets: Vec::new(),
        health_waiting: 0,
        designs_waiting: 0,
        rules_in_effect: 0,
        started_ms: None,
        start_can_be_undone: false,
        model_trouble: Vec::new(),
        project_id: empty.project_id,
        title: empty.title,
        revision: 0,
        kind,
        kind_from: None,
        open_play_tests: 0,
        host,
        external: ExternalMode::Inspect,
        paused: false,
        paused_reason: None,
        stages: Vec::new(),
        flow: Flow {
            state,
            done_today: in_state(TaskState::Done).filter(|c| c.since_ms > now_ms - day).count() as u32,
            sent_back: 0,
            typical_ms: None,
            stuck: Vec::new(),
        },
        columns: states.map(|state| ColumnState { state, limit: None, held: None }).into(),
        briefing: Briefing {
            at_ms: now_ms,
            since_ms: now_ms,
            now: vec![BriefLine {
                text: "The Issues are placed on the board. Nobody of this factory works here while Quipu is in charge."
                    .into(),
                task: None,
                message: None,
                at_ms: Some(now_ms),
            }],
            since: Vec::new(),
            next: Vec::new(),
            watch,
            needs_you: in_state(TaskState::NeedsYou)
                .map(|c| line(c, format!("#{} waits for an owner's approval on GitHub", c.id)))
                .collect(),
        },
        sources: vec![Source {
            id: "quipu".into(),
            title: "GitHub".into(),
            detail: format!("{}/{}, read only. Quipu manages this project.", p.owner, p.repository),
            state: SourceState::Done,
            read: cards.len() as u32,
            total: None,
            last_ms: Some(now_ms),
            changes: Vec::new(),
        }],
        cards,
        set_aside: Vec::new(),
        members: Vec::new(),
        decisions: Vec::new(),
        earlier_briefings: Vec::new(),
        recap: None,
        delegation: empty.delegation,
        team: Vec::new(),
        limits: empty.limits,
        usage: empty.usage,
        versions: Vec::new(),
        plan: empty.plan,
        resumed: None,
        lead_talk: Vec::new(),
        grants: Vec::new(),
        unassigned: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issue(number: u32, status: &str, labels: &[&str], blocked: &[u32]) -> Value {
        json!({
            "number": number, "title": format!("Issue {number}"), "url": format!("https://github.com/a/b/issues/{number}"),
            "updatedAt": "2026-12-20T10:00:00Z", "closedAt": "2026-12-20T10:00:00Z",
            "labels": { "nodes": labels.iter().map(|l| json!({ "name": l })).collect::<Vec<_>>() },
            "blockedBy": { "nodes": blocked.iter().map(|n| json!({ "number": n, "state": "OPEN" })).collect::<Vec<_>>() },
            "projectItems": { "nodes": [
                { "project": { "id": "other" }, "fieldValues": { "nodes": [] } },
                { "project": { "id": "PVT_1" }, "fieldValues": { "nodes": [
                    { "name": status, "field": { "name": "Status" } },
                    { "name": "P1", "field": { "name": "Priority" } },
                    { "text": "sam", "field": { "name": "Lease holder" } },
                ] } },
            ] },
        })
    }

    #[test]
    fn the_settings_are_found() {
        let text = "schema_version: 1\nowner: acme\nrepository: desk # ours\nproject:\n  id: PVT_1\n  number: 9\n  title: \"Parcel Desk\"\n  fields:\n    status: X\nmerge: agent\n";
        let p = parse(text).unwrap();
        assert_eq!(
            (p.owner.as_str(), p.repository.as_str(), p.project.as_str(), p.title.as_str()),
            ("acme", "desk", "PVT_1", "Parcel Desk")
        );
        assert_eq!(parse("owner: a\nrepository: b\n"), None);
        assert_eq!(parse("owner: a/../b\nrepository: b\nproject:\n  id: x\n"), None);
    }

    #[test]
    fn only_a_recorded_receipt_is_done() {
        let at =
            |status: &str, labels: &[&str], blocked: &[u32]| card(&issue(7, status, labels, blocked), "PVT_1").unwrap();
        assert_eq!(at("Ready", &[], &[]).state, TaskState::Planned);
        let blocked = at("Blocked", &[], &[4]);
        assert_eq!((blocked.state, blocked.line.as_str()), (TaskState::Planned, "Blocked by #4"));
        assert_eq!(at("In progress", &[], &[]).state, TaskState::Building);
        for status in ["In review", "Evidence pending"] {
            let c = at(status, &[], &[]);
            assert_eq!(c.state, TaskState::Testing);
            assert!(c.external.unwrap().pending.is_some());
        }
        assert_eq!(at("Backlog", &["quipu:needs-owner"], &[]).state, TaskState::NeedsYou);
        assert_eq!(at("Done", &[], &[]).state, TaskState::Done);
        assert!(card(&issue(7, "Archived", &[], &[]), "PVT_1").is_none());
        assert!(card(&issue(7, "Ready", &[], &[]), "PVT_2").is_none());
    }
}
