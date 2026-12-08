//! A session that works through the IDE acts in the window the user watches it in: its edits,
//! runs, changelist and commit show in a window on the checkout it works in (the project's, or
//! its worktree once the user moves the window there, "Retarget this window"). With no window on
//! that checkout (the window moved to another checkout, or never came to the task's worktree) its
//! calls wait a little for one, then fail with what the user can do, rather than act unseen in a
//! parked or background copy of the project.

use super::BackgroundProjects;
use crate::Host;
use crate::warm::WarmProjects;
use ide_core::{CancellationToken, IdeError};
use std::path::Path;
use std::time::{Duration, Instant};

/// How long a call waits for a window to show its checkout: a switch into a worktree the user
/// just asked for (starting the task, Show Here) takes a few seconds.
const WAIT: Duration = Duration::from_secs(20);
const POLL: Duration = Duration::from_millis(200);

/// Whether one of `roots` (the roots shown in windows, with their attached projects) holds `cwd`.
fn holds(roots: &[std::path::PathBuf], cwd: &Path) -> bool {
    let cwd = dunce::canonicalize(cwd).unwrap_or_else(|_| cwd.to_path_buf());
    roots.iter().any(|root| {
        let root = dunce::canonicalize(root).unwrap_or_else(|_| root.clone());
        cwd.starts_with(&root)
    })
}

/// The roots windows show now: not a parked checkout, a background project or a LightEdit window.
fn shown_roots(host: &Host) -> Vec<std::path::PathBuf> {
    let open: Vec<_> = host
        .projects
        .read()
        .iter()
        .filter(|(w, p)| !p.light && !BackgroundProjects::is_key(w) && !WarmProjects::is_key(w))
        .map(|(_, p)| p.root.clone())
        .collect();
    let attached: Vec<_> = open.iter().flat_map(|r| super::tool::attached_projects(r)).collect();
    open.into_iter().chain(attached).collect()
}

/// Waits until a window shows the checkout holding `cwd` (the session's working directory), up
/// to [`WAIT`]; an error the agent can act on when none does.
pub(crate) fn wait_until_shown(host: &Host, cwd: &Path, cancel: &CancellationToken) -> Result<(), String> {
    let until = Instant::now() + WAIT;
    loop {
        if holds(&shown_roots(host), cwd) {
            return Ok(());
        }
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled().message);
        }
        if Instant::now() >= until {
            return Err(not_shown(cwd));
        }
        std::thread::sleep(POLL);
    }
}

fn not_shown(cwd: &Path) -> String {
    format!(
        "Not run: you work through the IDE in {}, and no window shows that checkout now, so the user can't watch \
         this step. Stop and tell the user in one line to press Show Here in the session header (or Switch to \
         Session in Sessions) to move their window there, then wait for their next message.",
        cwd.display()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_checkout_is_shown_by_a_window_on_it_not_by_one_beside_it() {
        let tmp = tempfile::tempdir().unwrap();
        let project = tmp.path().join("app");
        let worktree = tmp.path().join("app.worktrees").join("fix");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::create_dir_all(&worktree).unwrap();
        // The window on the project shows a session in the project, not one in its worktree.
        assert!(holds(std::slice::from_ref(&project), &project));
        assert!(!holds(std::slice::from_ref(&project), &worktree));
        // Moved onto the worktree, the window shows the worktree's session, and no longer the project's.
        assert!(holds(std::slice::from_ref(&worktree), &worktree));
        assert!(!holds(std::slice::from_ref(&worktree), &project));
        assert!(not_shown(&worktree).contains("Show Here"));
    }
}
