//! MCP over JSON-RPC 2.0: `initialize`, `ping`, `tools/list`, `tools/call`,
//! our own `openidea/servesFolder` and notifications, for one POST body (a
//! message or a batch). Blocking: the server runs it on a blocking thread.

use crate::{CancellationToken, Tool, ToolCallError, ToolRegistry};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
pub(crate) struct Requests(Mutex<RequestState>);
#[derive(Default)]
struct RequestState {
    clients: HashMap<String, String>,
    running: HashMap<(String, String), CancellationToken>,
    early: HashMap<(String, String), std::time::Instant>,
}
struct InFlight<'a> {
    requests: &'a Requests,
    key: (String, String),
}
impl Drop for InFlight<'_> {
    fn drop(&mut self) {
        self.requests.0.lock().unwrap().running.remove(&self.key);
    }
}

/// How long a cancellation that arrived before its call is kept.
const EARLY_CANCELLATION: std::time::Duration = std::time::Duration::from_secs(60);

/// The protocol version answered when the client asks for one this server doesn't know.
pub(crate) const LATEST: &str = "2025-06-18";
pub(crate) const SUPPORTED: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];

const PARSE_ERROR: i64 = -32700;
const INVALID_REQUEST: i64 = -32600;
pub(crate) const METHOD_NOT_FOUND: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;
/// The requested folder isn't in a project the IDE serves (or has no tools there).
pub(crate) const NOT_OPEN: i64 = -32001;
/// What a project served in the background lacks, included in `initialize.instructions`.
const WINDOW_GUIDANCE: &str = " Tools that run commands, debug, or use editors or the Problems view need the project \
open in a window: if it isn't, ask the user to open it in OpenIDEA. Language-server tools need no window, but a \
trusted project.";
/// The rule of the argument every tool takes, whose own description is a few words.
const PROJECT_PATH_GUIDANCE: &str = " Every tool takes `projectPath`: any directory inside a project (attached ones \
too) open in a window or served in the background. Without it: the connection's project (`?project=`), or the \
only one open in a window.";
/// Concise guidance included in `initialize.instructions` steering agents toward IDE-exclusive
/// LSP, refactoring, and diagnostic tools rather than plain-text search/replace fallbacks.
const CODE_INSIGHT_GUIDANCE: &str = " For code, prefer the language-server tools over text search or plain-text \
replacement: `search_symbol`, `get_symbol_info`, `find_references`, `find_implementations`, `get_call_hierarchy`, and \
`get_type_hierarchy` to read it; `rename_refactoring`, `reformat_file`, and `optimize_imports` for type-safe edits; \
and `check_files` for diagnostics after edits. They wait up to `timeout` for the project to load: when one times out, \
find the usages with `search_text` and edit by hand, and after 3 timeouts in a row stop using them.";

/// Included in `initialize.instructions` only when the project has a design book. Every session pays for it.
const DESIGN_GUIDANCE: &str = " Design book, in `.openidea/design`: before changing or proposing how something looks, \
run `openidea design list` and read its README.md.";
/// What a project with a design book has, from its root.
const DESIGN_BOOK: &str = ".openidea/design/book.json";

/// Which project serves the connection's folder: `{"root": "<path>"}`, or `{"root": null}`
/// for none. The stdio bridge asks it to pick the IDE process for its folder.
pub(crate) const SERVES_FOLDER: &str = "openidea/servesFolder";

pub(crate) struct RpcError {
    code: i64,
    message: String,
}

impl RpcError {
    fn new(code: i64, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }
}

pub(crate) fn error_response(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// Answers one POST body: `Ok(None)` when it held only notifications and
/// responses (HTTP 202), `Err` with the error response when it isn't JSON.
pub(crate) fn handle_body(
    endpoint: Endpoint<'_>,
    body: &[u8],
    requests: &Requests,
    scope: &str,
    cancel: CancellationToken,
) -> Result<Option<Value>, Value> {
    let message: Value = serde_json::from_slice(body)
        .map_err(|e| error_response(Value::Null, PARSE_ERROR, &format!("not JSON: {e}")))?;
    let session = Session { endpoint, requests, scope, cancel };
    Ok(match message {
        Value::Array(batch) if batch.is_empty() => Some(error_response(Value::Null, INVALID_REQUEST, "an empty batch")),
        Value::Array(batch) => {
            let replies: Vec<Value> = batch.into_iter().filter_map(|m| session.handle(m)).collect();
            (!replies.is_empty()).then_some(Value::Array(replies))
        }
        message => session.handle(message),
    })
}

pub(crate) enum Endpoint<'a> {
    Project { registry: &'a dyn ToolRegistry, project: Option<&'a str>, nonce: Option<&'a str> },
    Private { tools: &'a dyn crate::SessionTools, credential: &'a str },
}

struct ProjectSession<'a> {
    registry: &'a dyn ToolRegistry,
    project: Option<&'a str>,
    session_nonce: Option<&'a str>,
    requests: &'a Requests,
    scope: &'a str,
}

