//! How Claude Code's tools look as ACP tool calls: title, kind, locations and content.

use serde_json::{Value, json};
use std::path::Path;

/// Tools reported some other way than as a tool call.
pub(super) fn is_agent(name: &str) -> bool {
    matches!(name, "Agent" | "Task")
}

/// Tools whose calls become the session's plan instead of tool calls.
pub(super) fn is_plan(name: &str) -> bool {
    matches!(name, "TodoWrite" | "TaskCreate" | "TaskUpdate" | "TaskList" | "TaskGet")
}

/// The built-in IDE tool a Claude Code tool name calls (`mcp__OpenIDEA__<tool>`).
pub(super) fn ide_tool(name: &str) -> Option<&'static ide_mcp::descriptors::ToolDescriptor> {
    let tool = name.strip_prefix("mcp__")?.strip_prefix(crate::BUILTIN_SERVER)?.strip_prefix("__")?;
    ide_mcp::descriptors::descriptor(tool)
}

/// The fields of a `tool_call` for a use of tool `name` with `input`.
#[cfg(test)]
pub(super) fn call_fields(name: &str, input: &Value, cwd: &Path) -> Value {
    call_fields_in(name, input, cwd, cwd)
}

/// Like [`call_fields`], resolving relative tool paths against `active_cwd` (for example after
/// `EnterWorktree`) while formatting titles relative to `display_cwd`.
pub(super) fn call_fields_in(name: &str, input: &Value, display_cwd: &Path, active_cwd: &Path) -> Value {
    // The IDE's own tools take paths relative to the project root, not the agent's worktree.
    if let Some(tool) = ide_tool(name) {
        let mut out = ide_call_fields(tool, input, display_cwd);
        out["_meta"] = json!({ "openidea": { "attribution": tool_attribution(name, input) } });
        return out;
    }
    let s = |k: &str| input.get(k).and_then(Value::as_str).filter(|v| !v.is_empty());
    let path = s("file_path")
        .or_else(|| s("notebook_path"))
        .or_else(|| s("path"))
        .map(|p| resolve_tool_path(p, display_cwd, active_cwd));
    let shown = path.as_deref().map(|p| display_path(p, display_cwd));
    let (title, kind) = match name {
        "Bash" | "PowerShell" => (s("command").map(first_line).unwrap_or_else(|| "Terminal".into()), "execute"),
        "Read" => {
            let range = match (input.get("offset").and_then(Value::as_u64), input.get("limit").and_then(Value::as_u64))
            {
                (o, Some(l)) if l > 0 => {
                    let from = o.unwrap_or(1);
                    format!(" ({from} - {})", from + l - 1)
                }
                (Some(o), _) => format!(" (from line {o})"),
                _ => String::new(),
            };
            (format!("Read {}{range}", shown.as_deref().unwrap_or("file")), "read")
        }
        "Write" => (shown.map_or_else(|| "Write".into(), |p| format!("Write {p}")), "edit"),
        "Edit" | "MultiEdit" => (shown.map_or_else(|| "Edit".into(), |p| format!("Edit {p}")), "edit"),
        "NotebookEdit" => (shown.map_or_else(|| "Edit notebook".into(), |p| format!("Edit {p}")), "edit"),
        "Glob" => (format!("Find {}", s("pattern").unwrap_or_default()).trim_end().to_owned(), "search"),
        "Grep" => {
            let mut t = format!("grep \"{}\"", s("pattern").unwrap_or_default());
            if let Some(p) = path.as_deref() {
                t.push(' ');
                t.push_str(&display_path(p, display_cwd));
            }
            (t, "search")
        }
        "WebFetch" => (s("url").map_or_else(|| "Fetch".into(), |u| format!("Fetch {u}")), "fetch"),
        "WebSearch" => (s("query").map_or_else(|| "Web search".into(), |q| format!("Search \"{q}\"")), "fetch"),
        "Agent" | "Task" => (s("description").unwrap_or("Subagent").to_owned(), "think"),
        "ExitPlanMode" => ("Ready to code?".into(), "switch_mode"),
        "EnterPlanMode" => ("Enter plan mode".into(), "switch_mode"),
        "EnterWorktree" => {
            (s("name").map_or_else(|| "Enter worktree".into(), |n| format!("Enter worktree {n}")), "other")
        }
        "ExitWorktree" => ("Exit worktree".into(), "other"),
        "Skill" => (s("skill").map_or_else(|| "Load skill".into(), |k| format!("Load skill: {k}")), "other"),
        _ => (mcp_title(name), "other"),
    };
    let mut out = json!({
        "title": title,
        "kind": kind,
        "rawInput": input,
        "_meta": { "openidea": { "attribution": tool_attribution(name, input) } },
    });
    if let Some(p) = path.as_deref()
        && matches!(kind, "read" | "edit" | "search")
    {
        let mut loc = json!({ "path": p });
        if name == "Read" {
            loc["line"] = json!(input.get("offset").and_then(Value::as_u64).unwrap_or(1));
        }
        out["locations"] = json!([loc]);
    } else if matches!(name, "Grep" | "Glob") && active_cwd != display_cwd {
        out["locations"] = json!([{ "path": active_cwd.to_string_lossy() }]);
    }
    let content = input_content_in(name, input, display_cwd, active_cwd);
    if !content.is_empty() {
        out["content"] = Value::Array(content);
    }
    out
}

