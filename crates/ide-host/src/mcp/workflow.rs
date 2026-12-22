//! The ticket-to-PR workflow of a project with `.openidea/workflow.toml`: the agent shows its
//! progress as cards in its own conversation and moves its session from stage to stage. These
//! tools change only what the IDE shows; nothing here writes to Jira or Azure DevOps (a card's
//! buttons do that, when the user clicks them).

use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_agent::{TaskWorkflowPatch, WorkflowCard};
use ide_core::{IdeError, IdeResult};
use ide_workspace::workflow::Workflow;
use serde_json::json;

pub fn tools() -> Vec<Tool> {
    vec![workflow_card(), workflow_stage(), jira_read_issue(), jira_search()]
}

/// The tools of this module: listed only for a project that has a workflow file.
pub const NAMES: [&str; 4] = ["workflow_card", "workflow_stage", "jira_read_issue", "jira_search"];

const KINDS: [&str; 16] = [
    "ticket",
    "worktree",
    "plan",
    "decision",
    "checks",
    "findings",
    "commits",
    "prDraft",
    "prStatus",
    "reviewThread",
    "completed",
    "backToBuild",
    "reviewSend",
    "suggestion",
    "ticketEdit",
    "commands",
];

fn caller_task(call: &Call) -> IdeResult<String> {
    call.caller_session
        .as_ref()
        .map(|s| s.task_id.clone())
        .ok_or_else(|| IdeError::invalid("only an agent session of the IDE has workflow cards"))
}

fn now_ms() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64)
}

fn workflow_card() -> Tool {
    Tool::new(
        "workflow_card",
        "Posts a card into your session's conversation in the IDE, or updates the card with the same `id` where it \
is. Use it to show the workflow's progress (the ticket, the plan, decisions, check results, findings, the PR) and \
update the card as the work moves on rather than posting a new one. The `data` of each kind (lists may be left \
out; a file is {path, line?}): \
ticket {key, summary, type?, status?, priority?, components[], labels[], url?, description? (Markdown), \
acceptance[], questions[], found[{label, url? or file?}] (what you read besides the ticket: Confluence pages, \
code, other tickets)}; worktree {path, branch, base?}; plan {steps[{text, files[], done, current?}], document? \
(the expanded story you wrote, a file the user reads in the editor), approved? (set once the user approved)} (the \
IDE draws Change the plan and Approve plan); \
decision {question, options[{id, label, description?, recommended}], chosen?, index?, total?} (one question per \
card; index and total number the plan's questions: \"Decision 1 of 2\"; set `chosen` once the user picked); \
checks {checks[{id, label, status: pending|running|passed|failed|skipped, detail? (e.g. a test count), output? \
(a URL or a file)}]}; \
findings {findings[{id, severity: high|medium|low|note, text, file?, fixed}], verdict? (one line), base?, \
checkCount?, changedFiles? (how many files the work changed)} (the IDE marks each open finding's line in the \
editor); \
commits {commits[{sha?, subject, body?, files? (a made commit: a count; a planned one: its paths relative to \
your folder, only the files that belong in it)}]} (while commits are planned, the IDE draws Commit and Commit and \
Push: don't add them as actions; they make the planned commits with those files only, and so does the PR draft's \
Create button; you then get the new shas: post the card again with each commit's `sha`); prDraft {title, sections[{heading, text}], target?}; \
prStatus {pr{provider, id, url}, status?, votes[{name, status}], policies[{name, status}], latestPush?}; \
reviewThread {threadId, pr (the PR number), file {path, line} (the line in the PR's latest push), author?, \
date?, text? (the comment, Markdown), status?, suggestedReply?, url?} (one card per open thread, id \
\"pr<PR>-thread-<threadId>\"; the card points at the thread, which the IDE opens in the editor at its line the \
first time the card shows; it draws Open at line and Open in PR: don't add them as actions; put the reply you \
suggest in `suggestedReply` and the IDE fills the thread's Suggested reply box with it (in the editor and the PR \
tab), where only the user posts it); \
completed {pr?, target?, ticketKey?, checklistTitle?, checklist[{text, done, file? or url?}]} \
(the card asks the user before the ticket moves on); \
backToBuild {round, pr?, ticketKey?, checklist[{text, done, status?: done|running|todo, file?}]}; \
reviewSend {overall?, comments[{id, file, text, severity?: blocker|major|minor|info}], vote?}; \
suggestion {text, ticketKey?, tag?: task|review|research}; \
ticketEdit {ticketKey, summary? (what you changed, one sentence), fields[] (e.g. Acceptance criteria)} (after you \
edit the ticket tab's file; the IDE draws Show diff and Undo, and the edit stays local until the user clicks Update \
in Jira in the tab: don't add them as actions); \
commands {commands[{command, note?, interactive?: true when it asks questions or keeps running}], text?} (shell \
commands the user has to run themselves, in order, such as a sign-in or a step you may not do; don't print them as \
text. The IDE draws Run, Run in Terminal and Not now: don't add them as actions; you get the output with the answer). \
`actions` are buttons; when the user clicks one, you get a message saying which. Decision options, Change the plan \
/ Approve plan on plan, Fix selected / Skip all on findings and Not now / Confirm on completed are drawn by the IDE: \
don't add them as actions. Never \
change Jira or Azure DevOps yourself: offer the change as a button.",
        |call| async move {
            let task = caller_task(&call)?;
            let value = call.args.get("card").cloned().ok_or_else(|| IdeError::invalid("missing argument `card`"))?;
            let card = WorkflowCard::from_agent(value, now_ms())?;
            let id = card.id.clone();
            call.project.agents.upsert_card(&task, card)?;
            Ok(Output::text(format!("Card \"{id}\" is shown in the conversation.")))
        },
    )
    .schema_param(
        "card",
        true,
        json!({
            "type": "object",
            "description": "The card. Post it again with the same id to update it in place.",
            "properties": {
                "id": { "type": "string", "description": "Your own id for the card, the same across its updates" },
                "kind": { "type": "string", "enum": KINDS },
                "state": { "type": "string", "enum": ["active", "done", "dismissed"] },
                "stage": { "type": "string", "description": "The workflow stage id the card belongs to" },
                "title": { "type": "string" },
                "data": { "type": "object", "description": "Shaped by `kind`, as the tool's description says" },
                "actions": {
                    "type": "array",
                    "maxItems": 8,
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": { "type": "string" },
                            "label": { "type": "string" },
                            "primary": { "type": "boolean" }
                        },
                        "required": ["id", "label"]
                    }
                }
            },
            "required": ["id", "kind", "state", "data"]
        }),
    )
}