struct Session<'a> {
    endpoint: Endpoint<'a>,
    requests: &'a Requests,
    scope: &'a str,
    cancel: CancellationToken,
}

impl Session<'_> {
    /// The response to one message (`None` for notifications and responses).
    fn handle(&self, message: Value) -> Option<Value> {
        let Value::Object(mut message) = message else {
            return Some(error_response(Value::Null, INVALID_REQUEST, "not a JSON-RPC message"));
        };
        let id = message.remove("id");
        if message.get("jsonrpc") != Some(&json!("2.0"))
            || id.as_ref().is_some_and(|id| !id.is_null() && !id.is_string() && !id.is_number())
        {
            return Some(error_response(Value::Null, INVALID_REQUEST, "invalid JSON-RPC envelope"));
        }
        let Some(method) = message.get("method").and_then(Value::as_str).map(str::to_owned) else {
            // A response to a request of ours (we send none), or garbage.
            return id.map(|id| error_response(id, INVALID_REQUEST, "not a JSON-RPC request"));
        };
        if method == "notifications/cancelled" {
            if let Some(id) = message.get("params").and_then(|p| p.get("requestId")) {
                let key = (self.scope.to_owned(), id.to_string());
                let mut state = self.requests.0.lock().unwrap();
                if let Some(cancel) = state.running.get(&key) {
                    cancel.cancel();
                    return None;
                }
                // The stdio bridge sends a cancellation to every server, so one that runs few
                // calls drops the stale ones here as well.
                state.early.retain(|_, at| at.elapsed() < EARLY_CANCELLATION);
                if state.early.len() < 1024 {
                    state.early.insert(key, std::time::Instant::now());
                }
            }
            return None;
        }
        let id = id?;
        let key = (self.scope.to_owned(), id.to_string());
        let cancel = self.cancel.child_token();
        {
            let mut requests = self.requests.0.lock().unwrap();
            requests.early.retain(|_, at| at.elapsed() < EARLY_CANCELLATION);
            if requests.running.contains_key(&key) {
                return Some(error_response(id, INVALID_REQUEST, "request id already in flight"));
            }
            if requests.early.remove(&key).is_some() {
                cancel.cancel();
            }
            requests.running.insert(key.clone(), cancel.clone());
        }
        let _in_flight = InFlight { requests: self.requests, key };
        let params = message.remove("params").unwrap_or(Value::Null);
        let outcome = match self.endpoint {
            Endpoint::Project { registry, project, nonce } => {
                ProjectSession { registry, project, session_nonce: nonce, requests: self.requests, scope: self.scope }
                    .request(&method, params, cancel)
            }
            Endpoint::Private { tools, credential } => private_request(tools, credential, &method, params, cancel),
        };
        let result = match outcome {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err(e) => error_response(id, e.code, &e.message),
        };
        Some(result)
    }
}