/// A call of a built-in IDE tool: its descriptor's kind and title, the file and line it is
/// about, and an edit's change, so the IDE shows it like Claude Code's own edits and commands.
fn ide_call_fields(tool: &ide_mcp::descriptors::ToolDescriptor, input: &Value, cwd: &Path) -> Value {
    let kind = tool.kind.as_str();
    let mut out = json!({
        "title": ide_title(tool, input, cwd),
        "kind": kind,
        "rawInput": input,
        "surface": tool.surface.as_str(),
    });
    let mut paths: Vec<String> = tool.path_arg.and_then(|arg| first_str(input.get(arg))).into_iter().collect();
    if tool.name == "apply_patch" {
        paths = patch_paths(input.get("input").or_else(|| input.get("patch")).and_then(Value::as_str).unwrap_or(""));
    }
    let line = tool.line_arg.and_then(|arg| input.get(arg)).and_then(Value::as_u64).filter(|l| *l > 0);
    let locations: Vec<Value> = paths
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let mut loc = json!({ "path": absolute(p, cwd) });
            if let (0, Some(line)) = (i, line) {
                loc["line"] = json!(line);
            }
            loc
        })
        .collect();
    if !locations.is_empty() && matches!(kind, "read" | "edit" | "search" | "delete" | "move") {
        out["locations"] = Value::Array(locations);
    }
    let content = ide_input_content(tool.name, input, cwd);
    if !content.is_empty() {
        out["content"] = Value::Array(content);
    }
    out
}

/// What an IDE tool's input shows: an edit's change.
fn ide_input_content(tool: &str, input: &Value, cwd: &Path) -> Vec<Value> {
    let s = |k: &str| input.get(k).and_then(Value::as_str);
    match tool {
        "replace_in_file" => match s("file_path") {
            Some(p) => vec![diff(&absolute(p, cwd), s("old_string"), s("new_string").unwrap_or_default())],
            None => Vec::new(),
        },
        "create_new_file" => match s("pathInProject") {
            Some(p) => vec![diff(&absolute(p, cwd), None, s("text").unwrap_or_default())],
            None => Vec::new(),
        },
        _ => Vec::new(),
    }
}