fn workflow_stage() -> Tool {
    Tool::new(
        "workflow_stage",
        "Moves your session to a stage of the project's workflow (a stage id of .openidea/workflow.toml, or one of its \
[review] stages in a review session), as the \
IDE's stage stepper shows it. Call it when the work enters the stage; pass `round` 2, 3… when review sends the work \
back to build. It changes nothing in Jira or Azure DevOps.",
        |call| async move {
            let task = caller_task(&call)?;
            let stage = call.str("stage")?.trim().to_owned();
            let round = call.opt_i64("round")?;
            let round = round
                .map(|r| {
                    u32::try_from(r).ok().filter(|r| *r > 0).ok_or_else(|| IdeError::invalid("`round` starts at 1"))
                })
                .transpose()?;
            let root = call.root().to_path_buf();
            let workflow = call.host.blocking(move || Workflow::load(&root)).await?;
            check_stage(workflow.as_ref(), &stage)?;
            let patch = TaskWorkflowPatch { stage: Some(stage.clone()), round, ..Default::default() };
            let now = call.project.agents.set_workflow(&task, &patch)?;
            let round = now.map_or(1, |w| w.round);
            Ok(Output::text(format!("The session is in stage \"{stage}\", round {round}.")))
        },
    )
    .param(Param::required("stage", ParamType::String, "A stage id of the project's workflow"))
    .param(Param::optional("round", ParamType::Integer, "1, or more after review sent the work back to build"))
}

fn jira_read_issue() -> Tool {
    Tool::new(
        "jira_read_issue",
        "Reads a Jira issue of the project's Jira site (.openidea/workflow.toml) with the user's token: its type, \
status, priority, components, labels, assignee, parent and epic, the description as Markdown, the acceptance \
criteria and open questions picked out of it, and the transitions its workflow allows now. Read-only: you can't \
change Jira; offer a change as a card button (the ticket card's Start task moves it to In Progress when the user \
ticks that).",
        |call| async move {
            let key = call.str("key")?;
            let client = crate::ops::jira::client_for(&call.host, Some(call.window()), None).await?;
            let issue = ide_jira::api::issue(&client, &key, &call.cancel).await?;
            Ok(Output::text(issue_markdown(&issue)))
        },
    )
    .param(Param::required("key", ParamType::String, "The issue key, such as ABC-123"))
}