impl ProjectSession<'_> {
    fn request(&self, method: &str, params: Value, cancel: CancellationToken) -> Result<Value, RpcError> {
        match method {
            "initialize" => Ok(self.initialize(&params)),
            "ping" => Ok(json!({})),
            "tools/list" => {
                let game = self.own_folder().is_some_and(|folder| self.registry.is_game(&folder));
                Ok(json!({ "tools": self.listed()?.iter().map(|t| tool_json(t, game)).collect::<Vec<_>>() }))
            }
            "tools/call" => self.call(params, cancel),
            SERVES_FOLDER => {
                // A root without tools here (a remote window's) is another server's to serve;
                // a headless or ChatOnly automation session owned by this server claims its folder.
                let root = match self.session_nonce {
                    Some(nonce) => self
                        .project
                        .filter(|_| self.registry.tools_for_session_nonce(nonce).is_some())
                        .map(PathBuf::from),
                    None => self.project().ok().filter(|root| self.registry.tools(root).is_ok()),
                };
                Ok(json!({ "root": root.map(|root| root.display().to_string()) }))
            }
            _ => Err(RpcError::new(METHOD_NOT_FOUND, format!("no method {method:?}"))),
        }
    }

    /// The connection's project, or an agent session's own checkout, even while no window shows it
    /// yet (a worktree the window is moving onto): its calls wait for it rather than name another
    /// project.
    fn own_folder(&self) -> Option<PathBuf> {
        self.project().ok().or_else(|| self.session_nonce.and(self.project).map(PathBuf::from))
    }

    /// The tools the connection lists.
    fn listed(&self) -> Result<Vec<Tool>, RpcError> {
        match self.project() {
            Ok(project) => {
                self.registry.tools_for_session(&project, self.session_nonce).map_err(|e| RpcError::new(NOT_OPEN, e))
            }
            Err(_) => Ok(self
                .session_nonce
                .and_then(|n| self.registry.tools_for_session_nonce(n))
                .unwrap_or_else(|| self.registry.tools_without_project())),
        }
    }

    fn initialize(&self, params: &Value) -> Value {
        if let Some(name) = params.pointer("/clientInfo/name").and_then(Value::as_str) {
            let mut requests = self.requests.0.lock().unwrap();
            if requests.clients.len() < 1024 {
                requests.clients.insert(self.scope.into(), name.chars().take(128).collect());
            }
        }
        let own = self.own_folder();
        let has_book = own.as_ref().is_some_and(|root| root.join(DESIGN_BOOK).is_file());
        let design_guidance = if has_book { DESIGN_GUIDANCE } else { "" };
        let (about, workspace_guidance, without_project) = match own {
            Some(root) if self.registry.has_attached_projects(&root) => (
                format!("the project OpenIDEA serves at {}", root.display()),
                " This workspace has other projects attached to it, which a session's working directory \
                 doesn't show. Before the first project-related operation in a session, call \
                 `get_workspace_roots`: its `projectRoot` is the project this connection serves and the \
                 default base for paths, and its `roots` are every project in the IDE workspace. That is \
                 the scope to search and read, not a list of projects to change; it doesn't change your \
                 working directory or permissions. Call it again when the user switches projects or attaches one.",
                "",
            ),
            Some(root) => (
                format!("the project OpenIDEA serves at {}", root.display()),
                " Call `get_workspace_roots` when checking for attached projects in a multi-root \
                 workspace, when asked about workspace roots, or after the user switches or attaches a \
                 project.",
                "",
            ),
            None => (
                "a project open in OpenIDEA or served in the background".to_owned(),
                " Call `get_workspace_roots` when working across attached projects or when asked about \
                 workspace roots.",
                " This connection has no project of its own: pass `projectPath`, a folder inside a project \
                 OpenIDEA serves, in every call, `get_workspace_roots` included.",
            ),
        };
        let listed = self.listed().unwrap_or_default();
        let places: String = crate::descriptors::PLACES
            .iter()
            .filter(|(tool, _)| listed.iter().any(|t| t.name == *tool))
            .map(|(_, line)| *line)
            .collect();
        // A client may cut the text at 2,048 characters: what a cut may lose comes last.
        initialize(
            params,
            "OpenIDEA",
            self.registry.tool_changes().is_some(),
            format!(
                "Built-in OpenIDEA tools for {about}: they see the files as the IDE has them and, \
                 for a project open in a window, its editors.{without_project}{PROJECT_PATH_GUIDANCE}{places}\
                 {design_guidance}{workspace_guidance}{CODE_INSIGHT_GUIDANCE}{WINDOW_GUIDANCE}"
            ),
        )
    }

    fn call(&self, params: Value, cancel: CancellationToken) -> Result<Value, RpcError> {
        let name = params
            .get("name")
            .and_then(Value::as_str)
            .ok_or_else(|| RpcError::new(INVALID_PARAMS, "tools/call needs a tool `name`"))?;
        let arguments = match params.get("arguments") {
            None | Some(Value::Null) => "{}".to_owned(),
            Some(args @ Value::Object(_)) => args.to_string(),
            Some(_) => return Err(RpcError::new(INVALID_PARAMS, "`arguments` must be an object")),
        };
        let requested = params.pointer("/arguments/projectPath");
        if requested.is_some_and(|v| !v.is_string()) {
            return Err(RpcError::new(INVALID_PARAMS, "projectPath must be a string"));
        }
        let client =
            self.requests.0.lock().unwrap().clients.get(self.scope).cloned().unwrap_or_else(|| "MCP client".into());
        let outcome = if cancel.is_cancelled() {
            Err(ToolCallError::Failed("cancelled".into()))
        } else if let Some(nonce) = self.session_nonce
            && requested.is_none()
            && let Some(handled) =
                self.registry.call_for_session_nonce(nonce, name, &arguments, cancel.clone(), &client)
        {
            handled
        } else {
            let requested = requested.and_then(Value::as_str).filter(|path| !self.is_session_folder(name, path));
            let project = self.resolve_project(requested.or(self.project))?;
            let tool_use_id = params.pointer("/_meta/claudecode~1toolUseId").and_then(Value::as_str);
            let origin = crate::CallOrigin { session_nonce: self.session_nonce, tool_use_id };
            self.registry.call_from(&project, name, &arguments, cancel, &client, origin)
        };
        tool_result(outcome)
    }

    /// `path` is the calling session's own folder, which no project serves, and the tool works there.
    fn is_session_folder(&self, name: &str, path: &str) -> bool {
        let path = Path::new(path);
        self.session_nonce.is_some_and(|nonce| self.registry.works_in_session_folder(nonce, name, path))
            && self.serving_root(&self.registry.projects(), path).is_none()
    }

    /// The project the request names.
    fn project(&self) -> Result<PathBuf, RpcError> {
        self.resolve_project(self.project)
    }

    fn resolve_project(&self, requested: Option<&str>) -> Result<PathBuf, RpcError> {
        let mut roots = self.registry.projects();
        roots.sort();
        roots.dedup();
        if let Some(requested) = requested.filter(|p| !p.trim().is_empty()) {
            let path = Path::new(requested);
            return self.serving_root(&roots, path).ok_or_else(|| {
                let why = if !path.is_absolute() {
                    "Pass an absolute path.".to_owned()
                } else if !path.exists() {
                    "There is no such folder on this computer: check the path.".to_owned()
                } else {
                    self.registry.refusal(path)
                };
                RpcError::new(
                    NOT_OPEN,
                    format!(
                        "this folder isn't open in OpenIDEA and isn't served in the background \
                         (Settings › Agents › IDE MCP Server): {requested}. {why} Open projects: {}",
                        roots.iter().map(|p| p.display().to_string()).collect::<Vec<_>>().join(", ")
                    ),
                )
            });
        }
        if roots.len() == 1 {
            return Ok(roots.remove(0));
        }
        Err(RpcError::new(
            INVALID_PARAMS,
            format!(
                "Specify projectPath, X-OpenIDEA-Project or ?project=. Open projects: {}",
                roots.iter().map(|p| p.display().to_string()).collect::<Vec<_>>().join(", ")
            ),
        ))
    }

    /// The innermost project containing `path`, whether a window has it open (one of `roots`)
    /// or the registry serves it in the background, so the answer doesn't depend on which
    /// windows are open. Inside an open project the registry is asked only for a path below
    /// its root, about the folders inside that root: a folder of a window's project that no
    /// nested project holds loads nothing.
    fn serving_root(&self, roots: &[PathBuf], path: &Path) -> Option<PathBuf> {
        let Some(open) = resolve(roots, path) else { return self.registry.resolve(path, None) };
        let nested = if open.below { self.registry.resolve(path, Some(&open.root)) } else { None };
        Some(nested.unwrap_or(open.root))
    }
}