/// The title of a call of `tool`: its template with the arguments filled in.
fn ide_title(tool: &ide_mcp::descriptors::ToolDescriptor, input: &Value, cwd: &Path) -> String {
    let mut out = String::new();
    let mut rest = tool.title;
    while let Some(open) = rest.find('{') {
        let Some(len) = rest[open..].find('}') else { break };
        let arg = &rest[open + 1..open + len];
        let value = first_str(input.get(arg))
            .map(|v| if Some(arg) == tool.path_arg { display_path(&absolute(&v, cwd), cwd) } else { first_line(&v) });
        match value {
            Some(v) => {
                out.push_str(&rest[..open]);
                out.push_str(&v);
                rest = &rest[open + len + 1..];
            }
            // Without the value its quotes go too: `Find` for `Find "{q}"`.
            None => {
                out.push_str(rest[..open].trim_end_matches([' ', '"', '/']));
                rest = rest[open + len + 1..].trim_start_matches(['"', '/']);
            }
        }
    }
    out.push_str(rest);
    let out = out.trim().to_owned();
    if out.is_empty() { tool.name.to_owned() } else { out }
}

/// A string argument, or the first string of a list one.
fn first_str(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Array(items) => items.iter().find_map(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned),
        _ => None,
    }
}

/// The files a patch (Codex `apply_patch` format or a unified diff) changes, in order.
fn patch_paths(patch: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in patch.lines() {
        let path = ["*** Update File: ", "*** Add File: ", "*** Delete File: ", "*** Move to: ", "+++ b/", "+++ "]
            .iter()
            .find_map(|prefix| line.strip_prefix(prefix))
            .map(str::trim)
            .filter(|p| !p.is_empty() && *p != "/dev/null");
        if let Some(p) = path
            && !out.iter().any(|o| o == p)
        {
            out.push(p.to_owned());
        }
    }
    out
}

/// `path` as an absolute path: the IDE's tools take paths relative to the project root, the
/// session's working directory.
fn absolute(path: &str, cwd: &Path) -> String {
    if Path::new(path).is_absolute() { path.to_owned() } else { cwd.join(path).to_string_lossy().into_owned() }
}

fn tool_attribution(name: &str, input: &Value) -> Value {
    if let Some((server, tool)) = name.strip_prefix("mcp__").and_then(|r| r.split_once("__")) {
        return json!({
            "rawName": name,
            "category": "mcp",
            "mcpServer": server,
            "mcpTool": tool,
            "confidence": "observed",
        });
    }
    if name == "Skill" {
        let mut attr = json!({
            "rawName": name,
            "category": "skill",
            "confidence": "observed",
        });
        if let Some(skill) = input.get("skill").and_then(Value::as_str).filter(|v| !v.is_empty()) {
            attr["skillName"] = json!(skill);
        }
        return attr;
    }
    let category = if is_agent(name) {
        "subagent"
    } else if matches!(
        name,
        "Bash"
            | "PowerShell"
            | "Read"
            | "Write"
            | "Edit"
            | "MultiEdit"
            | "NotebookEdit"
            | "Glob"
            | "Grep"
            | "WebFetch"
            | "WebSearch"
            | "ExitPlanMode"
            | "EnterPlanMode"
            | "EnterWorktree"
            | "ExitWorktree"
    ) {
        "builtin"
    } else {
        "other"
    };
    json!({
        "rawName": name,
        "category": category,
        "confidence": "observed",
    })
}

pub(super) fn is_abs_path_str(path: &str) -> bool {
    Path::new(path).is_absolute()
        || path.starts_with('/')
        || path.starts_with("\\\\")
        || (path.len() >= 3
            && path.as_bytes()[0].is_ascii_alphabetic()
            && path.as_bytes()[1] == b':'
            && matches!(path.as_bytes()[2], b'/' | b'\\'))
}

fn resolve_tool_path(path: &str, display_cwd: &Path, active_cwd: &Path) -> String {
    if is_abs_path_str(path) {
        return path.to_owned();
    }
    let norm = path.replace('\\', "/");
    if crate::worktree::claude_worktree_rel_root(&norm).is_some() {
        return crate::worktree::resolve_tool_path(Some(display_cwd), active_cwd, Path::new(path))
            .to_string_lossy()
            .into_owned();
    }
    if active_cwd == display_cwd {
        return path.to_owned();
    }
    crate::worktree::resolve_tool_path(Some(display_cwd), active_cwd, Path::new(path)).to_string_lossy().into_owned()
}

