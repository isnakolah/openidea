//! Where a session whose worktree was removed carries on ([`ResumePlace`]): what each place
//! would do, for the Sessions pane to say, and moving the session there.

use crate::model::{Isolation, ResumeOptions, ResumePlace};
use crate::worktree::{self, discover, slugify};
use ide_core::{IdeError, IdeResult};
use ide_vcs::Repo;
use std::path::{Path, PathBuf};

/// A task whose worktree was removed, as [`options`] and [`resume`] read it.
pub(crate) struct Removed<'a> {
    pub root: &'a Path,
    pub worktrees: &'a Path,
    pub old_cwd: &'a Path,
    pub task_id: &'a str,
    pub title: &'a str,
    pub branch: Option<&'a str>,
    pub base: Option<&'a str>,
}

/// Where the session ended up.
pub(crate) struct Moved {
    pub isolation: Isolation,
    pub cwd: PathBuf,
    pub branch: Option<String>,
    pub base: Option<String>,
    pub base_commit: Option<String>,
    /// Told to the agent once, with the next message: where its files are now.
    pub note: String,
}

fn repo(root: &Path) -> IdeResult<Repo> {
    discover(root)?.ok_or_else(|| IdeError::unavailable(format!("{} is not in a git repository", root.display())))
}

fn branch_exists(repo: &Repo, branch: &str) -> bool {
    repo.has_rev(&format!("refs/heads/{branch}")).unwrap_or(false)
}

/// The worktree folder `old_cwd` was in, under `worktrees`.
fn old_folder(worktrees: &Path, old_cwd: &Path) -> Option<PathBuf> {
    let canon = dunce::canonicalize(worktrees).unwrap_or_else(|_| worktrees.to_path_buf());
    let rel = old_cwd.strip_prefix(&canon).or_else(|_| old_cwd.strip_prefix(worktrees)).ok()?;
    rel.components().next().map(|first| canon.join(first))
}

/// What each place would do for `r`.
pub(crate) fn options(r: &Removed<'_>) -> IdeResult<ResumeOptions> {
    let repo = repo(r.root)?;
    let info = repo.branch_info()?;
    let kept = r.branch.filter(|b| branch_exists(&repo, b));
    let target = r.base.filter(|b| repo.has_rev(b).unwrap_or(false)).map(str::to_owned).or(info.head.clone());
    let unmerged = match (kept, &target) {
        (Some(b), Some(t)) => repo.count_commits(t, b)?,
        _ => 0,
    };
    let folder = old_folder(r.worktrees, r.old_cwd);
    Ok(ResumeOptions {
        branch: r.branch.map(str::to_owned),
        branch_exists: kept.is_some(),
        unmerged,
        target,
        main_branch: info.head,
        main_dirty: u32::try_from(repo.status()?.len()).unwrap_or(u32::MAX),
        main_root: ide_core::IpcPath(repo.root().to_path_buf()),
        old_folder: folder.clone().map(ide_core::IpcPath),
        old_folder_free: folder.is_some_and(|f| !f.exists()),
        new_branch: format!("agent/{}", unique_branch(&repo, &slugify(r.title))),
    })
}

fn stash_message(title: &str) -> String {
    format!("OpenIDEA: before resuming \u{201c}{title}\u{201d}")
}

fn unique_branch(repo: &Repo, slug: &str) -> String {
    if !branch_exists(repo, &format!("agent/{slug}")) {
        return slug.to_owned();
    }
    (2..).map(|n| format!("{slug}-{n}")).find(|s| !branch_exists(repo, &format!("agent/{s}"))).expect("unbounded")
}

/// Shelves the project checkout's uncommitted files as stash `message` (`confirm`: the user
/// agreed) before a branch change there; refuses without it.
pub(crate) fn shelve(repo: &Repo, message: &str, confirm: bool) -> IdeResult<()> {
    if repo.status()?.is_empty() {
        return Ok(());
    }
    if !confirm {
        return Err(IdeError::invalid("the main checkout has uncommitted changes"));
    }
    repo.stash_push(Some(message), true, false, &[])
}

