//! Testing the project's API: the endpoints and flows of the Endpoints window, for an agent. The
//! window runs each call (`McpUiRequest::Api`), so the user watches every request in "Claude's
//! requests" and decides which flows stay. A request an agent would send past it (`curl` at the
//! project's address) is sent from there instead ([`instead`]).

use crate::mcp::run::git_guard::simple_commands;
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult};
use serde_json::{Map, Value, json};
use std::time::Duration;

pub fn tools() -> Vec<Tool> {
    vec![
        list_endpoints(),
        get_request_details(),
        send_request(),
        run_flow(),
        plan_flows(),
        propose_flow(),
        save_flow_as_test(),
    ]
}

/// A run can wait on the API starting, a propose on proving the flow.
const WAIT: Duration = Duration::from_secs(600);

async fn ask(call: &Call, tool: &str, args: Map<String, Value>) -> IdeResult<String> {
    call.needs_window()?;
    let agent = super::run::exec::run_agent(call);
    let request = McpUiRequest::Api { tool: tool.to_owned(), args: Value::Object(args), agent };
    match call.host.mcp_requests.ask_value_within(call, request, WAIT).await? {
        Some(Some(answer)) => Ok(answer),
        Some(None) => Err(IdeError::internal("the Endpoints window did not answer")),
        None => Err(IdeError::unavailable("The requests did not finish in time: see them with get_request_details.")),
    }
}

async fn run(call: Call, keys: &[&str]) -> IdeResult<Output> {
    let mut args = Map::new();
    for key in keys {
        if let Some(value) = call.args.get(*key).filter(|v| !v.is_null()) {
            args.insert((*key).to_owned(), value.clone());
        }
    }
    ask(&call, &call.tool.clone(), args).await.map(Output::text)
}

fn list_endpoints() -> Tool {
    Tool::new(
        "list_endpoints",
        "Lists the project's API endpoints with where each is handled, whether it needs sign-in, its fields with valid \
examples, the statuses and error codes it documents, what it needs first, and the flows that cover it. Also returns \
the sign-in profiles, the flows with their last result, and the project's rules for flows. Read it before you test or \
write a flow: don't guess routes or fields. `query` filters by words in the method, path or handler; `uncovered` lists \
only endpoints no flow covers.",
        |call| run(call, &["query", "uncovered"]),
    )
    .param(Param::optional("query", ParamType::String, "Words the method, path or handler contains, e.g. `POST todos`"))
    .param(Param::optional("uncovered", ParamType::Boolean, "Only endpoints without a flow"))
}

fn get_request_details() -> Tool {
    Tool::new(
        "get_request_details",
        "What happened behind a request that was sent from the IDE, by you or the user: the answer, its checks, the \
values it used, its SQL with times and how often each query ran, its server log, and the handler's place in the code. \
Without `request` it is the last one sent. Tokens, passwords, cookies and SQL values are left out.",
        |call| run(call, &["request"]),
    )
    .param(Param::optional("request", ParamType::String, "Id from send_request or run_flow"))
}

fn send_request() -> Tool {
    Tool::new(
        "send_request",
        "Sends a request to the project's API from the Endpoints window, where the user follows it. Use it for every \
request to the project's API: curl, wget, httpie and scripts that call it are caught and sent from here instead. The \
IDE fills what you leave out: the address, the sign-in, path values (it creates what the endpoint needs first) and \
required fields. Returns the status, time, body and an id for get_request_details.",
        |call| run(call, &["method", "path", "body", "headers", "profile", "values"]),
    )
    .write()
    .param(Param::required("method", ParamType::String, "GET, POST, PUT, PATCH or DELETE"))
    .param(Param::required(
        "path",
        ParamType::String,
        "The route as list_endpoints gives it (`/api/v1/todos/{id}`), or with its values filled in; a query string may follow",
    ))
    .param(Param::optional("body", ParamType::String, "The request body (JSON text); `{{name}}` reads a saved value"))
    .param(Param::optional("headers", ParamType::StringMap, "Extra headers; leave Authorization to `profile`"))
    .param(Param::optional(
        "profile",
        ParamType::String,
        "Who to send it as: a sign-in profile's name, or `none` for signed out; default: the project's",
    ))
    .param(Param::optional("values", ParamType::StringMap, "Path values, e.g. {\"id\": \"42\"}"))
}

fn run_flow() -> Tool {
    Tool::new(
        "run_flow",
        "Runs a flow (a `.http` file of steps) against the running API and waits for it: each step's status, time, \
failed checks with expected and actual values, and where it stopped. The user sees it in the Run tool window.",
        |call| run(call, &["path", "from"]),
    )
    .write()
    .param(Param::required("path", ParamType::String, "Project-relative path of the flow"))
    .param(Param::optional("from", ParamType::Integer, "1-based step to start at, keeping the last run's values"))
}

