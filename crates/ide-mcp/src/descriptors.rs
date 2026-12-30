//! How a client shows a call of a built-in tool: its kind, the file and line it is about, a
//! short title and the IDE window it happens in. One table, read by the agent drivers (Claude
//! Code's `mcp__OpenIDEA__*` calls become edits, reads and runs) and by `tools/list` (the core
//! tools are never deferred behind a client's tool search).

/// What a call does, as an ACP tool call kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToolKind {
    Read,
    Edit,
    Delete,
    Move,
    Search,
    Execute,
    Fetch,
    Other,
}

impl ToolKind {
    /// The ACP `kind` value.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Edit => "edit",
            Self::Delete => "delete",
            Self::Move => "move",
            Self::Search => "search",
            Self::Execute => "execute",
            Self::Fetch => "fetch",
            Self::Other => "other",
        }
    }
}

/// The IDE window a call happens in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    Editor,
    Build,
    Run,
    Commit,
    Debug,
    Find,
    Problems,
    Project,
    Git,
    Http,
    Database,
    /// The editor's built-in web preview.
    Preview,
    /// The Terminal tool window.
    Terminal,
    /// The built-in browser's editor tab.
    Browser,
    /// The live game's editor tab.
    Game,
    /// The agent's own conversation: workflow cards and the session's stage. The conversation
    /// shows the card, not the call.
    Workflow,
    /// None of the IDE's windows (settings, automations, the dev container).
    None,
}

