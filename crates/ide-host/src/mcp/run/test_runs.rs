//! `run_tests`, `get_test_results` and `rerun_failed_tests`: tests run in the Run tool window
//! like the user's own runs, and their results are read from its test tree, which owns the
//! test frameworks' parsers and the reports read after a run. A start goes through the same
//! git guard and watch as `execute_run_configuration`.

use super::configs::{self, BuildErrors, ExecutionTarget};
use super::output::OutputCollector;
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{IdeError, IdeResult, RunId};
use ide_run::RunConfig;
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// How long a tool waits for its tests by default, and at most, in seconds: below Claude Code's
/// MCP tool timeout, so the tool answers itself; a longer run is read with `get_test_results`.
const DEFAULT_WAIT_SECS: i64 = 60;
const MAX_WAIT_SECS: i64 = 120;
/// How long the window may take to read a finished run's results (reports read after the exit).
const RESULTS_WAIT_MS: u32 = 20_000;
/// Longest results text returned; the window caps the list itself, this is the last guard.
const MAX_RESULT_CHARS: usize = 100_000;
/// What a started run printed: the tree does not show a compile error or a runner that would not start.
type Collector = Arc<Mutex<OutputCollector>>;
/// Run configuration parameter naming the Run tool window tab a rerun of failed tests replaces.
pub const RERUN_SESSION_PARAM: &str = "mcp.rerunSession";

pub fn tools() -> Vec<Tool> {
    vec![run_tests(), get_test_results(), rerun_failed_tests()]
}

/// The wait `asked` for: the default, at most [`MAX_WAIT_SECS`]; zero does not wait.
fn wait_for(asked: Option<i64>) -> IdeResult<Duration> {
    match asked {
        None => Ok(Duration::from_secs(DEFAULT_WAIT_SECS as u64)),
        Some(n) if n >= 0 => Ok(Duration::from_secs(n.min(MAX_WAIT_SECS) as u64)),
        Some(_) => Err(IdeError::invalid(format!("waitSeconds must be 0 to {MAX_WAIT_SECS}"))),
    }
}

/// The test tree is the Run tool window's: a project served without a window has none.
fn needs_test_tree(call: &Call) -> IdeResult<()> {
    call.needs_window()?;
    if !call.has_window() {
        return Err(IdeError::unavailable(format!(
            "{} needs the project open in a window: test results are read from its Run tool window",
            call.tool
        )));
    }
    Ok(())
}

/// Starts test configuration `config` in the Run tool window, as `execute_run_configuration`
/// starts a configuration: the git guard, the user's confirmation (not for OpenIDEA's own agent
/// sessions, whose agent asked already), the git watch, the before launch tasks.
async fn start(call: &Call, mut config: RunConfig, configs: &[RunConfig]) -> IdeResult<(RunId, Collector)> {
    if !config.extras.compound.is_empty() {
        return Err(IdeError::invalid(format!(
            "`{}` is a compound configuration: run its test configurations ({}) one by one",
            config.name,
            config.extras.compound.join(", ")
        )));
    }
    if let Some(worktree) = super::exec::caller_worktree(call) {
        super::exec::into_worktree(&mut config, call.root(), &worktree);
        config.extras.before_launch.clear();
    }
    let stored_env = config.env.clone();
    let cwd = config.cwd.as_deref().map_or_else(|| call.root().to_path_buf(), |p| call.root().join(p));
    super::git_guard::guard_config(call, &mut config).await?;
    if call.interactive_agent() {
        call.project().require_trust()?;
    } else {
        let detail = configs::confirmation_detail(&config, &call.display(&cwd), &stored_env, &[], configs);
        call.confirm(&config.name, Some(detail)).await?;
    }
    let watching = super::git_watch::begin(call).await?;
    let mut errors = BuildErrors::default();
    if let Some(reason) = configs::before_launch(call, &config, configs, &mut Vec::new(), &mut errors).await? {
        return Err(configs::execution_failed(&[errors.text(), Some(reason)]));
    }
    let config = match configs::resolve_jvm_application(call, config, &mut errors).await? {
        Ok(config) => config,
        Err(reason) => return Err(configs::execution_failed(&[errors.text(), Some(reason)])),
    };
    let collector = Arc::new(Mutex::new(OutputCollector::create(&config.name)?));
    let path = collector.lock().path.clone();
    let info = match configs::start_in_run_window(call, config, collector.clone()).await {
        Ok(info) => info,
        Err(e) => {
            let _ = std::fs::remove_file(&path);
            return Err(configs::execution_failed(&[errors.text(), Some(e.message)]));
        }
    };
    configs::mark_started(info.id);
    if let Some(watching) = watching {
        let (host, id) = (call.host(), info.id);
        watching.running(move || host.processes.list().iter().any(|r| r.id == id && r.running));
    }
    Ok((info.id, collector))
}

