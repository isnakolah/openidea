//! Local git work for pull requests: checking out a pull request's branch and pushing the
//! current branch before one is created.

use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_vcs::Repo;
use std::path::Path;

/// The repository of `root`, free to execute: the host runs these only in a trusted project.
fn trusted_repo(root: &Path) -> IdeResult<Repo> {
    let repo = Repo::discover(root)?.ok_or_else(|| IdeError::invalid("not a git repository"))?;
    repo.set_execution_allowed(true);
    Ok(repo)
}

/// The refspec that fetches `branch` of `remote` into its remote-tracking branch.
pub fn branch_refspec(remote: &str, branch: &str) -> String {
    format!("+refs/heads/{branch}:refs/remotes/{remote}/{branch}")
}

fn check_branch(branch: &str) -> IdeResult<()> {
    let ok = !branch.is_empty()
        && !branch.starts_with('-')
        && !branch.contains("..")
        && !branch.chars().any(|c| c.is_whitespace() || matches!(c, '~' | '^' | ':' | '?' | '*' | '[' | '\\'));
    if ok { Ok(()) } else { Err(IdeError::invalid(format!("`{branch}` is not a branch name"))) }
}

/// Fetches `branch` from `remote` and switches to it: the local branch of that name when there
/// is one (fast-forwarded by the checkout), else a new one tracking the remote branch.
pub fn checkout_branch(
    root: &Path,
    remote: &str,
    branch: &str,
    cancel: &CancellationToken,
    on_output: &dyn Fn(String),
) -> IdeResult<()> {
    check_branch(branch)?;
    let repo = trusted_repo(root)?;
    repo.fetch_refspecs(remote, &[branch_refspec(remote, branch)], cancel, on_output)?;
    let (current, _) = repo.head()?;
    if current.as_deref() == Some(branch) {
        on_output(format!("Already on {branch}"));
        return Ok(());
    }
    let has_local = repo.has_commit(&format!("refs/heads/{branch}"));
    if has_local {
        repo.checkout(branch, false)?;
    } else {
        repo.checkout(&format!("{remote}/{branch}"), false)?;
    }
    on_output(format!("Switched to {branch}"));
    Ok(())
}

/// Fetches `branch` of `remote` into its remote-tracking branch, leaving the working tree and
/// the local branches alone (to read a pull request's files without checking it out).
pub fn fetch_branch(root: &Path, remote: &str, branch: &str, cancel: &CancellationToken) -> IdeResult<()> {
    check_branch(branch)?;
    trusted_repo(root)?.fetch_refspecs(remote, &[branch_refspec(remote, branch)], cancel, &|_| {})
}

/// Whether `commit` is in the local object database.
pub fn has_commit(root: &Path, commit: &str) -> bool {
    trusted_repo(root).is_ok_and(|r| r.has_commit(commit))
}

/// The current branch of `root`; an error when HEAD is detached.
pub fn current_branch(root: &Path) -> IdeResult<String> {
    let repo = trusted_repo(root)?;
    repo.head()?.0.ok_or_else(|| IdeError::invalid("HEAD is detached: check out a branch first"))
}

/// Pushes the current branch, setting its upstream.
pub fn push_current(root: &Path, cancel: &CancellationToken, on_output: &dyn Fn(String)) -> IdeResult<()> {
    trusted_repo(root)?.push(false, true, cancel, on_output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fetches_into_the_remote_tracking_branch() {
        assert_eq!(
            branch_refspec("origin", "feature/CRT-1-x"),
            "+refs/heads/feature/CRT-1-x:refs/remotes/origin/feature/CRT-1-x"
        );
    }

    #[test]
    fn refuses_odd_branch_names() {
        assert!(check_branch("feature/CRT-1-x").is_ok());
        for b in ["", "-x", "a..b", "a b", "a:b", "a~1"] {
            assert!(check_branch(b).is_err(), "{b}");
        }
    }
}
