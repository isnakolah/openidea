//! `git_create_branch` and `git_checkout`: the IDE's own New Branch and Checkout, the way an
//! agent moves between branches. They never discard or stash local changes and never open a
//! dialog: a checkout that local changes would block fails and says which files. As the IDE's
//! VCS writes, they are the user's side of the git watch: never reported as going round the
//! Commit window. `move_to_worktree` moves the calling session onto a branch in a worktree of
//! its own, so its work stays apart from the project's checkout and other sessions.

use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::{IdeError, IdeResult};
use ide_vcs::{CheckoutMode, CheckoutOptions, CheckoutOutcome};
use serde_json::json;
use std::path::PathBuf;

pub fn tools() -> Vec<Tool> {
    vec![git_create_branch(), git_checkout(), move_to_worktree()]
}

/// The repository root `repository` names (a folder inside it), or `None`: the project's own.
async fn repository(call: &Call) -> IdeResult<Option<PathBuf>> {
    let Some(raw) = call.opt_str("repository")?.filter(|r| !r.trim().is_empty()) else { return Ok(None) };
    let path = call.resolve_inside(&raw)?;
    let roots = crate::ops::vcs::vcs_roots(&call.host(), call.window()).await?;
    roots
        .into_iter()
        .map(|r| r.root.0)
        .filter(|root| path.starts_with(dunce::canonicalize(root).unwrap_or_else(|_| root.clone())))
        .max_by_key(|root| root.components().count())
        .map(Some)
        .ok_or_else(|| IdeError::not_found(format!("{raw} is in none of the project's repositories")))
}

/// A branch or revision name as given: refused when git would read it as an option.
fn name_arg(call: &Call, arg: &str) -> IdeResult<String> {
    let name = call.str(arg)?.trim().to_owned();
    if name.is_empty() || name.starts_with('-') {
        return Err(IdeError::invalid(format!("{arg} must be a branch name")));
    }
    Ok(name)
}

fn options() -> CheckoutOptions {
    CheckoutOptions { mode: CheckoutMode::Normal, ..Default::default() }
}

/// Why a checkout didn't switch, for the agent: `None` when it did.
fn refusal(outcome: &CheckoutOutcome, branch: &str) -> Option<String> {
    let list = |files: &[String]| {
        let shown: Vec<&str> = files.iter().take(20).map(String::as_str).collect();
        let more = files.len().saturating_sub(shown.len());
        if more > 0 { format!("{} and {more} more", shown.join(", ")) } else { shown.join(", ") }
    };
    match outcome {
        CheckoutOutcome::Done => None,
        CheckoutOutcome::LocalChanges { files } => Some(format!(
            "Not checked out: local changes to {} would be overwritten by '{branch}'. Nothing changed. Prepare a commit \
             of them (prepare_commit) or ask the user what to do with them.",
            list(files)
        )),
        CheckoutOutcome::UntrackedFiles { files, removed } => Some(format!(
            "Not checked out: '{branch}' would {} untracked files {}. Nothing changed. Ask the user what to do with them.",
            if *removed { "remove" } else { "overwrite" },
            list(files)
        )),
        CheckoutOutcome::LocalBranchAhead { local, remote } => Some(format!(
            "Not checked out: local branch '{local}' has commits that '{remote}' doesn't. Nothing changed. Check out \
             '{local}' instead, or ask the user."
        )),
        CheckoutOutcome::CheckedOutInWorktree { branch, path } => Some(format!(
            "Not checked out: '{branch}' is checked out in the worktree at {}. Nothing changed.",
            path.display()
        )),
        // Not reached without Smart Checkout, which this tool never uses.
        CheckoutOutcome::Conflicts { files } => {
            Some(format!("Checked out '{branch}', but these files have conflicts: {}", list(files)))
        }
        CheckoutOutcome::RestoreFailed { message } => Some(format!("Checked out '{branch}', but: {message}")),
    }
}

fn git_create_branch() -> Tool {
    Tool::new(
        "git_create_branch",
        "Creates a git branch in the project's repository, as the IDE's New Branch does, and checks it out unless \
`checkout` is false. Starts at `startPoint` (a branch, tag or commit) or at the current commit. Fails when the branch \
exists, or when local changes would block the checkout; it never discards, stashes or overwrites anything. This and \
git_checkout are how you move between branches; you cannot commit, merge or push.",
        |call| async move {
            let name = name_arg(&call, "name")?;
            let start = match call.opt_str("startPoint")?.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()) {
                Some(s) if s.starts_with('-') => return Err(IdeError::invalid("startPoint must be a revision")),
                other => other,
            };
            let checkout = call.flag("checkout", true)?;
            let repo = repository(&call).await?;
            let subject =
                if checkout { format!("Create and check out branch {name}") } else { format!("Create branch {name}") };
            call.confirm(&subject, start.as_ref().map(|s| format!("from {s}"))).await?;
            let outcome = crate::ops::vcs::vcs_create_branch(
                &call.host(),
                call.window(),
                repo,
                name.clone(),
                start.clone(),
                checkout,
                Some(false),
                None,
                checkout.then(options),
                None,
            )
            .await?;
            if outcome.created.is_none() {
                let why =
                    refusal(&outcome.checkout, &name).unwrap_or_else(|| format!("Branch '{name}' was not created."));
                return Err(IdeError::invalid(why));
            }
            let mut out = json!({ "created": name, "checkedOut": checkout });
            if let Some(start) = start {
                out["startPoint"] = start.into();
            }
            if let Some(why) = checkout.then(|| refusal(&outcome.checkout, &name)).flatten() {
                out["checkedOut"] = false.into();
                out["note"] = why.into();
            }
            Output::json(out)
        },
    )
    .write()
    .param(Param::required("name", ParamType::String, "The new branch's name"))
    .param(Param::optional(
        "startPoint",
        ParamType::String,
        "Branch, tag or commit to start at; default: the current commit",
    ))
    .param(Param::optional("checkout", ParamType::Boolean, "Check the new branch out (default true)"))
    .param(Param::optional(
        "repository",
        ParamType::String,
        "A folder of the repository, for a project with several; default: the project's repository",
    ))
}