/// What the Run tool window reports for `runs` (empty: its latest run with tests).
async fn ask_results(call: &Call, runs: Vec<RunId>) -> IdeResult<Value> {
    let answer = call.ask_value(McpUiRequest::TestResults { runs, wait_ms: RESULTS_WAIT_MS }).await?;
    answer
        .as_deref()
        .and_then(|text| serde_json::from_str::<Value>(text).ok())
        .filter(|v| v.get("runs").is_some_and(Value::is_array))
        .ok_or_else(|| IdeError::internal("the Run tool window answered without test results"))
}

/// The results of finished runs `ids` as the tool answers them: one run's object, or `runs`
/// for several. A run without a single test result carries its output (a compile error, a
/// runner that would not start), which the tree does not show.
async fn finished_results(call: &Call, ids: &[RunId], outputs: Vec<Collector>) -> IdeResult<Value> {
    let mut answer = ask_results(call, ids.to_vec()).await?;
    let runs = answer.get_mut("runs").and_then(Value::as_array_mut).expect("checked by ask_results");
    for (run, output) in runs.iter_mut().zip(&outputs) {
        let total = run.pointer("/counts/total").and_then(Value::as_u64).unwrap_or(0);
        let output = output.lock();
        if total == 0 && !output.preview().trim().is_empty() {
            run["output"] = json!(super::agent::clean_output(output.preview()));
        }
    }
    for output in outputs {
        let _ = std::fs::remove_file(&output.lock().path);
    }
    Ok(single_or_all(answer))
}

/// One run's object when the answer has exactly one run, else the answer as it is.
fn single_or_all(mut answer: Value) -> Value {
    match answer.get_mut("runs").and_then(Value::as_array_mut) {
        Some(runs) if runs.len() == 1 => runs.pop().unwrap_or(Value::Null),
        _ => answer,
    }
}

/// `value` as the tool's text, cut to [`MAX_RESULT_CHARS`] with a note when longer.
fn bounded(value: Value) -> IdeResult<Output> {
    let text = serde_json::to_string(&value).map_err(|e| IdeError::internal(e.to_string()))?;
    if text.chars().count() <= MAX_RESULT_CHARS {
        return Ok(Output(text));
    }
    let cut = text.char_indices().nth(MAX_RESULT_CHARS).map_or(text.len(), |(i, _)| i);
    Ok(Output(format!(
        "{}\n<<<test results truncated: call get_test_results with the runId for one run, or read the failures \
         in the Run tool window>>>",
        &text[..cut]
    )))
}

/// Waits until every run of `ids` exited or `deadline` passed: whether all did.
async fn wait_all(call: &Call, ids: &[RunId], deadline: Instant) -> IdeResult<bool> {
    let mut all = true;
    for id in ids {
        match configs::wait_exit(call, *id, Some(deadline)).await? {
            Some(_) => configs::forget_started(*id),
            None => all = false,
        }
    }
    Ok(all)
}

fn still_running(ids: &[RunId]) -> Value {
    let ids: Vec<u32> = ids.iter().map(|id| id.0).collect();
    json!({
        "status": "running",
        "runIds": ids,
        "note": "The tests still run in the Run tool window. Call get_test_results with a runId to wait for its results.",
    })
}