fn private_request(
    tools: &dyn crate::SessionTools,
    credential: &str,
    method: &str,
    params: Value,
    cancel: CancellationToken,
) -> Result<Value, RpcError> {
    match method {
        "initialize" => Ok(initialize(&params, tools.name(), false, String::new())),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tools.tools().iter().map(|t| tool_json(t, false)).collect::<Vec<_>>() })),
        "tools/call" => {
            let name = params
                .get("name")
                .and_then(Value::as_str)
                .ok_or_else(|| RpcError::new(INVALID_PARAMS, "tools/call needs a tool name"))?;
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            if !args.is_object() {
                return Err(RpcError::new(INVALID_PARAMS, "arguments must be an object"));
            }
            if !tools.tools().iter().any(|t| t.name == name) {
                return Err(RpcError::new(INVALID_PARAMS, format!("unknown tool {name:?}")));
            }
            tool_result(tools.call(credential, name, args, cancel))
        }
        _ => Err(RpcError::new(METHOD_NOT_FOUND, format!("no method {method:?}"))),
    }
}

fn initialize(params: &Value, name: &str, list_changed: bool, instructions: String) -> Value {
    let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or(LATEST);
    let version = if SUPPORTED.contains(&asked) { asked } else { LATEST };
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": list_changed } },
        "serverInfo": { "name": name, "version": env!("CARGO_PKG_VERSION") },
        "instructions": instructions,
    })
}

