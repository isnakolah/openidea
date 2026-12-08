//! The built-in browser, for Claude to test the user's app inside the IDE: open a page, read it
//! as elements with refs, find, click and type by ref, take a screenshot, read the console and
//! the requests. The window's browser tab runs each call (`McpUiRequest::Browser`): it owns the
//! native web view, the site approvals and Claude's pointer.

use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult};
use serde_json::{Map, Value};
use std::time::Duration;

pub fn tools() -> Vec<Tool> {
    vec![navigate(), read(), find(), click(), type_text(), screenshot(), console(), network()]
}

/// Runs `tool` in the window's browser tab with the arguments named in `keys`.
async fn run(call: Call, keys: &[&str]) -> IdeResult<Output> {
    call.needs_window()?;
    let mut args = Map::new();
    for key in keys {
        if let Some(value) = call.args.get(*key).filter(|v| !v.is_null()) {
            args.insert((*key).to_owned(), value.clone());
        }
    }
    let agent = super::run::exec::run_agent(&call);
    // Opening a page may wait on the user (a site approval) and on the app starting.
    let wait = if call.tool == "browser_navigate" { NAVIGATE_WAIT } else { TOOL_WAIT };
    let request = McpUiRequest::Browser { tool: call.tool.clone(), args: Value::Object(args), agent };
    match call.host.mcp_requests.ask_value_within(&call, request, wait).await? {
        Some(Some(answer)) => Ok(Output::text(answer)),
        Some(None) => Err(IdeError::internal("the browser did not answer")),
        None => Err(IdeError::unavailable("The browser did not finish in time: check it with browser_read.")),
    }
}

const NAVIGATE_WAIT: Duration = Duration::from_secs(600);
const TOOL_WAIT: Duration = Duration::from_secs(120);

fn navigate() -> Tool {
    Tool::new(
        "browser_navigate",
        "Opens a URL in the IDE's built-in browser (a tab in the editor, with the project's own cookies), reusing \
the project's browser tab, and waits for the page to load. Use it to test the user's app: the project's localhost \
(the ports its run configurations serve on) opens freely, and when the URL belongs to a run configuration whose app \
isn't running, the IDE starts it first and waits until it answers. Any other site asks the user first; say why you \
need it in `reason`. Then read the page with browser_read.",
        |call| run(call, &["url", "reason"]),
    )
    .write()
    .param(Param::required("url", ParamType::String, "The page to open, e.g. https://localhost:5001/swagger"))
    .param(Param::optional(
        "reason",
        ParamType::String,
        "Why you open it, in one sentence the user sees when the site needs their approval",
    ))
}

fn read() -> Tool {
    Tool::new(
        "browser_read",
        "The page open in the built-in browser as structured text: one element per line with its ref ([e12]), role, \
name and value. Act on elements by ref with browser_click and browser_type; refs stay valid until the page \
navigates.",
        |call| run(call, &[]),
    )
}

fn find() -> Tool {
    Tool::new(
        "browser_find",
        "Elements on the built-in browser's page matching a short description (\"the Execute button\", \"email \
field\"), best first, with their refs.",
        |call| run(call, &["query"]),
    )
    .param(Param::required("query", ParamType::String, "What the element says or is, in a few words"))
}

fn click() -> Tool {
    Tool::new(
        "browser_click",
        "Clicks an element of the built-in browser's page by ref, as a real mouse click; the user sees your pointer \
move to it. If the user takes over the browser, the call answers that they did: wait for them to hand it back.",
        |call| run(call, &["ref", "element"]),
    )
    .write()
    .param(Param::required("ref", ParamType::String, "The element's ref from browser_read or browser_find, e.g. e12"))
    .param(Param::optional(
        "element",
        ParamType::String,
        "What the element is, in a few words the user sees (\"Try it out\")",
    ))
}

fn type_text() -> Tool {
    Tool::new(
        "browser_type",
        "Replaces the text of a field on the built-in browser's page (by ref) with `text`; for a dropdown, picks the \
option with that label. Password and verification-code fields are refused: those are always the user's to type, so \
ask them to.",
        |call| run(call, &["ref", "text", "element"]),
    )
    .write()
    .param(Param::required("ref", ParamType::String, "The field's ref from browser_read or browser_find"))
    .param(Param::required("text", ParamType::String, "The text to put in the field"))
    .param(Param::optional(
        "element",
        ParamType::String,
        "What the field is, in a few words the user sees (\"the request body\")",
    ))
}

fn screenshot() -> Tool {
    Tool::new(
        "browser_screenshot",
        "A screenshot of the page in the built-in browser, as the user sees it. Prefer browser_read for what the page \
says; take a screenshot to check layout or show the user a step.",
        |call| run(call, &[]),
    )
}

fn console() -> Tool {
    Tool::new(
        "browser_console",
        "The built-in browser page's recent console messages and uncaught errors, oldest first.",
        |call| run(call, &["level", "limit"]),
    )
    .param(Param::optional("level", ParamType::String, "Lowest level to include: log (default), warn or error"))
    .param(Param::optional("limit", ParamType::Integer, "How many recent messages (default 50)"))
}

fn network() -> Tool {
    Tool::new(
        "browser_network",
        "The built-in browser page's recent fetch and XHR requests (method, URL, status, time, trace id), oldest \
first. Image, script and stylesheet loads aren't listed.",
        |call| run(call, &["limit"]),
    )
    .param(Param::optional("limit", ParamType::Integer, "How many recent requests (default 50)"))
}