fn run_tests() -> Tool {
    Tool::new(
        "run_tests",
        "Runs tests in the IDE's Run tool window, where the user watches them in the test tree, and returns \
structured results: per run its `status`, `counts` and the tests, failed ones first, each with `suite`, `test`, \
`status`, the failure `message` and its `location` (file and 1-based line) when the framework reports one.
Pass a test configuration's `configurationName` (from get_run_configurations), or `filePath` + `line` of a test or \
test file (from get_run_configurations with filePath) to run the tests there.
Waits up to `waitSeconds` for the tests to finish; if they still run, the result has `status: running` and the \
`runIds` to pass to get_test_results. After a fix, rerun_failed_tests runs the failed tests again.",
        |call| async move {
            needs_test_tree(&call)?;
            let target = configs::execution_target(
                call.opt_str("configurationName")?,
                call.opt_str("filePath")?,
                call.opt_i64("line")?,
            )?;
            let wait = wait_for(call.opt_i64("waitSeconds")?)?;
            let configs = configs::load_configs(&call).await?;
            let config = match &target {
                ExecutionTarget::ByName(name) => {
                    configs.iter().find(|c| c.name == *name).cloned().ok_or_else(|| {
                        IdeError::not_found(format!("Run configuration with name '{name}' not found."))
                    })?
                }
                ExecutionTarget::ByContext(file, line) => {
                    configs::config_from_code_location(&call, configs.clone(), file, *line).await?
                }
            };
            if !config.is_test {
                return Err(IdeError::invalid(format!(
                    "'{}' is not a test configuration, so its results have no test tree: run it with \
                     execute_run_configuration, or pick a test configuration from get_run_configurations",
                    config.name
                )));
            }
            let (id, output) = start(&call, config, &configs).await?;
            if !wait_all(&call, &[id], Instant::now() + wait).await? {
                return bounded(still_running(&[id]));
            }
            bounded(finished_results(&call, &[id], vec![output]).await?)
        },
    )
    .write()
    .param(Param::optional("configurationName", ParamType::String, "Name of the test configuration to run"))
    .param(Param::optional(
        "filePath",
        ParamType::String,
        "File path relative to the project root: runs the tests at `line` of it. Not with configurationName.",
    ))
    .param(Param::optional("line", ParamType::Integer, "1-based line in `filePath` of the test or test class to run"))
    .param(Param::optional(
        "waitSeconds",
        ParamType::Integer,
        "How long to wait for the tests (0 to 120, default 60; more is taken as 120)",
    ))
}

fn get_test_results() -> Tool {
    Tool::new(
        "get_test_results",
        "Returns the results of a test run in the IDE's Run tool window (one run_tests or rerun_failed_tests started, \
or one the user ran): its `status`, `counts` and the tests, failed ones first, with the failure `message` and \
`location`. Without `runId`, the latest run with tests. A run that still runs is waited for up to `waitSeconds`; \
its results so far have `finished: false`.",
        |call| async move {
            needs_test_tree(&call)?;
            let wait = match call.opt_i64("waitSeconds")? {
                None => Duration::from_secs(30),
                asked => wait_for(asked)?,
            };
            let run = match call.opt_i64("runId")? {
                Some(n) => Some(RunId(
                    u32::try_from(n).map_err(|_| IdeError::invalid("runId must be a run id from run_tests"))?,
                )),
                None => None,
            };
            if let Some(id) = run
                && configs::run_exit(&call.host(), id).is_none()
                && configs::wait_exit(&call, id, Some(Instant::now() + wait)).await?.is_some()
            {
                configs::forget_started(id);
            }
            bounded(single_or_all(ask_results(&call, run.into_iter().collect()).await?))
        },
    )
    .param(Param::optional(
        "runId",
        ParamType::Integer,
        "The run's id from run_tests or rerun_failed_tests; default: the latest run with tests",
    ))
    .param(Param::optional(
        "waitSeconds",
        ParamType::Integer,
        "How long to wait for a run that still runs (0 to 120, default 30)",
    ))
}