/// What the input itself shows: an edit's change, a fetch prompt, a plan.
fn input_content_in(name: &str, input: &Value, display_cwd: &Path, active_cwd: &Path) -> Vec<Value> {
    let s = |k: &str| input.get(k).and_then(Value::as_str);
    match name {
        "Edit" => match s("file_path") {
            Some(p) => {
                let p = resolve_tool_path(p, display_cwd, active_cwd);
                vec![diff(&p, s("old_string"), s("new_string").unwrap_or_default())]
            }
            None => Vec::new(),
        },
        "MultiEdit" => {
            let Some(p) = s("file_path") else { return Vec::new() };
            let p = resolve_tool_path(p, display_cwd, active_cwd);
            let edits = input.get("edits").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
            edits
                .iter()
                .map(|e| {
                    let field = |k: &str| e.get(k).and_then(Value::as_str);
                    diff(&p, field("old_string"), field("new_string").unwrap_or_default())
                })
                .collect()
        }
        "Write" => match (s("file_path"), s("content")) {
            (Some(p), Some(c)) => {
                let p = resolve_tool_path(p, display_cwd, active_cwd);
                vec![diff(&p, None, c)]
            }
            _ => Vec::new(),
        },
        "ExitPlanMode" => s("plan").map(|p| vec![text(p)]).unwrap_or_default(),
        "WebFetch" => s("description").or_else(|| s("prompt")).map(|d| vec![text(d)]).unwrap_or_default(),
        _ => Vec::new(),
    }
}

fn structured_patch(result: &Value) -> Option<String> {
    use std::fmt::Write;
    let mut patch = String::new();
    for h in result.get("structuredPatch")?.as_array()? {
        let n = |key: &str| h.get(key)?.as_u64();
        writeln!(patch, "@@ -{},{} +{},{} @@", n("oldStart")?, n("oldLines")?, n("newStart")?, n("newLines")?).ok()?;
        for line in h.get("lines")?.as_array()? {
            writeln!(patch, "{}", line.as_str()?).ok()?;
        }
    }
    (!patch.is_empty()).then_some(patch)
}

/// The `tool_call_update` fields that finish a call: status and what it produced.
/// `structured` is the message's `tool_use_result`.
#[cfg(test)]
pub(super) fn result_fields(name: &str, input: &Value, block: &Value, structured: Option<&Value>, cwd: &Path) -> Value {
    result_fields_in(name, input, block, structured, cwd, cwd)
}