impl Surface {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Editor => "editor",
            Self::Build => "build",
            Self::Run => "run",
            Self::Commit => "commit",
            Self::Debug => "debug",
            Self::Find => "find",
            Self::Problems => "problems",
            Self::Project => "project",
            Self::Git => "git",
            Self::Http => "http",
            Self::Database => "database",
            Self::Preview => "preview",
            Self::Terminal => "terminal",
            Self::Browser => "browser",
            Self::Game => "game",
            Self::Workflow => "workflow",
            Self::None => "none",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ToolDescriptor {
    pub name: &'static str,
    pub kind: ToolKind,
    /// The argument naming the file the call is about (a string, or a list whose first item counts).
    pub path_arg: Option<&'static str>,
    /// The argument holding the 1-based line in that file.
    pub line_arg: Option<&'static str>,
    /// A short title; `{arg}` stands for that argument's value (a path one shown relative to
    /// the working directory), and is left out with the space before it when the call has none.
    pub title: &'static str,
    pub surface: Surface,
    /// Always in the client's prompt (`_meta["anthropic/alwaysLoad"]`), not deferred behind its
    /// tool search: the tools an agent working through the IDE edits, runs and commits with. See
    /// [`up_front`] for the game's.
    pub core: bool,
}

const fn d(
    name: &'static str,
    kind: ToolKind,
    path_arg: Option<&'static str>,
    line_arg: Option<&'static str>,
    title: &'static str,
    surface: Surface,
) -> ToolDescriptor {
    ToolDescriptor { name, kind, path_arg, line_arg, title, surface, core: false }
}

const fn core(mut t: ToolDescriptor) -> ToolDescriptor {
    t.core = true;
    t
}

use Surface as S;
use ToolKind as K;

/// Every built-in tool. `ide-host` tests that each tool it registers has an entry.
pub const DESCRIPTORS: &[ToolDescriptor] = &[
    // Files and the editor.
    d("get_workspace_roots", K::Read, None, None, "Workspace roots", S::None),
    d("read_file", K::Read, Some("file_path"), Some("offset"), "Read {file_path}", S::Editor),
    d("list_directory_tree", K::Read, Some("directoryPath"), None, "List {directoryPath}", S::Project),
    d("get_all_open_file_paths", K::Read, None, None, "Open editors", S::Editor),
    d("get_current_file", K::Read, None, None, "Current editor", S::Editor),
    core(d("open_file_in_editor", K::Read, Some("filePath"), Some("line"), "Open {filePath}", S::Editor)),
    core(d("replace_in_file", K::Edit, Some("file_path"), None, "Edit {file_path}", S::Editor)),
    core(d("apply_patch", K::Edit, None, None, "Apply patch", S::Editor)),
    core(d("create_new_file", K::Edit, Some("pathInProject"), None, "Create {pathInProject}", S::Editor)),
    core(d("show_preview", K::Read, Some("path"), None, "Preview {path}", S::Preview)),
    core(d("comment_reply", K::Other, None, None, "Reply in the thread", S::Editor)),
    core(d("rename_session", K::Other, None, None, "Rename the session to {title}", S::None)),
    core(d("workflow_card", K::Other, None, None, "Workflow card", S::Workflow)),
    core(d("workflow_stage", K::Other, None, None, "Stage {stage}", S::Workflow)),
    core(d("jira_read_issue", K::Read, None, None, "Read {key}", S::None)),
    core(d("jira_search", K::Search, None, None, "Search Jira for {jql}", S::None)),
    d("reformat_file", K::Edit, Some("files"), None, "Reformat {files}", S::Editor),
    d("optimize_imports", K::Edit, Some("files"), None, "Optimize imports in {files}", S::Editor),
    d("rename_refactoring", K::Edit, Some("pathInProject"), None, "Rename {symbolName} to {newName}", S::Editor),
    core(d("move_file", K::Move, Some("to"), None, "Move {from} to {to}", S::Project)),
    core(d("delete_file", K::Delete, Some("path"), None, "Delete {path}", S::Project)),
    // Search and code insight.
    d("search_text", K::Search, None, None, "Find \"{q}\"", S::Find),
    d("search_regex", K::Search, None, None, "Find /{q}/", S::Find),
    d("search_symbol", K::Search, None, None, "Find symbol {q}", S::Find),
    d("search_file", K::Search, None, None, "Find file {q}", S::Find),
    d("get_symbol_info", K::Read, Some("filePath"), Some("line"), "Symbol info in {filePath}", S::Editor),
    d("find_references", K::Search, Some("filePath"), Some("line"), "Find usages in {filePath}", S::Find),
    d("find_implementations", K::Search, Some("filePath"), Some("line"), "Find implementations in {filePath}", S::Find),
    d("get_call_hierarchy", K::Search, Some("filePath"), Some("line"), "Call hierarchy in {filePath}", S::Find),
    d("get_type_hierarchy", K::Search, Some("filePath"), Some("line"), "Type hierarchy in {filePath}", S::Find),
    d("check_files", K::Read, Some("filePaths"), None, "Check {filePaths}", S::Problems),
    d("get_file_problems", K::Read, Some("filePath"), None, "Problems in {filePath}", S::Problems),
    d("get_project_problems", K::Read, None, None, "Project problems", S::Problems),
    // Build and run.
    core(d("build_project", K::Execute, None, None, "Build project", S::Build)),
    core(d("get_run_configurations", K::Read, None, None, "Run configurations", S::Run)),
    core(d("execute_run_configuration", K::Execute, None, None, "Run {configurationName}", S::Run)),
    core(d("run_command", K::Execute, None, None, "Run {command}", S::Run)),
    core(d("wait_for_run", K::Execute, None, None, "Wait for {name}", S::Run)),
    core(d("read_run_output", K::Read, None, None, "Output of {name}", S::Run)),
    d("get_run_status", K::Read, None, None, "Run status", S::Run),
    d("list_runs", K::Read, None, None, "Runs", S::Run),
    d("send_run_input", K::Execute, None, None, "Input to {name}", S::Run),
    d("stop_run", K::Execute, None, None, "Stop {name}", S::Run),
    d("agent_exec", K::Execute, None, None, "Run {command}", S::Run),
    d("agent_exec_status", K::Read, None, None, "Command status", S::Run),
    d("agent_exec_stop", K::Execute, None, None, "Stop command", S::Run),
    core(d("terminal_run", K::Execute, None, None, "Run {command} in the terminal", S::Terminal)),
    core(d("terminal_read", K::Read, None, None, "Read terminal {tab}", S::Terminal)),
    // Tests, in the Run tool window's test tree.
    core(d(
        "run_tests",
        K::Execute,
        Some("filePath"),
        Some("line"),
        "Run tests {configurationName} {filePath}",
        S::Run,
    )),
    core(d("get_test_results", K::Read, None, None, "Test results", S::Run)),
    core(d("rerun_failed_tests", K::Execute, None, None, "Rerun failed tests", S::Run)),
    // Version control.
    d("get_repositories", K::Read, None, None, "Repositories", S::Git),
    d("git_status", K::Read, None, None, "Git status", S::Git),
    d("git_diff", K::Read, Some("filePath"), None, "Diff {filePath}", S::Git),
    d("set_git_log_filter", K::Other, None, None, "Filter the Git Log", S::Git),
    core(d("git_create_branch", K::Other, None, None, "New branch {name}", S::Git)),
    core(d("git_checkout", K::Other, None, None, "Check out {branch}", S::Git)),
    core(d("move_to_worktree", K::Other, None, None, "Move to a worktree on {branch}", S::Git)),
    core(d("prepare_commit", K::Other, None, None, "Prepare commit", S::Commit)),
    core(d("prepare_push", K::Other, None, None, "Prepare push", S::Git)),
    // HTTP Client.
    d("http_list_requests", K::Read, Some("path"), None, "HTTP requests in {path}", S::Http),
    d("http_run_request", K::Fetch, Some("path"), None, "Send request {index} of {path}", S::Http),
    d("list_endpoints", K::Read, None, None, "Endpoints {query}", S::Http),
    d("get_request_details", K::Read, None, None, "Request details", S::Http),
    d("send_request", K::Fetch, None, None, "{method} {path}", S::Http),
    d("run_flow", K::Execute, Some("path"), None, "Run flow {path}", S::Http),
    d("plan_flows", K::Other, None, None, "Plan flows", S::Http),
    d("propose_flow", K::Other, None, None, "Propose flow {title}", S::Http),
    d("save_flow_as_test", K::Edit, Some("path"), None, "Save {path} as a test", S::Http),
    // Database.
    d("list_database_connections", K::Read, None, None, "Database connections", S::Database),
    d("list_database_schemas", K::Read, None, None, "Database schemas", S::Database),
    d("list_schema_objects", K::Read, None, None, "Objects of {schema}", S::Database),
    d("get_database_object_description", K::Read, None, None, "Describe {objectName}", S::Database),
    d("execute_sql_query", K::Execute, None, None, "Run SQL query", S::Database),
    // Debugger.
    d("xdebug_start_debugger_session", K::Execute, None, None, "Debug {configurationName}", S::Debug),
    d("xdebug_get_debugger_status", K::Read, None, None, "Debugger status", S::Debug),
    d("xdebug_control_session", K::Execute, None, None, "Debugger: {action}", S::Debug),
    d("xdebug_run_to_line", K::Execute, Some("filePath"), Some("line"), "Run to {filePath}", S::Debug),
    d("xdebug_set_breakpoint", K::Other, Some("filePath"), Some("line"), "Breakpoint in {filePath}", S::Debug),
    d("xdebug_remove_breakpoint", K::Other, Some("filePath"), Some("line"), "Remove breakpoint", S::Debug),
    d("xdebug_list_breakpoints", K::Read, None, None, "Breakpoints", S::Debug),
    d("xdebug_get_threads", K::Read, None, None, "Threads", S::Debug),
    d("xdebug_get_stack", K::Read, None, None, "Stack", S::Debug),
    d("xdebug_get_console_output", K::Read, None, None, "Debug console", S::Debug),
    d("xdebug_get_frame_values", K::Read, None, None, "Frame values", S::Debug),
    d("xdebug_get_value_by_path", K::Read, None, None, "Variable value", S::Debug),
    d("xdebug_evaluate_expression", K::Read, None, None, "Evaluate {expression}", S::Debug),
    d("xdebug_set_variable", K::Other, None, None, "Set variable", S::Debug),
    // The built-in browser.
    d("browser_navigate", K::Fetch, None, None, "Opened {url}", S::Browser),
    d("browser_read", K::Read, None, None, "Read page", S::Browser),
    d("browser_find", K::Search, None, None, "Find \"{query}\" on the page", S::Browser),
    d("browser_click", K::Other, None, None, "Clicked {element}", S::Browser),
    d("browser_type", K::Other, None, None, "Typed into {element}", S::Browser),
    d("browser_screenshot", K::Read, None, None, "Screenshot", S::Browser),
    d("browser_console", K::Read, None, None, "Browser console", S::Browser),
    d("browser_network", K::Read, None, None, "Browser requests", S::Browser),
    d("browser_tabs", K::Read, None, None, "Browser tabs", S::Browser),
    d("browser_tab_new", K::Fetch, None, None, "Opened a new tab", S::Browser),
    d("browser_tab_select", K::Other, None, None, "Switched to tab {tab}", S::Browser),
    d("browser_tab_close", K::Other, None, None, "Closed a tab", S::Browser),
    d("browser_tab_request", K::Other, None, None, "Asked to use your tab", S::Browser),
    // The live game view.
    d("game_run", K::Execute, None, None, "Ran the game", S::Game),
    d("game_stop", K::Execute, None, None, "Stopped the game", S::Game),
    d("game_press", K::Other, None, None, "Played the game", S::Game),
    d("game_screenshot", K::Read, None, None, "Game screenshot", S::Game),
    d("game_output", K::Read, None, None, "Game output", S::Game),
    d("game_tree", K::Read, None, None, "Game scene tree", S::Game),
    d("game_node", K::Read, None, None, "Game node", S::Game),
    d("game_physics", K::Read, None, None, "Game physics", S::Game),
    d("game_performance", K::Read, None, None, "Game performance", S::Game),
    d("game_set", K::Other, None, None, "Changed the game", S::Game),
    d("game_call", K::Other, None, None, "Called a game method", S::Game),
    d("game_signals", K::Other, None, None, "Watched game signals", S::Game),
    d("game_input", K::Other, None, None, "Played the game", S::Game),
    d("game_time", K::Other, None, None, "Changed game time", S::Game),
    d("game_wait", K::Other, None, None, "Waited for the game", S::Game),
    d("game_scene", K::Other, None, None, "Opened a game scene", S::Game),
    d("game_record", K::Other, None, None, "Recorded the game", S::Game),
    d("game_eval", K::Execute, None, None, "Ran code in the game", S::Game),
    d("game_test", K::Execute, None, None, "Ran play tests", S::Game),
    d("game_export", K::Execute, None, None, "Exported a debug build", S::Game),
    // Dev containers.
    d("devcontainer_status", K::Read, None, None, "Dev container status", S::None),
    d("devcontainer_logs", K::Read, None, None, "Dev container logs", S::None),
    d("devcontainer_up", K::Execute, None, None, "Start dev container", S::None),
    d("devcontainer_exec", K::Execute, None, None, "Run {command} in the dev container", S::None),
    d("devcontainer_stop", K::Execute, None, None, "Stop dev container", S::None),
    // Automations.
    d("list_automations", K::Read, None, None, "Automations", S::None),
    d("save_automation", K::Other, None, None, "Save automation", S::None),
    d("control_automation", K::Other, None, None, "Automation: {action}", S::None),
    d("preview_automation_schedule", K::Read, None, None, "Preview schedule", S::None),
    d("schedule_next_run", K::Other, None, None, "Schedule next run", S::None),
    // Plugin tool windows.
    d("list_plugin_views", K::Read, None, None, "Plugin views", S::None),
    d("reveal_plugin_view", K::Read, None, None, "Show {viewId}", S::None),
];

/// The descriptor of built-in tool `name`.
pub fn descriptor(name: &str) -> Option<&'static ToolDescriptor> {
    DESCRIPTORS.iter().find(|t| t.name == name)
}