fn plan_flows() -> Tool {
    Tool::new(
        "plan_flows",
        "Shows the user the flows you mean to build, before you write any, and waits for them to untick what they don't \
want. Call it once when a request takes more than one flow, with the main journeys first, then build only the flows \
it returns, each with propose_flow under the same title.",
        |call| run(call, &["flows"]),
    )
    .schema_param(
        "flows",
        true,
        json!({
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "What a person does, e.g. `Complete a todo`" },
                    "about": { "type": "string", "description": "What it covers, in a few words" }
                },
                "required": ["title"]
            }
        }),
    )
}

fn propose_flow() -> Tool {
    Tool::new(
        "propose_flow",
        "Proposes a flow. You give the steps and the IDE writes the `.http` file, proves it and shows it to the user, \
who keeps or changes it. Refused, with the reason: a route that doesn't exist, a field that isn't in the schema, a \
pasted ID or token, a step with no check, a copy of another flow. Proving runs it from nothing, twice, makes sure it \
reads back what it saved, and tries its checks on broken answers; when a proof fails you get what to fix, at most \
three times. For more than one flow call plan_flows first. Cover one thing a person does from start to end, 3 to 8 steps, and say in `untested` what it leaves out. When the API answers wrong, keep the check that fails and describe it in `bug`: the user decides; never list a bug under `untested`. \
Pass values on with `passes` and read them as `{{name}}`. Update a flow by giving its `path`.",
        |call| run(call, &["title", "summary", "profile", "steps", "catches", "bug", "untested", "path"]),
    )
    .write()
    .param(Param::required("title", ParamType::String, "What a person does, e.g. `Complete a todo`"))
    .param(Param::optional("summary", ParamType::String, "What it does, in a sentence the user reads"))
    .param(Param::optional("profile", ParamType::String, "The sign-in profile of every step without its own"))
    .schema_param(
        "steps",
        true,
        json!({
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "What the step does, e.g. `Read it back`" },
                    "method": { "type": "string" },
                    "path": { "type": "string", "description": "Route with values: `/api/v1/todos/{{todoId}}`" },
                    "profile": { "type": "string", "description": "Who it is sent as, when not the flow's; `none` for signed out" },
                    "body": { "description": "The JSON body, only fields of the schema" },
                    "headers": {
                        "type": "object",
                        "description": "Request headers it needs, e.g. {\"If-None-Match\": \"{{etag}}\"}; never Authorization, `profile` signs in",
                        "additionalProperties": { "type": "string" }
                    },
                    "checks": {
                        "type": "array",
                        "description": "At least one. Where the answer has a body, compare a field of it too and not only the status, and compare every field you sent once, in the answer or where it is read back. `subject` is `status`, `header.<Name>` or a path into the body as it is in the JSON (`title`, `items[0].id`, `body.status` for a field called status; `items.*.id` is the id of each one, `*.id` when the body is the list: with `contains` one of them has the value, with `isNot` none has); `op` is is, isNot, isSet, isNotSet, contains, matches, greater, less or count; `value` is a JSON value or `{{name}}`",
                        "items": {
                            "type": "object",
                            "properties": {
                                "subject": { "type": "string" },
                                "op": { "type": "string" },
                                "value": {}
                            },
                            "required": ["subject", "op"]
                        }
                    },
                    "passes": {
                        "type": "object",
                        "description": "Values for later steps: name → path into the body or `header.<Name>`, e.g. {\"todoId\": \"id\", \"etag\": \"header.ETag\"}",
                        "additionalProperties": { "type": "string" }
                    }
                },
                "required": ["title", "method", "path", "checks"]
            }
        }),
    )
    .param(Param::optional("catches", ParamType::StringList, "What breaking it would catch, one short line each"))
    .param(Param::optional("bug", ParamType::String, "When a check fails because the API is wrong: what it does and what it should do, in one line"))
    .param(Param::optional("untested", ParamType::StringList, "What it doesn't test, one short line each"))
    .param(Param::optional("path", ParamType::String, "The flow to update; default: a new one named after the title"))
}

fn save_flow_as_test() -> Tool {
    Tool::new(
        "save_flow_as_test",
        "Writes a flow as a test of the project's own test suite (xUnit, NUnit or MSTest for .NET), in the style of its \
other tests, then builds it and runs only that test. Returns the file and how it went; there is no need to run the \
suite. A test someone edited by hand is run as it is. In another stack it says how to write the test yourself.",
        |call| run(call, &["path"]),
    )
    .write()
    .param(Param::required("path", ParamType::String, "Project-relative path of the flow"))
}

