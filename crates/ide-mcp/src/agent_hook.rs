//! `<exe> --agent-hook pre-tool-use`: Claude Code's `PreToolUse` hook for the sessions OpenIDEA
//! starts that work through the IDE's tools. Only Explore subagents run (read-only research),
//! and a subagent cannot call an IDE tool that changes or runs something: edits and commands
//! stay in the main conversation, where the user watches them. Reads the hook's JSON input on
//! stdin and writes Claude Code's decision on stdout. Hooks run under bypass permissions too
//! (Phase 0 probe), and a call inside a subagent carries its `agent_id`.

use crate::descriptors::{ToolKind, descriptor};
use serde_json::{Value, json};
use std::io::Read;

/// The command-line flag that runs the executable as the hook.
pub const FLAG: &str = "--agent-hook";
/// The hook event it answers, after [`FLAG`].
pub const PRE_TOOL_USE: &str = "pre-tool-use";
/// The same event for a member of a software factory: every call is asked of the factory.
pub const FACTORY_TOOL_USE: &str = "factory-tool-use";
/// Where the factory's gate listens, in the environment of a member's agent.
pub const GATE_PORT_ENV: &str = "OPENIDEA_FACTORY_GATE_PORT";
pub const GATE_TOKEN_ENV: &str = "OPENIDEA_FACTORY_GATE_TOKEN";
/// The gate's one tool; its arguments are the hook's input.
pub const PERMIT_TOOL: &str = "permit";
/// Shorter than the time Claude Code gives a hook, after which it would let the call run.
const GATE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);
const HOOK_TIMEOUT_SECS: u32 = 60;
/// The IDE's server as Claude Code names its tools (`mcp__OpenIDEA__<tool>`).
const SERVER: &str = "OpenIDEA";
/// The tools the hook is asked about: the Agent tool (`Task` in older versions) and the IDE's.
pub const MATCHER: &str = "Agent|Task|mcp__OpenIDEA__.*";

/// Whether `args` (the process's, program name first) ask for the hook.
pub fn request(args: &[String]) -> bool {
    args.get(1).is_some_and(|a| a == FLAG)
}

/// The hook's command line for `exe`, as a shell line in Claude Code's settings. Claude Code runs
/// hooks through a POSIX shell (Git Bash on Windows), so the path is double-quoted with `\`, `"`,
/// `$` and `` ` `` escaped; on Windows its backslashes become slashes, which Git Bash and cmd
/// both read as separators (a backslash would otherwise eat a following `\` of a UNC path).
pub fn command(exe: &str) -> String {
    command_for(exe, PRE_TOOL_USE)
}

fn command_for(exe: &str, event: &str) -> String {
    let exe = if cfg!(windows) { exe.replace('\\', "/") } else { exe.to_owned() };
    let mut quoted = String::with_capacity(exe.len() + 2);
    for c in exe.chars() {
        if matches!(c, '\\' | '"' | '$' | '`') {
            quoted.push('\\');
        }
        quoted.push(c);
    }
    format!("\"{quoted}\" {FLAG} {event}")
}

/// The `hooks` entry of Claude Code's `--settings` that runs the hook with `exe`.
pub fn settings_entry(exe: &str) -> Value {
    json!({ "matcher": MATCHER, "hooks": [{ "type": "command", "command": command(exe) }] })
}

/// The entry for a factory member: asked before every tool, whoever serves it.
pub fn factory_settings_entry(exe: &str) -> Value {
    let command = command_for(exe, FACTORY_TOOL_USE);
    json!({ "matcher": "*", "hooks": [{ "type": "command", "command": command, "timeout": HOOK_TIMEOUT_SECS }] })
}

/// Runs the hook: 0 with a decision (or none: allowed) on stdout; 2, which blocks the call,
/// when the input can't be read or the hook fails, so a broken input never lets a call through
/// (Claude Code lets a call run after any other exit status, a panic's included).
pub fn run() -> i32 {
    let member = std::env::args().nth(2).is_some_and(|event| event == FACTORY_TOOL_USE);
    std::panic::catch_unwind(|| answer(member)).unwrap_or(2)
}