pub(super) fn result_fields_in(
    name: &str,
    input: &Value,
    block: &Value,
    structured: Option<&Value>,
    display_cwd: &Path,
    active_cwd: &Path,
) -> Value {
    let failed = block.get("is_error").and_then(Value::as_bool) == Some(true);
    let mut content = Vec::new();
    let ide_edit = ide_tool(name).filter(|t| matches!(t.name, "replace_in_file" | "create_new_file"));
    match name {
        // The change it made, like Claude Code's own edits.
        _ if ide_edit.is_some() && !failed => {
            content = ide_input_content(ide_edit.map_or("", |t| t.name), input, display_cwd);
            let t = result_text(block);
            if !t.is_empty() {
                content.push(text(&t));
            }
        }
        "Edit" | "MultiEdit" | "Write" if !failed => {
            // The final change: a write that replaced a file shows what it replaced.
            content = input_content_in(name, input, display_cwd, active_cwd);
            if name == "Write"
                && let (Some(old), Some(c)) =
                    (structured.and_then(|s| s.get("originalFile")).and_then(Value::as_str), content.first_mut())
            {
                c["oldText"] = json!(old);
            }
            if let Some(first) = content.first_mut() {
                if name == "Write" {
                    first["wholeFile"] = json!(true);
                }
                if let Some(patch) = structured.and_then(structured_patch) {
                    first["unifiedDiff"] = json!(patch);
                    content.truncate(1);
                }
            }
        }
        "Bash" | "PowerShell" => {
            let out = structured
                .filter(|s| s.get("stdout").is_some())
                .map(|s| {
                    let part = |k: &str| s.get(k).and_then(Value::as_str).unwrap_or_default();
                    [part("stdout"), part("stderr")]
                        .iter()
                        .filter(|p| !p.is_empty())
                        .copied()
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_else(|| result_text(block));
            if !out.is_empty() {
                content.push(text(&out));
            }
        }
        _ => {
            let t = result_text(block);
            if !t.is_empty() {
                content.push(text(&t));
            }
        }
    }
    if failed && content.is_empty() {
        let t = result_text(block);
        if !t.is_empty() {
            content.push(text(&t));
        }
    }
    if let Some(blocks) = block.get("content").and_then(Value::as_array) {
        for block in blocks {
            if block.get("type").and_then(Value::as_str) != Some("image") {
                continue;
            }
            let Some(source) = block.get("source") else { continue };
            if source.get("type").and_then(Value::as_str) != Some("base64") {
                continue;
            }
            let data = source.get("data").and_then(Value::as_str).unwrap_or_default();
            let mime = source.get("media_type").and_then(Value::as_str).unwrap_or_default();
            if !data.is_empty() && mime.starts_with("image/") {
                content.push(json!({"type": "content", "content": {"type": "image", "mimeType": mime, "data": data}}));
            }
        }
    }
    let mut out = json!({ "status": if failed { "failed" } else { "completed" } });
    if !content.is_empty() {
        out["content"] = Value::Array(content);
    }
    out
}

/// The text of a `tool_result` block's content (a string or text blocks).
pub(super) fn result_text(block: &Value) -> String {
    match block.get("content") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(items)) => {
            items.iter().filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n")
        }
        _ => String::new(),
    }
}

/// `TodoWrite` input as ACP plan entries.
pub(super) fn todo_entries(input: &Value) -> Option<Vec<Value>> {
    let todos = input.get("todos")?.as_array()?;
    Some(
        todos
            .iter()
            .map(|t| {
                let s = |k: &str| t.get(k).and_then(Value::as_str).unwrap_or_default();
                let status = s("status");
                let content =
                    if status == "in_progress" && !s("activeForm").is_empty() { s("activeForm") } else { s("content") };
                json!({ "content": content, "status": status, "priority": "medium" })
            })
            .collect(),
    )
}

pub(super) fn text(t: &str) -> Value {
    json!({ "type": "content", "content": { "type": "text", "text": t } })
}

fn diff(path: &str, old: Option<&str>, new: &str) -> Value {
    json!({ "type": "diff", "path": path, "oldText": old, "newText": new })
}

fn first_line(s: &str) -> String {
    let line = s.lines().next().unwrap_or_default();
    if s.contains('\n') { format!("{line} …") } else { line.to_owned() }
}

/// `mcp__server__tool` as `server: tool`.
fn mcp_title(name: &str) -> String {
    match name.strip_prefix("mcp__").and_then(|r| r.split_once("__")) {
        Some((server, tool)) => format!("{server}: {tool}"),
        None => name.to_owned(),
    }
}