/// The programs that send a request someone typed.
const CLIENTS: [&str; 8] = ["curl", "wget", "http", "https", "httpie", "xh", "xhs", "curlie"];
/// Words that run the rest of the command.
const WRAPPERS: [&str; 14] =
    ["env", "command", "exec", "nohup", "time", "sudo", "!", "if", "then", "do", "while", "until", "else", "elif"];

/// The HTTP clients `command` runs at an address of this machine, and whether one is all it runs.
fn local_requests(command: &str, depth: usize) -> (Vec<Vec<String>>, bool) {
    let commands = simple_commands(command);
    let count = commands.len();
    let mut found = Vec::new();
    for words in commands {
        let start = words
            .iter()
            .position(|w| !WRAPPERS.contains(&w.as_str()) && !w.split_once('=').is_some_and(|(n, _)| is_name(n)));
        let Some((program, args)) = start.and_then(|at| words[at..].split_first()) else { continue };
        let program = program.rsplit('/').next().unwrap_or(program);
        if CLIENTS.contains(&program) {
            if args.iter().any(|a| names_local_address(a)) {
                let mut words = vec![program.to_owned()];
                words.extend(args.iter().cloned());
                found.push(words);
            }
        } else if matches!(program, "sh" | "bash" | "zsh" | "dash" | "eval") && depth < 3 {
            for arg in args.iter().filter(|a| a.contains(' ')) {
                let (inner, _) = local_requests(arg, depth + 1);
                // Two of them, so it never counts as one plain command.
                found.extend(inner.iter().cloned().chain(inner.iter().cloned()));
            }
        }
    }
    let alone = count == 1 && found.len() == 1 && depth == 0;
    (found, alone)
}

fn is_name(text: &str) -> bool {
    !text.is_empty() && text.chars().all(|c| c == '_' || c.is_ascii_alphanumeric())
}

/// `https://localhost:5001/…`, `localhost:5001`, `127.0.0.1/x`, `:5001/x` (httpie).
fn names_local_address(arg: &str) -> bool {
    let rest = arg.strip_prefix("http://").or_else(|| arg.strip_prefix("https://")).unwrap_or(arg);
    let ends = |tail: &str| tail.is_empty() || tail.starts_with([':', '/', '?']);
    ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].iter().any(|host| rest.strip_prefix(host).is_some_and(ends))
        || rest.strip_prefix(':').is_some_and(|t| t.starts_with(|c: char| c.is_ascii_digit()))
}

/// Sends the request of `command` from the Endpoints window when an agent types one at the
/// project's API; its answer, or `None` when the command is something else and runs. A command
/// that does more than one request is refused, saying what to call.
pub(crate) async fn instead(call: &Call, command: &str) -> IdeResult<Option<Value>> {
    if call.caller_session.is_none() || !call.has_window() {
        return Ok(None);
    }
    let (requests, alone) = local_requests(command, 0);
    if requests.is_empty() {
        return Ok(None);
    }
    let mut args = Map::new();
    args.insert("command".to_owned(), command.into());
    args.insert("requests".to_owned(), json!(requests));
    args.insert("alone".to_owned(), alone.into());
    let answer: Value = serde_json::from_str(&ask(call, "instead_of_command", args).await?)
        .map_err(|e| IdeError::internal(format!("the Endpoints window answered {e}")))?;
    if let Some(refused) = answer.get("refused").and_then(Value::as_str) {
        return Err(IdeError::invalid(refused));
    }
    Ok((answer.get("sent").and_then(Value::as_bool) == Some(true)).then_some(answer))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(command: &str) -> (usize, bool) {
        let (requests, alone) = local_requests(command, 0);
        (requests.len(), alone)
    }

    #[test]
    fn a_request_at_this_machine_is_caught() {
        assert_eq!(found("curl -k -X POST https://localhost:57293/api/v1/todos"), (1, true));
        assert_eq!(found("TOKEN=x http :5001/todos"), (1, true));
        assert_eq!(found("/usr/bin/curl 127.0.0.1:5000"), (1, true));
        assert_eq!(found("curl -s localhost:5000/a | jq .id"), (1, false));
        assert!(!found("bash -c 'curl http://localhost:1/a'").1);
        assert_eq!(found("bash -c 'curl http://localhost:1/a'").0, 2);
    }

    #[test]
    fn other_commands_run() {
        for command in [
            "curl https://example.com/install.sh",
            "echo curl http://localhost:5000",
            "dotnet run --urls http://localhost:5000",
            "curl https://localhost.example.com",
            "grep -r http://localhost:5000 .",
        ] {
            assert_eq!(found(command).0, 0, "{command}");
        }
    }
}