fn answer(member: bool) -> i32 {
    let mut input = String::new();
    if let Err(e) = std::io::stdin().read_to_string(&mut input) {
        eprintln!("OpenIDEA: cannot read the hook input ({e}); the call is refused.");
        return 2;
    }
    let value: Value = match serde_json::from_str(&input) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("OpenIDEA: the hook input is not JSON ({e}); the call is refused.");
            return 2;
        }
    };
    if value.get("tool_name").and_then(Value::as_str).is_none() {
        eprintln!("OpenIDEA: the hook input names no tool; the call is refused.");
        return 2;
    }
    let refusal = if member {
        // Fail closed: a member whose factory can't be asked does nothing.
        match ask_gate(value) {
            Ok(answer) => answer,
            Err(e) => {
                eprintln!("OpenIDEA: the project's factory can't be asked ({e}); the call is refused. Try again.");
                return 2;
            }
        }
    } else {
        decide(&value)
    };
    if let Some(reason) = refusal {
        use std::io::Write;
        let mut out = std::io::stdout().lock();
        if writeln!(out, "{}", deny(&reason)).and_then(|()| out.flush()).is_err() {
            return 2;
        }
    }
    0
}

/// Why the member's factory refuses the call `input`, or `None` when it may run.
fn ask_gate(input: Value) -> Result<Option<String>, String> {
    let port = std::env::var(GATE_PORT_ENV).ok().and_then(|v| v.parse::<u16>().ok()).ok_or("no gate")?;
    let token = std::env::var(GATE_TOKEN_ENV).ok().filter(|t| !t.is_empty()).ok_or("no credential")?;
    let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| e.to_string())?;
    // An agent makes several calls at once, each with a hook of its own under one credential: with
    // the same id they would be one request to the gate.
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    let id = format!("{}-{}", std::process::id(), since.as_nanos());
    let call = json!({
        "jsonrpc": "2.0", "id": id, "method": "tools/call",
        "params": { "name": PERMIT_TOOL, "arguments": input },
    });
    let answer = runtime
        .block_on(async { tokio::time::timeout(GATE_TIMEOUT, crate::stdio::ask_private(port, token, &call)).await })
        .map_err(|_| "it did not answer in time".to_owned())??;
    gate_answer(&answer)
}

fn gate_answer(answer: &Value) -> Result<Option<String>, String> {
    let result = answer
        .get("result")
        .ok_or_else(|| answer.pointer("/error/message").and_then(Value::as_str).unwrap_or("no answer").to_owned())?;
    if result.get("isError").and_then(Value::as_bool) != Some(true) {
        return Ok(None);
    }
    let reason = result.pointer("/content/0/text").and_then(Value::as_str).filter(|t| !t.is_empty());
    Ok(Some(reason.unwrap_or("The factory refuses this call.").to_owned()))
}

/// Why the call `input` describes is refused, or `None` when it may run.
pub fn decide(input: &Value) -> Option<String> {
    let tool = input.get("tool_name").and_then(Value::as_str)?;
    if matches!(tool, "Agent" | "Task") {
        let kind = input.pointer("/tool_input/subagent_type").and_then(Value::as_str).unwrap_or("general-purpose");
        return (kind != "Explore").then(|| {
            format!(
                "In this session only Explore subagents run, for read-only research: a {kind} subagent could change \
                 files or run commands where the user doesn't watch. Use subagent_type \"Explore\", or do the work \
                 yourself through the IDE's tools."
            )
        });
    }
    let in_subagent = input.get("agent_id").and_then(Value::as_str).is_some_and(|id| !id.is_empty());
    let ide_tool = tool.strip_prefix("mcp__").and_then(|t| t.strip_prefix(SERVER)).and_then(|t| t.strip_prefix("__"));
    match ide_tool {
        Some(name) if in_subagent && !reads(name) => Some(format!(
            "Subagents in this session only read: {name} changes or runs something, which only the main agent does, \
             through the IDE where the user watches. Report what you found instead."
        )),
        _ => None,
    }
}

/// Whether the IDE tool `name` only reads (an unknown one, a plugin's, counts as changing things).
fn reads(name: &str) -> bool {
    descriptor(name).is_some_and(|d| matches!(d.kind, ToolKind::Read | ToolKind::Search))
}