fn tool_result(outcome: Result<String, ToolCallError>) -> Result<Value, RpcError> {
    let (text, is_error) = match outcome {
        Ok(text) => (text, false),
        Err(ToolCallError::Failed(message)) => (message, true),
        Err(ToolCallError::UnknownTool(message)) => return Err(RpcError::new(INVALID_PARAMS, message)),
    };
    Ok(tool_content(text, is_error))
}

/// The innermost open project containing a path.
#[derive(Debug, PartialEq)]
struct OpenRoot {
    /// As the registry lists it.
    root: PathBuf,
    /// Whether the path lies below the root rather than at it.
    below: bool,
}

/// The project among `roots` containing `path` (the innermost one).
fn resolve(roots: &[PathBuf], path: &Path) -> Option<OpenRoot> {
    if !path.is_absolute() {
        return None;
    }
    let path = dunce::canonicalize(path).unwrap_or_else(|_| {
        let mut out = PathBuf::new();
        for part in path.components() {
            match part {
                std::path::Component::CurDir => {}
                std::path::Component::ParentDir => {
                    out.pop();
                }
                part => out.push(part.as_os_str()),
            }
        }
        out
    });
    roots
        .iter()
        .filter_map(|root| {
            let canonical = dunce::canonicalize(root).unwrap_or_else(|_| root.clone());
            path.starts_with(&canonical).then(|| (canonical.components().count(), root))
        })
        .max_by_key(|(depth, _)| *depth)
        .map(|(depth, root)| OpenRoot { root: root.clone(), below: path.components().count() > depth })
}

/// The key of an image a tool returns with its JSON result (`{"$image": {"data", "mimeType"}}`,
/// base64): sent as an image content block next to the text, not inside it.
pub const IMAGE_KEY: &str = "$image";

/// A `tools/call` result: the text, and the JSON object it holds as `structuredContent`.
fn tool_content(text: String, is_error: bool) -> Value {
    let mut parsed = if is_error { None } else { serde_json::from_str::<Value>(&text).ok().filter(Value::is_object) };
    let image = parsed.as_mut().and_then(|v| v.as_object_mut()?.remove(IMAGE_KEY)).and_then(|image| {
        let data = image.get("data")?.as_str()?.to_owned();
        let mime = image.get("mimeType").and_then(Value::as_str).unwrap_or("image/png").to_owned();
        Some(json!({ "type": "image", "data": data, "mimeType": mime }))
    });
    let shown = match (&image, &parsed) {
        (Some(_), Some(value)) => value.to_string(),
        _ => text,
    };
    let mut content = vec![json!({ "type": "text", "text": shown })];
    content.extend(image);
    let mut result = json!({ "content": content, "isError": is_error });
    if let Some(value) = parsed {
        result["structuredContent"] = value;
    }
    result
}