/// How long a move waits for the session's turn to end.
const MOVE_WAIT: std::time::Duration = std::time::Duration::from_secs(30 * 60);

/// A worktree folder name for `branch`: its name with `/` and other separators as `-`.
fn folder_for(branch: &str) -> String {
    let name: String = branch
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '-' })
        .collect();
    name.trim_matches(['-', '.']).to_owned()
}

fn move_to_worktree() -> Tool {
    Tool::new(
        "move_to_worktree",
        "Moves your session into a worktree of its own on branch `branch` (created from `base`, by default the \
branch checked out now; checked out when it exists), in a folder beside the project, so this task's work stays apart \
from the project's checkout and from other sessions. The move happens once your current turn ends: end the turn \
after calling this, and your next message tells you where your files are. The IDE window follows when the user is \
looking at your session; otherwise your work goes on there in the background. Fails when your session already works \
in a worktree.",
        |call| async move {
            let task = call
                .caller_session
                .as_ref()
                .map(|s| s.task_id.clone())
                .ok_or_else(|| IdeError::invalid("only an agent session of the IDE can move to a worktree"))?;
            let branch = name_arg(&call, "branch")?;
            let folder = folder_for(&branch);
            if folder.is_empty() {
                return Err(IdeError::invalid("branch must be a branch name"));
            }
            let host = call.host();
            let agents = host.project(call.window())?.agents.clone();
            let session = agents.task_snapshot(&task).ok_or_else(|| IdeError::not_found("no such session"))?;
            if session.isolation != ide_agent::Isolation::Local {
                return Err(IdeError::invalid("your session already works in a worktree of its own"));
            }
            let base = match call.opt_str("base")?.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()) {
                Some(b) if b.starts_with('-') => return Err(IdeError::invalid("base must be a revision")),
                Some(b) => b,
                None => {
                    let root = call.root().to_path_buf();
                    host.blocking(move || ide_vcs::ref_state::ref_state(&root))
                        .await?
                        .and_then(|s| s.head_branch)
                        .map(|b| b.trim_start_matches("refs/heads/").to_owned())
                        .ok_or_else(|| IdeError::invalid("HEAD is detached: pass `base`"))?
                }
            };
            call.confirm(&format!("Move this session to a worktree on branch {branch}"), Some(format!("from {base}")))
                .await?;
            let (folder_at, branch_at, base_at) = (folder.clone(), branch.clone(), base.clone());
            tokio::spawn(async move {
                let until = std::time::Instant::now() + MOVE_WAIT;
                while std::time::Instant::now() < until {
                    let busy = agents.task_snapshot(&task).is_none_or(|t| {
                        matches!(
                            t.status,
                            ide_agent::AgentStatus::Starting
                                | ide_agent::AgentStatus::Running
                                | ide_agent::AgentStatus::NeedsInput
                        )
                    });
                    if !busy {
                        match agents.move_to_ticket_worktree(&task, &folder_at, &branch_at, &base_at).await {
                            Ok(_) => return,
                            // The turn ended a moment ago and the session is still settling.
                            Err(e) if e.message.contains("wait for the agent's turn") => {}
                            Err(e) => {
                                tracing::warn!(task, "moving the session to a worktree failed: {e}");
                                return;
                            }
                        }
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                }
            });
            Output::json(json!({ "branch": branch, "base": base, "folder": folder, "moves": "when this turn ends" }))
        },
    )
    .write()
    .param(Param::required("branch", ParamType::String, "The branch the worktree works on (created when missing)"))
    .param(Param::optional(
        "base",
        ParamType::String,
        "Where a new branch starts; default: the branch checked out now",
    ))
}