/// Claude Code's answer that refuses the call with `reason`.
fn deny(reason: &str) -> Value {
    json!({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(tool: &str, input: Value, agent: Option<&str>) -> Value {
        let mut v = json!({ "hook_event_name": "PreToolUse", "tool_name": tool, "tool_input": input,
            "permission_mode": "bypassPermissions" });
        if let Some(agent) = agent {
            v["agent_id"] = json!(agent);
            v["agent_type"] = json!("Explore");
        }
        v
    }

    #[test]
    fn only_explore_subagents_start() {
        assert_eq!(decide(&call("Agent", json!({ "subagent_type": "Explore", "prompt": "find" }), None)), None);
        let refused = decide(&call("Agent", json!({ "subagent_type": "general-purpose" }), None)).unwrap();
        assert!(refused.contains("Explore") && refused.contains("general-purpose"), "{refused}");
        assert!(decide(&call("Task", json!({ "subagent_type": "my-writer" }), None)).is_some());
        // No type is the general-purpose default.
        assert!(decide(&call("Agent", json!({ "prompt": "do it" }), None)).is_some());
    }

    #[test]
    fn subagents_only_read_through_the_ides_tools() {
        let explore = Some("agent-1");
        for tool in
            ["replace_in_file", "create_new_file", "run_command", "build_project", "prepare_commit", "a_plugin_tool"]
        {
            let name = format!("mcp__OpenIDEA__{tool}");
            assert!(decide(&call(&name, json!({}), explore)).is_some(), "{tool}");
            // The main agent calls them freely.
            assert_eq!(decide(&call(&name, json!({}), None)), None, "{tool}");
        }
        for tool in ["read_file", "search_text", "find_references", "get_run_configurations"] {
            assert_eq!(decide(&call(&format!("mcp__OpenIDEA__{tool}"), json!({}), explore)), None, "{tool}");
        }
        // Other tools are not this hook's business.
        assert_eq!(decide(&call("Read", json!({ "file_path": "/a" }), explore)), None);
        assert_eq!(decide(&call("mcp__other__write", json!({}), explore)), None);
        assert_eq!(decide(&json!({})), None);
    }

    #[test]
    fn only_a_clear_answer_of_the_gate_lets_a_members_call_run() {
        let allowed = json!({ "result": { "content": [{ "type": "text", "text": "" }], "isError": false } });
        assert_eq!(gate_answer(&allowed), Ok(None));
        let refused = json!({ "result": { "content": [{ "type": "text", "text": "not yours" }], "isError": true } });
        assert_eq!(gate_answer(&refused), Ok(Some("not yours".into())));
        assert_eq!(gate_answer(&json!({ "error": { "code": -32001, "message": "gone" } })), Err("gone".into()));
        assert!(gate_answer(&json!({})).is_err());
        let entry = factory_settings_entry("/opt/openidea");
        assert_eq!(entry["matcher"], "*");
        assert_eq!(entry["hooks"][0]["command"], "\"/opt/openidea\" --agent-hook factory-tool-use");
    }

    #[test]
    fn the_answer_is_claude_codes_deny_decision() {
        let out = deny("no");
        assert_eq!(out["hookSpecificOutput"]["permissionDecision"], "deny");
        assert_eq!(out["hookSpecificOutput"]["hookEventName"], "PreToolUse");
        assert_eq!(out["hookSpecificOutput"]["permissionDecisionReason"], "no");
    }

    #[test]
    fn the_settings_run_this_executable_for_the_agent_and_ide_tools() {
        let entry = settings_entry("/Applications/Open IDEA.app/Contents/MacOS/openidea");
        assert_eq!(entry["matcher"], MATCHER);
        assert_eq!(
            entry["hooks"][0]["command"],
            "\"/Applications/Open IDEA.app/Contents/MacOS/openidea\" --agent-hook pre-tool-use"
        );
        assert!(request(&["openidea".into(), FLAG.into(), PRE_TOOL_USE.into()]));
        // What a shell would expand or end the quotes at is escaped.
        if !cfg!(windows) {
            assert_eq!(command("/opt/a$b/\"c`d\\e"), "\"/opt/a\\$b/\\\"c\\`d\\\\e\" --agent-hook pre-tool-use");
        }
        assert!(!request(&["openidea".into(), "--mcp-stdio".into()]));
    }
}