fn rerun_failed_tests() -> Tool {
    Tool::new(
        "rerun_failed_tests",
        "Reruns only the failed tests of a test run in the IDE's Run tool window (its Rerun Failed Tests), in the \
same tab, and returns the results as run_tests does. Without `runId`, the latest run with failed tests.",
        |call| async move {
            needs_test_tree(&call)?;
            let wait = wait_for(call.opt_i64("waitSeconds")?)?;
            let run = match call.opt_i64("runId")? {
                Some(n) => Some(RunId(
                    u32::try_from(n).map_err(|_| IdeError::invalid("runId must be a run id from run_tests"))?,
                )),
                None => None,
            };
            let answer = call.ask_value(McpUiRequest::RerunFailedTests { run }).await?;
            let (session, derived) = rerun_plan(answer.as_deref())?;
            let configs = configs::load_configs(&call).await?;
            let mut ids = Vec::new();
            let mut outputs = Vec::new();
            for (i, mut config) in derived.into_iter().enumerate() {
                // The first replaces the run's own tab, as the Run tool window's Rerun Failed Tests does.
                if i == 0 {
                    config.extras.params.insert(RERUN_SESSION_PARAM.into(), session.clone());
                }
                let (id, output) = start(&call, config, &configs).await?;
                ids.push(id);
                outputs.push(output);
            }
            if !wait_all(&call, &ids, Instant::now() + wait).await? {
                return bounded(still_running(&ids));
            }
            bounded(finished_results(&call, &ids, outputs).await?)
        },
    )
    .write()
    .param(Param::optional(
        "runId",
        ParamType::Integer,
        "The run whose failed tests to rerun; default: the latest run with failed tests",
    ))
    .param(Param::optional(
        "waitSeconds",
        ParamType::Integer,
        "How long to wait for the tests (0 to 120, default 60; more is taken as 120)",
    ))
}

/// The window's plan for a rerun: the tab it replaces and the configurations to start.
fn rerun_plan(answer: Option<&str>) -> IdeResult<(String, Vec<RunConfig>)> {
    let value: Value = answer
        .and_then(|text| serde_json::from_str(text).ok())
        .ok_or_else(|| IdeError::internal("the Run tool window answered without a rerun"))?;
    let session = value.get("session").and_then(Value::as_str).unwrap_or_default().to_owned();
    let configs: Vec<RunConfig> = serde_json::from_value(value.get("configs").cloned().unwrap_or(Value::Null))
        .map_err(|e| IdeError::internal(format!("the Run tool window answered an unreadable rerun: {e}")))?;
    if configs.is_empty() {
        return Err(IdeError::not_found("No failed tests to rerun"));
    }
    Ok((session, configs))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wait_stays_below_claude_codes_tool_timeout() {
        assert_eq!(wait_for(None).unwrap(), Duration::from_secs(60));
        assert_eq!(wait_for(Some(0)).unwrap(), Duration::ZERO);
        assert_eq!(wait_for(Some(600)).unwrap(), Duration::from_secs(120));
        assert!(wait_for(Some(-1)).is_err());
    }

    #[test]
    fn one_run_is_answered_as_itself() {
        let one = json!({ "runs": [{ "runId": 3, "status": "failed" }] });
        assert_eq!(single_or_all(one), json!({ "runId": 3, "status": "failed" }));
        let two = json!({ "runs": [{ "runId": 3 }, { "runId": 4 }] });
        assert_eq!(single_or_all(two.clone()), two);
    }

    #[test]
    fn long_results_are_cut_with_a_note() {
        let tests: Vec<Value> = (0..5000).map(|i| json!({ "test": format!("test number {i}") })).collect();
        let out = bounded(json!({ "tests": tests })).unwrap().0;
        assert!(out.chars().count() < MAX_RESULT_CHARS + 300, "{}", out.len());
        assert!(out.ends_with(">>>") && out.contains("test results truncated"));
        assert_eq!(bounded(json!({ "a": 1 })).unwrap().0, r#"{"a":1}"#);
    }

    #[test]
    fn a_rerun_needs_failed_tests() {
        let config = json!({
            "id": "vitest", "name": "vitest", "kind": "npm", "command": "npx", "args": ["vitest", "run", "-t", "x"],
            "cwd": null, "env": {}, "detected": true, "isTest": true, "debugAdapter": null,
        });
        let (session, configs) =
            rerun_plan(Some(&json!({ "session": "s3", "configs": [config] }).to_string())).unwrap();
        assert_eq!((session.as_str(), configs.len(), configs[0].args.len()), ("s3", 1, 4));
        let none = rerun_plan(Some(r#"{"session":"s3","configs":[]}"#)).unwrap_err();
        assert!(none.message.contains("No failed tests"), "{}", none.message);
        assert!(rerun_plan(None).is_err());
    }
}