/// The most issues one `jira_search` lists.
const SEARCH_LIMIT: u32 = 200;

fn jira_search() -> Tool {
    Tool::new(
        "jira_search",
        "Finds Jira issues of the project's Jira site with a JQL query, with the user's token: one line per issue with \
its key, type, status, assignee, priority, last update and summary. For the user's own issues use currentUser(), \
such as `assignee = currentUser() ORDER BY updated DESC`; never guess a user name. Read-only. Read one issue in full \
with jira_read_issue.",
        |call| async move {
            let jql = call.str("jql")?;
            let limit = call
                .opt_i64("limit")?
                .map_or(50, |n| u32::try_from(n.max(1)).unwrap_or(SEARCH_LIMIT))
                .min(SEARCH_LIMIT);
            let client = crate::ops::jira::client_for(&call.host, Some(call.window()), None).await?;
            let issues = ide_jira::api::search_all(&client, &jql, limit, &call.cancel).await?;
            Ok(Output::text(search_lines(&issues)))
        },
    )
    .param(Param::required("jql", ParamType::String, "The JQL query"))
    .param(Param::optional(
        "limit",
        ParamType::Integer,
        "At most this many issues (50 when left out, 200 at most)",
    ))
}

fn search_lines(issues: &[ide_jira::JiraIssueSummary]) -> String {
    if issues.is_empty() {
        return "No issue matches.".into();
    }
    let mut out = format!("{} issues:\n", issues.len());
    for i in issues {
        let or = |v: &Option<String>| v.clone().unwrap_or_else(|| "-".into());
        let status = i.status.as_ref().map_or_else(|| "-".into(), |s| s.name.clone());
        out.push_str(&format!(
            "- {} · {} · {status} · {} · {} · {} · {}\n",
            i.key,
            or(&i.issue_type),
            or(&i.assignee),
            or(&i.priority),
            or(&i.updated),
            i.summary
        ));
    }
    out
}

/// The issue as the agent reads it.
fn issue_markdown(issue: &ide_jira::JiraIssue) -> String {
    let mut out = format!("# {} · {}\n\n{}\n\n", issue.key, issue.summary, issue.url);
    let mut facts = Vec::new();
    let mut fact = |label: &str, value: Option<String>| {
        if let Some(v) = value.filter(|v| !v.is_empty()) {
            facts.push(format!("- {label}: {v}"));
        }
    };
    fact("Type", issue.issue_type.clone());
    fact("Status", issue.status.as_ref().map(|s| s.name.clone()));
    fact("Priority", issue.priority.clone());
    fact("Components", Some(issue.components.join(", ")));
    fact("Labels", Some(issue.labels.join(", ")));
    fact("Assignee", issue.assignee.as_ref().map(|u| u.display_name.clone()));
    fact("Parent", issue.parent.as_ref().map(|p| p.key.clone()));
    fact("Epic", issue.epic.as_ref().map(|e| e.key.clone()));
    let moves: Vec<String> = issue
        .transitions
        .iter()
        .map(|t| match &t.to {
            Some(to) if to.name != t.name => format!("{} (to {})", t.name, to.name),
            _ => t.name.clone(),
        })
        .collect();
    fact("Transitions now", Some(moves.join(", ")));
    out.push_str(&facts.join("\n"));
    if !issue.acceptance.is_empty() {
        out.push_str("\n\n## Acceptance criteria (as parsed)\n");
        for (n, a) in issue.acceptance.iter().enumerate() {
            out.push_str(&format!("{}. {a}\n", n + 1));
        }
    }
    if !issue.questions.is_empty() {
        out.push_str("\n## Open questions (as parsed)\n");
        for q in &issue.questions {
            out.push_str(&format!("- {q}\n"));
        }
    }
    if let Some(d) = &issue.description {
        out.push_str("\n## Description\n\n");
        out.push_str(d);
        out.push('\n');
    }
    if !issue.description_lossy.is_empty() {
        out.push_str(&format!(
            "\n(Converted from Jira wiki markup; not kept exactly: {}.)\n",
            issue.description_lossy.join(", ")
        ));
    }
    out
}