/// Whether tool `name` is in the client's prompt from the start. The game's tools are only in a
/// project that is a game.
pub fn up_front(name: &str, game: bool) -> bool {
    descriptor(name).is_some_and(|t| t.core || (game && t.surface == S::Game))
}

/// The places whose tools wait behind a client's tool search: a tool of the place, and the line
/// of the server's instructions that says it is there and what to search for.
pub const PLACES: [(&str, &str); 2] = [
    ("browser_navigate", " Browser, to test web pages: search for `browser` (browser_navigate, browser_read)."),
    ("send_request", " API requests and flows: search for `request` or `flow` (send_request, run_flow)."),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_unique_and_the_agent_tools_are_core() {
        let mut names: Vec<_> = DESCRIPTORS.iter().map(|t| t.name).collect();
        names.sort_unstable();
        let count = names.len();
        names.dedup();
        assert_eq!(names.len(), count, "a tool is described twice");
        for name in ["replace_in_file", "apply_patch", "create_new_file", "build_project", "prepare_commit"] {
            assert!(descriptor(name).is_some_and(|t| t.core), "{name}");
        }
        assert!(descriptor("search_regex").is_some_and(|t| !t.core));
        for name in ["browser_navigate", "browser_tab_request", "send_request", "propose_flow", "game_run"] {
            assert!(!up_front(name, false), "{name} waits for a search");
        }
        assert!(up_front("game_run", true) && up_front("game_export", true));
        assert!(!up_front("browser_navigate", true) && !up_front("a_plugin_tool", true));
        for (tool, line) in PLACES {
            assert!(!up_front(tool, false) && line.contains(tool), "{tool}");
            assert!(line.trim().chars().count() <= 90, "{line}");
        }
        assert_eq!(descriptor("replace_in_file").map(|t| (t.kind, t.path_arg)), Some((K::Edit, Some("file_path"))));
        assert_eq!(descriptor("run_command").map(|t| t.kind.as_str()), Some("execute"));
        assert!(descriptor("comment_reply").is_some_and(|t| t.core && t.kind == K::Other && t.path_arg.is_none()));
    }
}