/// Checks out `branch` in the project's checkout when it is on another, shelving first.
pub(crate) fn switch_to(repo: &Repo, branch: &str, message: &str, confirm: bool) -> IdeResult<()> {
    if repo.branch_info()?.head.as_deref() == Some(branch) {
        return Ok(());
    }
    if !confirm {
        return Err(IdeError::invalid(format!("the main checkout is not on {branch}")));
    }
    shelve(repo, message, confirm)?;
    repo.checkout(branch, false)
}

/// Moves the session to `place`. A change to the project's checkout needs `confirm`.
pub(crate) fn resume(r: &Removed<'_>, place: ResumePlace, confirm: bool) -> IdeResult<Moved> {
    let repo = repo(r.root)?;
    let kept = r.branch.filter(|b| branch_exists(&repo, b));
    let target = r.base.filter(|b| repo.has_rev(b).unwrap_or(false)).map(str::to_owned).or(repo.branch_info()?.head);
    let unmerged = match (kept, &target) {
        (Some(b), Some(t)) => repo.count_commits(t, b)?,
        _ => 0,
    };
    let old = r.old_cwd.display();
    match place {
        ResumePlace::OldWorktree => {
            let branch = kept.ok_or_else(|| IdeError::invalid("its branch was deleted"))?;
            let c = worktree::restore_for_task(r.root, r.worktrees, r.old_cwd, r.task_id, branch)?;
            let note = format!(
                "Your worktree was removed and has been recreated from branch `{branch}` at {}. Paths from before are the same{}.",
                c.cwd.display(),
                if c.cwd == r.old_cwd { "" } else { " relative to it" }
            );
            Ok(Moved {
                isolation: Isolation::Worktree,
                cwd: c.cwd,
                branch: Some(c.branch),
                base: r.base.map(str::to_owned),
                base_commit: None,
                note,
            })
        }
        ResumePlace::NewWorktree => {
            let from = kept.map(str::to_owned).or(target).ok_or_else(|| IdeError::invalid("nothing to start from"))?;
            let c = worktree::create_for_task(r.root, r.worktrees, r.task_id, r.title, Some(&from), None)?;
            let note = format!(
                "Your old worktree {old} was removed. You now work in a new worktree at {} on branch `{}`, started from `{from}`; files keep their paths relative to it.",
                c.cwd.display(),
                c.branch
            );
            Ok(Moved {
                isolation: Isolation::Worktree,
                cwd: c.cwd,
                branch: Some(c.branch),
                base: Some(c.base),
                base_commit: Some(c.base_commit),
                note,
            })
        }
        ResumePlace::MainCheckout => {
            let on = match kept.filter(|_| unmerged > 0) {
                Some(branch) => branch.to_owned(),
                None => target.clone().ok_or_else(|| IdeError::invalid("the main checkout has no branch"))?,
            };
            switch_to(&repo, &on, &stash_message(r.title), confirm)?;
            let (head, commit) = worktree::head_of(r.root)?;
            let note = format!(
                "Your worktree {old} was removed. You now work in the main checkout at {} on `{head}`{}; files keep their paths relative to it.",
                r.root.display(),
                if unmerged == 0 { ", where your work was merged" } else { "" }
            );
            Ok(Moved {
                isolation: Isolation::Local,
                cwd: r.root.to_path_buf(),
                branch: None,
                base: Some(head),
                base_commit: Some(commit),
                note,
            })
        }
        ResumePlace::NewBranch => {
            let from = target.ok_or_else(|| IdeError::invalid("nothing to start from"))?;
            if !confirm {
                return Err(IdeError::invalid("starting a branch changes the main checkout"));
            }
            shelve(&repo, &stash_message(r.title), confirm)?;
            let name = format!("agent/{}", unique_branch(&repo, &slugify(r.title)));
            repo.create_branch(&name, Some(&from), true)?;
            let (head, commit) = worktree::head_of(r.root)?;
            let note = format!(
                "Your worktree {old} was removed. You now work in the main checkout at {} on a new branch `{name}` from `{from}`{}; files keep their paths relative to it.",
                r.root.display(),
                if unmerged > 0 { ", without the commits that stay on your old branch" } else { "" }
            );
            Ok(Moved {
                isolation: Isolation::Local,
                cwd: r.root.to_path_buf(),
                branch: None,
                base: Some(head),
                base_commit: Some(commit),
                note,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git(dir: &Path, args: &[&str]) {
        let ok = std::process::Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"])
            .args(["-c", "core.autocrlf=false"])
            .args(args)
            .current_dir(dir)
            .status()
            .unwrap()
            .success();
        assert!(ok, "git {args:?}");
    }

    struct Fixture {
        _tmp: tempfile::TempDir,
        repo: PathBuf,
        worktrees: PathBuf,
        old_cwd: PathBuf,
        branch: String,
    }

    const ID: &str = "0123abcdffff";

    /// A project on `main` with a session whose worktree made one commit and was removed.
    fn removed_session() -> Fixture {
        let tmp = tempfile::tempdir().unwrap();
        let repo = dunce::canonicalize(tmp.path()).unwrap().join("repo");
        let worktrees = repo.with_extension("worktrees");
        std::fs::create_dir(&repo).unwrap();
        git(&repo, &["init", "-q", "-b", "main"]);
        std::fs::write(repo.join("a.txt"), "one\n").unwrap();
        git(&repo, &["add", "."]);
        git(&repo, &["commit", "-q", "-m", "init"]);
        let c = worktree::create_for_task(&repo, &worktrees, ID, "Harden login", Some("main"), None).unwrap();
        std::fs::write(c.cwd.join("b.txt"), "two\n").unwrap();
        worktree::remove_for_task(&repo, &worktrees, &c.cwd, ID, Some(&c.branch), Some("main"), Some("work")).unwrap();
        Fixture { _tmp: tmp, repo, worktrees, old_cwd: c.cwd, branch: c.branch }
    }

    impl Fixture {
        fn removed(&self) -> Removed<'_> {
            Removed {
                root: &self.repo,
                worktrees: &self.worktrees,
                old_cwd: &self.old_cwd,
                task_id: ID,
                title: "Harden login",
                branch: Some(&self.branch),
                base: Some("main"),
            }
        }
        fn head(&self) -> String {
            worktree::head_of(&self.repo).unwrap().0
        }
    }

    #[test]
    fn the_options_say_what_each_place_would_do() {
        let f = removed_session();
        std::fs::write(f.repo.join("dirty.txt"), "x").unwrap();
        let o = options(&f.removed()).unwrap();
        assert!(o.branch_exists && o.old_folder_free);
        assert_eq!((o.unmerged, o.main_dirty), (1, 1));
        assert_eq!((o.target.as_deref(), o.main_branch.as_deref()), (Some("main"), Some("main")));
        assert_eq!(o.new_branch, "agent/harden-login");
    }

    #[test]
    fn the_main_checkout_changes_only_once_the_user_agrees() {
        let f = removed_session();
        std::fs::write(f.repo.join("dirty.txt"), "x").unwrap();
        assert!(resume(&f.removed(), ResumePlace::MainCheckout, false).is_err());
        assert_eq!(f.head(), "main");

        let moved = resume(&f.removed(), ResumePlace::MainCheckout, true).unwrap();
        assert_eq!(moved.isolation, Isolation::Local);
        assert_eq!(moved.cwd, f.repo);
        assert_eq!(f.head(), f.branch, "its unmerged work is checked out");
        assert!(!f.repo.join("dirty.txt").exists(), "the user's file was shelved");
        assert!(moved.note.contains(&f.branch));
    }

    #[test]
    fn its_old_worktree_comes_back_and_a_new_branch_leaves_its_commits_behind() {
        let f = removed_session();
        let moved = resume(&f.removed(), ResumePlace::OldWorktree, false).unwrap();
        assert_eq!((moved.isolation, moved.cwd.clone()), (Isolation::Worktree, f.old_cwd.clone()));
        assert!(f.old_cwd.join("b.txt").is_file());

        let g = removed_session();
        let moved = resume(&g.removed(), ResumePlace::NewBranch, true).unwrap();
        assert_eq!(g.head(), "agent/harden-login");
        assert!(!g.repo.join("b.txt").exists());
        assert!(moved.note.contains("stay on your old branch"));
    }

    #[test]
    fn a_new_worktree_starts_from_the_sessions_branch() {
        let f = removed_session();
        let moved = resume(&f.removed(), ResumePlace::NewWorktree, false).unwrap();
        assert_eq!(moved.isolation, Isolation::Worktree);
        assert_ne!(moved.cwd, f.old_cwd);
        assert!(moved.cwd.join("b.txt").is_file());
        assert_ne!(moved.branch.as_deref(), Some(f.branch.as_str()));
    }
}