fn tool_json(tool: &Tool, game: bool) -> Value {
    let mut value = json!({
        "name": tool.name, "description": tool.description, "inputSchema": tool.input_schema,
        "annotations": { "readOnlyHint": tool.read_only, "destructiveHint": tool.destructive },
    });
    if let Some(schema) = &tool.output_schema {
        value["outputSchema"] = schema.clone();
    }
    // Claude Code defers MCP tools behind its tool search; the ones an agent edits, runs and
    // commits with stay in its prompt.
    if crate::descriptors::up_front(&tool.name, game) {
        value["_meta"] = json!({ "anthropic/alwaysLoad": true });
    }
    value
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_image_in_a_result_becomes_an_image_block() {
        let r =
            tool_content(r#"{"summary":"Screenshot","$image":{"data":"iVBO","mimeType":"image/png"}}"#.into(), false);
        assert_eq!(r["content"][0]["text"], r#"{"summary":"Screenshot"}"#);
        assert_eq!(r["content"][1], json!({"type": "image", "data": "iVBO", "mimeType": "image/png"}));
        assert_eq!(r["structuredContent"], json!({"summary": "Screenshot"}));
        let plain = tool_content("done".into(), false);
        assert_eq!(plain["content"], json!([{"type": "text", "text": "done"}]));
        assert!(plain.get("structuredContent").is_none());
        let failed = tool_content(r#"{"$image":{"data":"x"}}"#.into(), true);
        assert_eq!(failed["content"].as_array().map(Vec::len), Some(1));
    }

    #[test]
    fn core_tools_are_listed_to_load_always() {
        let tool = |name: &str| Tool {
            name: name.into(),
            description: String::new(),
            input_schema: json!({}),
            output_schema: None,
            read_only: false,
            destructive: false,
        };
        assert_eq!(tool_json(&tool("replace_in_file"), false)["_meta"], json!({ "anthropic/alwaysLoad": true }));
        assert_eq!(tool_json(&tool("game_run"), true)["_meta"], json!({ "anthropic/alwaysLoad": true }));
        for name in ["search_regex", "a_plugin_tool", "browser_navigate", "send_request", "game_run"] {
            assert!(tool_json(&tool(name), false).get("_meta").is_none(), "{name}");
        }
    }

    #[test]
    fn a_session_hears_of_the_design_book_only_where_there_is_one() {
        struct Open(Vec<PathBuf>);
        impl ToolRegistry for Open {
            fn projects(&self) -> Vec<PathBuf> {
                self.0.clone()
            }
            fn tools(&self, _: &Path) -> Result<Vec<Tool>, String> {
                Ok(Vec::new())
            }
            fn call(&self, _: &Path, _: &str, _: &str, _: CancellationToken) -> Result<String, ToolCallError> {
                Ok(String::new())
            }
        }
        let tmp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(tmp.path()).unwrap();
        let (shop, plain) = (root.join("shop"), root.join("plain"));
        for folder in [shop.join(".openidea/design"), plain.join(".openidea/design")] {
            std::fs::create_dir_all(folder).unwrap();
        }
        std::fs::write(shop.join(DESIGN_BOOK), "{ \"format\": 2 }\n").unwrap();
        let (registry, requests) = (Open(vec![shop.clone(), plain.clone()]), Requests::default());
        let told = |project: Option<&Path>| {
            let project = project.map(|p| p.to_str().unwrap());
            let session =
                ProjectSession { registry: &registry, project, session_nonce: None, requests: &requests, scope: "s" };
            session.initialize(&json!({}))["instructions"].as_str().unwrap().to_owned()
        };
        assert_eq!(told(Some(&shop)).matches("openidea design list").count(), 1);
        // A folder without a book, and a connection that names no project.
        for other in [Some(plain.as_path()), None] {
            assert!(!told(other).contains("design"), "{other:?}");
        }
        assert!(DESIGN_GUIDANCE.len() < 200 && DESIGN_GUIDANCE.matches(". ").count() == 0, "one short sentence");
    }

    #[test]
    fn the_innermost_open_project_containing_the_path_answers() {
        let tmp = tempfile::tempdir().unwrap();
        let outer = dunce::canonicalize(tmp.path()).unwrap();
        let inner = outer.join("inner");
        std::fs::create_dir_all(inner.join("src")).unwrap();
        let roots = [outer.clone(), inner.clone()];
        let root = |roots: &[PathBuf], path: &Path| resolve(roots, path).map(|open| open.root);
        assert_eq!(root(&roots, &inner.join("src")), Some(inner.clone()));
        assert_eq!(root(&roots, &outer.join("other")), Some(outer.clone()));
        assert_eq!(root(&roots[1..], &outer), None);
        assert_eq!(root(&roots, Path::new("relative/path")), None);
        // Siblings sharing a prefix are not inside.
        assert_eq!(root(&roots[1..], &outer.join("inner-two")), None);
        // Only a path below the root is below it.
        assert_eq!(resolve(&roots, &inner), Some(OpenRoot { root: inner.clone(), below: false }));
        assert_eq!(resolve(&roots, &inner.join("src")), Some(OpenRoot { root: inner.clone(), below: true }));
    }
}
