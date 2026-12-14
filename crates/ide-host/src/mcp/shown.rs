//! A session that works through the IDE acts in a window on the checkout it works in: its edits,
//! runs, terminal, browser and commit are carried out by that window. The checkouts of a project
//! each have a window of their own in the project's frame, which shows one of them at a time, so
//! a session keeps working while the frame shows another checkout. A checkout no window has yet
//! (a worktree just made for the session, or one whose window was closed while idle) gets its
//! window now, behind what the frame shows; the call waits for it. Only when no frame shows the
//! project at all does the call fail, with what the user can do.

use super::BackgroundProjects;
use crate::Host;
use crate::warm::WarmProjects;
use ide_core::{CancellationToken, IdeError};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// How long a call waits for a window on its checkout when none is being opened for it.
const WAIT: Duration = Duration::from_secs(20);
/// How long it waits for the window opened for it: a first open of a worktree indexes it.
const OPEN_WAIT: Duration = Duration::from_secs(90);
const POLL: Duration = Duration::from_millis(200);

/// Whether one of `roots` (the roots windows have open, with their attached projects) holds `cwd`.
fn holds(roots: &[PathBuf], cwd: &Path) -> bool {
    let cwd = dunce::canonicalize(cwd).unwrap_or_else(|_| cwd.to_path_buf());
    roots.iter().any(|root| {
        let root = dunce::canonicalize(root).unwrap_or_else(|_| root.clone());
        cwd.starts_with(&root)
    })
}

/// The roots windows have open now, whichever of them their frames show: not a parked checkout,
/// a background project or a LightEdit window.
fn shown_roots(host: &Host) -> Vec<PathBuf> {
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

/// The top of the working tree `cwd` is in (the folder with `.git`), else `cwd`.
fn checkout_root(cwd: &Path) -> PathBuf {
    cwd.ancestors().find(|dir| dir.join(".git").exists()).unwrap_or(cwd).to_path_buf()
}

/// Waits until a window has the checkout holding `cwd` (the session's working directory) open,
/// opening one behind the project's frame when none has; an error the agent can act on when no
/// window comes.
pub(crate) fn wait_until_shown(host: &Host, cwd: &Path, cancel: &CancellationToken) -> Result<(), String> {
    if holds(&shown_roots(host), cwd) {
        return Ok(());
    }
    let opening = host.open_checkout(&checkout_root(cwd));
    let until = Instant::now() + if opening { OPEN_WAIT } else { WAIT };
    loop {
        if holds(&shown_roots(host), cwd) {
            return Ok(());
        }
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled().message);
        }
        if Instant::now() >= until {
            return Err(if opening { not_opened(cwd) } else { not_shown(cwd) });
        }
        std::thread::sleep(POLL);
    }
}

fn not_shown(cwd: &Path) -> String {
    format!(
        "Not run: you work through the IDE in {}, and no window has that project open now. Stop and tell the user \
         in one line to open the project in the IDE (Switch to Session in Sessions does it), then wait for their \
         next message.",
        cwd.display()
    )
}

fn not_opened(cwd: &Path) -> String {
    format!(
        "Not run: the IDE is still opening {} for you to work in. Wait a little and call the tool again; if it \
         fails again, tell the user in one line that the IDE could not open that checkout.",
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
        // The window on the project has a session in the project, not one in its worktree.
        assert!(holds(std::slice::from_ref(&project), &project));
        assert!(!holds(std::slice::from_ref(&project), &worktree));
        // Moved onto the worktree, the window shows the worktree's session, and no longer the project's.
        assert!(holds(std::slice::from_ref(&worktree), &worktree));
        assert!(!holds(std::slice::from_ref(&worktree), &project));
        assert!(not_shown(&worktree).contains("Switch to Session"));
        assert!(not_opened(&worktree).contains("still opening"));
        // A session in a subfolder works in the checkout around it.
        std::fs::create_dir_all(worktree.join(".git")).unwrap();
        std::fs::create_dir_all(worktree.join("src")).unwrap();
        assert_eq!(checkout_root(&worktree.join("src")), worktree);
        assert_eq!(checkout_root(&project), project, "outside Git it is the folder itself");
    }
}