fn git_checkout() -> Tool {
    Tool::new(
        "git_checkout",
        "Checks out an existing git branch in the project's repository, as the IDE's Checkout does (a remote branch \
such as `origin/x` gets a local tracking branch). Fails, changing nothing, when local changes or untracked files \
would be overwritten; it never discards, stashes or merges them and never opens a dialog.",
        |call| async move {
            let branch = name_arg(&call, "branch")?;
            let repo = repository(&call).await?;
            call.confirm(&format!("Check out {branch}"), None).await?;
            let outcome = crate::ops::vcs::vcs_checkout(
                &call.host(),
                call.window(),
                repo,
                branch.clone(),
                false,
                Some(options()),
                None,
            )
            .await?;
            match refusal(&outcome, &branch) {
                None => Output::json(json!({ "checkedOut": branch })),
                Some(why) => Err(IdeError::invalid(why)),
            }
        },
    )
    .write()
    .param(Param::required("branch", ParamType::String, "The branch to check out (local, or remote like origin/x)"))
    .param(Param::optional(
        "repository",
        ParamType::String,
        "A folder of the repository, for a project with several; default: the project's repository",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Host, HostConfig};
    use serde_json::Value;
    use std::path::Path;
    use std::process::Command;
    use std::sync::Arc;

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = Command::new("git").current_dir(dir).args(args).output().unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    }

    struct Fixture {
        host: Arc<Host>,
        root: PathBuf,
        _temp: tempfile::TempDir,
    }

    impl Fixture {
        async fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let base = dunce::canonicalize(temp.path()).unwrap();
            let root = base.join("project");
            std::fs::create_dir_all(&root).unwrap();
            git(&root, &["init", "-q", "-b", "main"]);
            git(&root, &["config", "user.email", "t@example.com"]);
            git(&root, &["config", "user.name", "T"]);
            std::fs::write(root.join("a.txt"), "one\n").unwrap();
            git(&root, &["add", "."]);
            git(&root, &["commit", "-q", "-m", "one"]);
            let host =
                Arc::new(Host::new(HostConfig { local_data_dir: base.join("local"), ..HostConfig::for_test(&base) }));
            host.open_project("main", &root).unwrap();
            host.set_project_trust(&root, true, false).await.unwrap();
            Self { host, root, _temp: temp }
        }

        async fn run(&self, tool: &str, args: Value) -> IdeResult<Value> {
            let call = Call {
                client: "claude-code".into(),
                caller_session: Some(ide_agent::McpCallerSession {
                    is_automation_session: false,
                    task_automation_id: None,
                    in_scheduled_turn: false,
                    active_automation_id: None,
                    task_id: "t1".into(),
                    title: "t".into(),
                    provider: "Claude Code".into(),
                    branch: None,
                    cwd: self.root.clone(),
                    workbench: true,
                    factory: false,
                }),
                tool: tool.into(),
                host: self.host.clone(),
                root: self.host.project("main").unwrap().root.clone(),
                project: self.host.project("main").unwrap(),
                window: "main".into(),
                args,
                cancel: ide_core::CancellationToken::new(),
                confirm_wait_ms: Default::default(),
            };
            let handler = tools().into_iter().find(|t| t.metadata.name == tool).unwrap().handler;
            handler(call).await.map(|o| serde_json::from_str(&o.0).unwrap())
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn branches_are_created_and_checked_out_without_touching_local_changes() {
        let f = Fixture::new().await;
        let out = f.run("git_create_branch", json!({ "name": "feature" })).await.unwrap();
        assert_eq!(out, json!({ "created": "feature", "checkedOut": true }));
        assert_eq!(git(&f.root, &["branch", "--show-current"]), "feature");
        std::fs::write(f.root.join("a.txt"), "two\n").unwrap();
        git(&f.root, &["commit", "-qam", "two"]);
        // A local change the other branch would overwrite: refused, nothing changed.
        std::fs::write(f.root.join("a.txt"), "mine\n").unwrap();
        let error = f.run("git_checkout", json!({ "branch": "main" })).await.unwrap_err();
        assert!(error.message.contains("local changes to a.txt"), "{}", error.message);
        assert_eq!(git(&f.root, &["branch", "--show-current"]), "feature");
        assert_eq!(std::fs::read_to_string(f.root.join("a.txt")).unwrap(), "mine\n");
        std::fs::write(f.root.join("a.txt"), "two\n").unwrap();
        assert_eq!(f.run("git_checkout", json!({ "branch": "main" })).await.unwrap(), json!({ "checkedOut": "main" }));
        let exists = f.run("git_create_branch", json!({ "name": "feature", "checkout": false })).await;
        assert!(exists.is_err());
        let option = f.run("git_checkout", json!({ "branch": "--orphan" })).await.unwrap_err();
        assert!(option.message.contains("branch name"), "{}", option.message);
        f.host.close_project("main");
    }

    #[test]
    fn a_blocked_checkout_names_the_files() {
        let files: Vec<String> = (0..25).map(|i| format!("f{i}")).collect();
        let why = refusal(&CheckoutOutcome::LocalChanges { files }, "main").unwrap();
        assert!(why.contains("f19 and 5 more") && why.contains("Nothing changed"), "{why}");
        assert!(refusal(&CheckoutOutcome::Done, "main").is_none());
    }
}
