//! The built-in browser, for Claude to test the user's app inside the IDE: open a page, read it
//! as elements with refs, find, click and type by ref, take a screenshot, read the console and
//! the requests. The window's browser pane runs each call (`McpUiRequest::Browser`): it owns the
//! native web views, the site approvals and Claude's pointer. The pane holds several tabs: Claude
//! works in tabs it opened, reads the user's, and asks before driving one of theirs.

use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult};
use serde_json::{Map, Value};
use std::time::Duration;

pub fn tools() -> Vec<Tool> {
    vec![
        navigate(),
        read(),
        find(),
        click(),
        type_text(),
        screenshot(),
        console(),
        network(),
        tabs(),
        tab_new(),
        tab_select(),
        tab_close(),
        tab_request(),
    ]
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
    let wait = if matches!(call.tool.as_str(), "browser_navigate" | "browser_tab_new" | "browser_tab_request") {
        NAVIGATE_WAIT
    } else {
        TOOL_WAIT
    };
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
your tab of the browser pane, and waits until the page is ready: loaded, with none of its requests still running. \
The answer says how long that took, the page's HTTP status, the requests that failed or that it still waits for, and \
whether it is live (keeps connections open), so don't sleep or poll before reading it. Use it to test the user's app: the project's localhost \
(the ports its run configurations serve on) opens freely, and when the URL belongs to a run configuration whose app \
isn't running, the IDE starts it first and waits until it answers. Any other site asks the user first; say why you \
need it in `reason`. It opens in your own tab (your first call opens one); the user's tabs stay theirs. Then read the \
page with browser_read.",
        |call| run(call, &["url", "reason", "tab", "step"]),
    )
    .write()
    .param(Param::required("url", ParamType::String, "The page to open, e.g. https://localhost:5001/swagger"))
    .param(Param::optional(
        "reason",
        ParamType::String,
        "Why you open it, in one sentence the user sees when the site needs their approval",
    ))
    .param(tab_param())
    .param(step_param())
}

fn read() -> Tool {
    Tool::new(
        "browser_read",
        "The page open in the built-in browser as structured text: one element per line with its ref ([e12]), role, \
name and value. Act on elements by ref with browser_click and browser_type; refs stay valid until the page \
navigates.",
        |call| run(call, &["tab"]),
    )
    .param(tab_param())
}

fn find() -> Tool {
    Tool::new(
        "browser_find",
        "Elements on the built-in browser's page matching a short description (\"the Execute button\", \"email \
field\"), best first, with their refs.",
        |call| run(call, &["query", "tab"]),
    )
    .param(Param::required("query", ParamType::String, "What the element says or is, in a few words"))
    .param(tab_param())
}

fn click() -> Tool {
    Tool::new(
        "browser_click",
        "Clicks an element of the built-in browser's page by ref, as a real mouse click; the user sees your pointer \
move to it. When the click opens another page, the answer comes once that page is ready and says how it loaded. If \
the user takes over the browser, the call answers that they did: wait for them to hand it back.",
        |call| run(call, &["ref", "element", "tab", "step"]),
    )
    .write()
    .param(Param::required("ref", ParamType::String, "The element's ref from browser_read or browser_find, e.g. e12"))
    .param(Param::optional(
        "element",
        ParamType::String,
        "What the element is, in a few words the user sees (\"Try it out\")",
    ))
    .param(tab_param())
    .param(step_param())
}

fn type_text() -> Tool {
    Tool::new(
        "browser_type",
        "Replaces the text of a field on the built-in browser's page (by ref) with `text`; for a dropdown, picks the \
option with that label. Password and verification-code fields are refused: those are always the user's to type, so \
ask them to.",
        |call| run(call, &["ref", "text", "element", "tab", "step"]),
    )
    .write()
    .param(Param::required("ref", ParamType::String, "The field's ref from browser_read or browser_find"))
    .param(Param::required("text", ParamType::String, "The text to put in the field"))
    .param(Param::optional(
        "element",
        ParamType::String,
        "What the field is, in a few words the user sees (\"the request body\")",
    ))
    .param(tab_param())
    .param(step_param())
}