/// `stage` is one of the workflow's stages or its review stages, when it lists any.
fn check_stage(workflow: Option<&Workflow>, stage: &str) -> IdeResult<()> {
    if stage.is_empty() {
        return Err(IdeError::invalid("`stage` is empty"));
    }
    let Some(w) = workflow else { return Ok(()) };
    let review = w.review.as_ref().map(|r| r.stages.as_slice()).unwrap_or_default();
    let ids: Vec<&str> = w.stages.iter().map(|s| s.id.as_str()).chain(review.iter().map(String::as_str)).collect();
    if ids.is_empty() || ids.contains(&stage) {
        return Ok(());
    }
    Err(IdeError::invalid(format!("\"{stage}\" is not a stage of the workflow; its stages are {}", ids.join(", "))))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn required(tool: &Tool) -> Vec<String> {
        tool.metadata.input_schema["required"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_str())
            .map(str::to_owned)
            .collect()
    }

    #[test]
    fn the_card_tool_takes_one_card_of_a_known_kind() {
        let tool = workflow_card();
        assert_eq!(tool.metadata.name, "workflow_card");
        assert!(tool.metadata.read_only, "a card changes no file and nothing outside the IDE");
        assert_eq!(required(&tool), ["card"]);
        let card = &tool.metadata.input_schema["properties"]["card"];
        assert_eq!(card["required"], json!(["id", "kind", "state", "data"]));
        let kinds: Vec<String> = card["properties"]["kind"]["enum"]
            .as_array()
            .unwrap()
            .iter()
            .map(|k| k.as_str().unwrap().to_owned())
            .collect();
        for kind in &kinds {
            let parsed: ide_agent::WorkflowCardKind = serde_json::from_value(json!(kind)).expect(kind);
            assert_eq!(serde_json::to_value(parsed).unwrap(), json!(kind));
        }
        assert_eq!(kinds.len(), 16);
        let d = ide_mcp::descriptors::descriptor("workflow_card").expect("described");
        assert_eq!((d.surface.as_str(), d.kind.as_str()), ("workflow", "other"));
    }

    #[test]
    fn the_stage_tool_checks_the_stage_against_the_workflow() {
        let tool = workflow_stage();
        assert_eq!(required(&tool), ["stage"]);
        assert_eq!(tool.metadata.input_schema["properties"]["round"]["type"], "integer");
        assert_eq!(ide_mcp::descriptors::descriptor("workflow_stage").map(|d| d.surface.as_str()), Some("workflow"));
        let w = Workflow::parse("version = 1\n[[stage]]\nid = \"plan\"\nlabel = \"Plan\"\n").unwrap();
        assert!(check_stage(Some(&w), "plan").is_ok());
        let e = check_stage(Some(&w), "ship").unwrap_err();
        assert!(e.message.contains("its stages are plan"), "{}", e.message);
        assert!(check_stage(None, "anything").is_ok());
        assert!(check_stage(None, "").is_err());
        // A review session moves through the [review] stages.
        let w = Workflow::parse(
            "version = 1\n[[stage]]\nid = \"plan\"\nlabel = \"Plan\"\n[review]\nstages = [\"intro\", \"send\"]\n",
        )
        .unwrap();
        assert!(check_stage(Some(&w), "send").is_ok());
        let e = check_stage(Some(&w), "ship").unwrap_err();
        assert!(e.message.contains("its stages are plan, intro, send"), "{}", e.message);
    }

    #[test]
    fn the_issue_tool_only_reads() {
        let tool = jira_read_issue();
        assert_eq!(required(&tool), ["key"]);
        assert!(tool.metadata.read_only && !tool.metadata.destructive);
        assert_eq!(ide_mcp::descriptors::descriptor("jira_read_issue").map(|d| d.kind.as_str()), Some("read"));
        let site = ide_jira::JiraSite::parse("https://jira.example.org").unwrap();
        let v = json!({ "key": "ABC-1", "fields": { "summary": "Do it", "description": "h2. Acceptance criteria\n# works",
            "status": { "name": "To Do" } }, "transitions": [{ "id": "1", "name": "Start", "to": { "name": "In Progress" } }] });
        let text = issue_markdown(&ide_jira::JiraIssue::from_json(&site, &v).unwrap());
        assert!(text.starts_with("# ABC-1 · Do it\n\nhttps://jira.example.org/browse/ABC-1"), "{text}");
        assert!(text.contains("- Transitions now: Start (to In Progress)"), "{text}");
        assert!(text.contains("## Acceptance criteria (as parsed)\n1. works"), "{text}");
    }

    #[test]
    fn no_tool_here_writes_outside_the_ide() {
        for tool in tools() {
            assert!(NAMES.contains(&tool.metadata.name.as_str()));
            assert!(tool.metadata.read_only && !tool.metadata.destructive, "{}", tool.metadata.name);
        }
    }
}