fn display_path(path: &str, cwd: &Path) -> String {
    Path::new(path)
        .strip_prefix(cwd)
        .ok()
        .filter(|r| !r.as_os_str().is_empty())
        .map_or_else(|| path.to_owned(), |r| r.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn result_fields_at(name: &str, input: &Value, block: &Value, structured: Option<&Value>) -> Value {
        result_fields(name, input, block, structured, Path::new("/w"))
    }

    #[test]
    fn titles_kinds_and_changes() {
        let cwd = Path::new("/w");
        let edit = call_fields("Edit", &json!({"file_path": "/w/src/a.rs", "old_string": "a", "new_string": "b"}), cwd);
        assert_eq!(edit["title"], "Edit src/a.rs");
        assert_eq!(edit["kind"], "edit");
        assert_eq!(edit["locations"], json!([{"path": "/w/src/a.rs"}]));
        assert_eq!(edit["content"], json!([{"type": "diff", "path": "/w/src/a.rs", "oldText": "a", "newText": "b"}]));
        let read = call_fields("Read", &json!({"file_path": "/x/b.rs", "offset": 10, "limit": 5}), cwd);
        assert_eq!((read["title"].as_str(), read["kind"].as_str()), (Some("Read /x/b.rs (10 - 14)"), Some("read")));
        assert_eq!(read["locations"], json!([{"path": "/x/b.rs", "line": 10}]));
        let bash = call_fields("Bash", &json!({"command": "ls\npwd", "description": "List"}), cwd);
        assert_eq!((bash["title"].as_str(), bash["kind"].as_str()), (Some("ls …"), Some("execute")));
        assert_eq!(bash["rawInput"]["description"], "List");
        assert!(bash.get("content").is_none());
        assert_eq!(call_fields("Grep", &json!({"pattern": "fn", "path": "/w/src"}), cwd)["title"], "grep \"fn\" src");
        assert_eq!(call_fields("mcp__docs__read", &json!({}), cwd)["title"], "docs: read");
        assert_eq!(call_fields("WebSearch", &json!({"query": "q"}), cwd)["kind"], "fetch");
    }

    #[test]
    fn image_tool_results_keep_text_and_inline_images() {
        let result = result_fields_at(
            "Read",
            &json!({"file_path": "/w/preview.png"}),
            &json!({"content": [
                {"type": "text", "text": "Preview ready"},
                {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "aW1hZ2U="}}
            ]}),
            None,
        );
        assert_eq!(result["status"], "completed");
        assert_eq!(
            result["content"],
            json!([
                text("Preview ready"),
                {"type": "content", "content": {"type": "image", "mimeType": "image/png", "data": "aW1hZ2U="}}
            ])
        );
    }

    #[test]
    fn failed_shell_tool_images_keep_fallback_error_text() {
        let result = result_fields_at(
            "Bash",
            &json!({}),
            &json!({"is_error": true, "content": [
                {"type": "text", "text": "Preview command failed"},
                {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "aW1hZ2U="}}
            ]}),
            Some(&json!({"stdout": "", "stderr": ""})),
        );
        assert_eq!(result["status"], "failed");
        assert_eq!(result["content"][0], text("Preview command failed"));
        assert_eq!(result["content"][1]["content"]["type"], "image");
    }

    #[test]
    fn edit_result_keeps_file_offsets() {
        let input = json!({"file_path": "/a", "old_string": "one", "new_string": "two"});
        let result = json!({"structuredPatch":[{"oldStart":40,"newStart":42,"oldLines":1,"newLines":1,"lines":["-one","+two"]}]});
        let update = result_fields_at("Edit", &input, &json!({}), Some(&result));
        assert_eq!(update["content"][0]["unifiedDiff"], "@@ -40,1 +42,1 @@\n-one\n+two\n");
    }

    #[test]
    fn results() {
        let input = json!({"file_path": "/w/n.txt", "content": "two"});
        let r = result_fields_at(
            "Write",
            &input,
            &json!({"type": "tool_result", "content": "File created"}),
            Some(&json!({"type": "update", "originalFile": "one"})),
        );
        assert_eq!(
            r,
            json!({"status": "completed", "content": [{"type": "diff", "path": "/w/n.txt", "oldText": "one", "newText": "two", "wholeFile": true}]})
        );
        let denied = result_fields_at("Edit", &json!({}), &json!({"content": "User denied", "is_error": true}), None);
        assert_eq!(denied, json!({"status": "failed", "content": [text("User denied")]}));
        let bash = result_fields_at(
            "Bash",
            &json!({}),
            &json!({"content": "x"}),
            Some(&json!({"stdout": "out", "stderr": "err"})),
        );
        assert_eq!(bash["content"], json!([text("out\nerr")]));
        let todos =
            todo_entries(&json!({"todos": [{"content": "A", "activeForm": "Doing A", "status": "in_progress"}]}));
        assert_eq!(todos.unwrap()[0]["content"], "Doing A");
    }

    #[test]
    fn ide_tool_calls_carry_kind_location_and_change() {
        let cwd = Path::new("/w");
        let edit = call_fields(
            "mcp__OpenIDEA__replace_in_file",
            &json!({"file_path": "src/a.rs", "old_string": "a", "new_string": "b"}),
            cwd,
        );
        assert_eq!(edit["title"], "Edit src/a.rs");
        assert_eq!(edit["kind"], "edit");
        assert_eq!(edit["locations"], json!([{"path": "/w/src/a.rs"}]));
        assert_eq!(edit["content"], json!([{"type": "diff", "path": "/w/src/a.rs", "oldText": "a", "newText": "b"}]));
        let created =
            call_fields("mcp__OpenIDEA__create_new_file", &json!({"pathInProject": "n.txt", "text": "x"}), cwd);
        assert_eq!(created["content"][0]["oldText"], Value::Null);
        assert_eq!(created["locations"], json!([{"path": "/w/n.txt"}]));
        let patch = call_fields(
            "mcp__OpenIDEA__apply_patch",
            &json!({"input": "*** Begin Patch\n*** Update File: a.rs\n@@\n-x\n+y\n*** Add File: /w/b.rs\n+z\n*** End Patch"}),
            cwd,
        );
        assert_eq!((patch["kind"].as_str(), patch["title"].as_str()), (Some("edit"), Some("Apply patch")));
        assert_eq!(patch["locations"], json!([{"path": "/w/a.rs"}, {"path": "/w/b.rs"}]));
        let read = call_fields("mcp__OpenIDEA__open_file_in_editor", &json!({"filePath": "/w/x.rs", "line": 7}), cwd);
        assert_eq!(read["locations"], json!([{"path": "/w/x.rs", "line": 7}]));
        let run = call_fields("mcp__OpenIDEA__run_command", &json!({"name": "t", "command": "cargo test\n-q"}), cwd);
        assert_eq!((run["kind"].as_str(), run["title"].as_str()), (Some("execute"), Some("Run cargo test …")));
        assert!(run.get("locations").is_none());
        // Where Follow shows the work: the descriptor's window, not a guess from the title.
        let build_in_run = call_fields("mcp__OpenIDEA__run_command", &json!({"command": "pnpm build"}), cwd);
        assert_eq!(build_in_run["surface"], "run");
        assert_eq!(call_fields("mcp__OpenIDEA__build_project", &json!({}), cwd)["surface"], "build");
        assert!(call_fields("Bash", &json!({"command": "cargo build"}), cwd).get("surface").is_none());
        assert_eq!(call_fields("mcp__OpenIDEA__execute_run_configuration", &json!({}), cwd)["title"], "Run");
        assert_eq!(call_fields("mcp__OpenIDEA__search_text", &json!({"q": "fn"}), cwd)["title"], "Find \"fn\"");
        assert_eq!(call_fields("mcp__OpenIDEA__search_text", &json!({}), cwd)["title"], "Find");
        // Another server's tool, or a tool the IDE doesn't have, stays generic.
        assert_eq!(call_fields("mcp__docs__replace_in_file", &json!({}), cwd)["kind"], "other");
        assert_eq!(call_fields("mcp__OpenIDEA__plugin_tool", &json!({}), cwd)["title"], "OpenIDEA: plugin_tool");
        let done = result_fields_at(
            "mcp__OpenIDEA__replace_in_file",
            &json!({"file_path": "src/a.rs", "old_string": "a", "new_string": "b"}),
            &json!({"content": "[success]"}),
            None,
        );
        assert_eq!(done["status"], "completed");
        assert_eq!(done["content"][0]["path"], "/w/src/a.rs");
    }
}