fn screenshot() -> Tool {
    Tool::new(
        "browser_screenshot",
        "A screenshot of the page in the built-in browser, as the user sees it. Prefer browser_read for what the page \
says; take a screenshot to check layout or show the user a step.",
        |call| run(call, &["tab"]),
    )
    .param(tab_param())
}

fn console() -> Tool {
    Tool::new(
        "browser_console",
        "The built-in browser page's recent console messages and uncaught errors, oldest first.",
        |call| run(call, &["level", "limit", "tab"]),
    )
    .param(Param::optional("level", ParamType::String, "Lowest level to include: log (default), warn or error"))
    .param(Param::optional("limit", ParamType::Integer, "How many recent messages (default 50)"))
    .param(tab_param())
}

fn network() -> Tool {
    Tool::new(
        "browser_network",
        "The built-in browser page's recent fetch and XHR requests (method, URL, status, time, trace id), oldest \
first. Image, script and stylesheet loads aren't listed.",
        |call| run(call, &["limit", "tab"]),
    )
    .param(Param::optional("limit", ParamType::Integer, "How many recent requests (default 50)"))
    .param(tab_param())
}

fn tab_param() -> Param {
    Param::optional(
        "tab",
        ParamType::String,
        "A tab id from browser_tabs (e.g. t3). Leave it out to use your current tab",
    )
}

fn step_param() -> Param {
    Param::optional(
        "step",
        ParamType::String,
        "Where you are in the steps you planned, as done/total (\"3/6\"); the user sees it on your tab",
    )
}

fn tabs() -> Tool {
    Tool::new(
        "browser_tabs",
        "The tabs of the built-in browser in this workspace, one per line: id, title, address, and whose it is \
(yours, the user's, pinned). You click and type only in your own tabs; you may read any tab. A pinned tab is always \
the user's.",
        |call| run(call, &[]),
    )
}

fn tab_new() -> Tool {
    Tool::new(
        "browser_tab_new",
        "Opens a new tab of your own in the built-in browser and makes it your current tab; with `url`, loads it \
(like browser_navigate). The user's tab stays on screen when they are using it.",
        |call| run(call, &["url", "reason", "step"]),
    )
    .write()
    .param(Param::optional("url", ParamType::String, "The page to open in the new tab"))
    .param(Param::optional(
        "reason",
        ParamType::String,
        "Why you open it, in one sentence the user sees when the site needs their approval",
    ))
    .param(step_param())
}

fn tab_select() -> Tool {
    Tool::new(
        "browser_tab_select",
        "Makes a tab your current one: the tools that take no `tab` then use it. One of the user's tabs you can only \
read (browser_read, browser_find, browser_screenshot, browser_console, browser_network); to click or type there, ask \
with browser_tab_request.",
        |call| run(call, &["tab"]),
    )
    .param(Param::required("tab", ParamType::String, "The tab's id from browser_tabs, e.g. t3"))
}

fn tab_close() -> Tool {
    Tool::new(
        "browser_tab_close",
        "Closes one of your own tabs in the built-in browser. The user's tabs are theirs to close.",
        |call| run(call, &["tab"]),
    )
    .write()
    .param(Param::optional(
        "tab",
        ParamType::String,
        "The tab's id from browser_tabs; your current tab when left out",
    ))
}

fn tab_request() -> Tool {
    Tool::new(
        "browser_tab_request",
        "Asks the user to hand you one of their tabs, so you can click and type in it, and waits for their answer. \
Until they agree you only read that tab. Prefer your own tab (browser_tab_new) unless the work needs the state of \
theirs, such as a form they filled or a session only that tab has. Pinned tabs can't be asked for.",
        |call| run(call, &["tab", "reason"]),
    )
    .write()
    .param(Param::required("tab", ParamType::String, "The user's tab, by its id from browser_tabs"))
    .param(Param::required(
        "reason",
        ParamType::String,
        "Why you need this tab and not one of your own, in one sentence the user reads before answering",
    ))
}
