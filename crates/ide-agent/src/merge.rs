//! Merge Back: lands a worktree session's branch on a branch of the project's own checkout
//! (fast-forward, squash or merge), or checks the branch out there instead, and then
//! removes the worktree. Conflicts stop it before anything changes unless the user chose to
//! resolve them in the main checkout.

use crate::model::{
    AgentMergeCommit, AgentMergeMode, AgentMergePreview, AgentMergeRequest, AgentMergeResult, Isolation,
};
use crate::resume::{self, Moved};
use crate::worktree::{self, discover};
use ide_core::{IdeError, IdeResult, IpcPath};
use ide_vcs::{ChangeKind, LogQuery, MergeOptions, MergeOutcome, Repo};
use std::path::Path;

/// The commits listed on the card at most.
const COMMITS_SHOWN: u32 = 50;

/// A worktree session, as Merge Back reads it.
pub(crate) struct Session<'a> {
    pub root: &'a Path,
    pub worktrees: &'a Path,
    pub cwd: &'a Path,
    pub task_id: &'a str,
    pub title: &'a str,
    pub branch: &'a str,
    /// The branch it was started from.
    pub base: Option<&'a str>,
}

fn repo(root: &Path) -> IdeResult<Repo> {
    discover(root)?.ok_or_else(|| IdeError::unavailable(format!("{} is not in a git repository", root.display())))
}

fn branch_exists(repo: &Repo, branch: &str) -> bool {
    repo.has_rev(&format!("refs/heads/{branch}")).unwrap_or(false)
}

/// The branch to land on unless the user picks another: the one checked out in the main
/// checkout, else the one the session started from.
fn default_target(repo: &Repo, s: &Session<'_>) -> IdeResult<Option<String>> {
    let head = repo.branch_info()?.head.filter(|h| h != s.branch && branch_exists(repo, h));
    Ok(head.or_else(|| s.base.filter(|b| *b != s.branch && branch_exists(repo, b)).map(str::to_owned)))
}

/// The squash commit's message: the commit's own subject when there is one commit, else the
/// session's title over the commits' subjects, oldest first.
pub(crate) fn squash_message(title: &str, commits: &[AgentMergeCommit]) -> String {
    match commits {
        [one] => one.summary.clone(),
        _ => {
            let mut out = title.trim().to_owned();
            if !commits.is_empty() {
                out.push_str("\n\n");
                let lines: Vec<String> = commits.iter().rev().map(|c| format!("- {}", c.summary)).collect();
                out.push_str(&lines.join("\n"));
            }
            out
        }
    }
}

/// The merge commit's message, in Git's own words, with the session's title below.
pub(crate) fn merge_message(title: &str, branch: &str, target: &str) -> String {
    format!("Merge branch '{branch}' into {target}\n\n{}", title.trim())
}

fn worktree_dirty(cwd: &Path) -> u32 {
    if !cwd.is_dir() {
        return 0;
    }
    discover(cwd)
        .ok()
        .flatten()
        .and_then(|wt| wt.status().ok())
        .map_or(0, |s| u32::try_from(s.len()).unwrap_or(u32::MAX))
}

/// What merging `s` into `target` (its default with `None`) would do.
pub(crate) fn preview(s: &Session<'_>, target: Option<&str>) -> IdeResult<AgentMergePreview> {
    let repo = repo(s.root)?;
    if !branch_exists(&repo, s.branch) {
        return Err(IdeError::not_found(format!("branch {} no longer exists", s.branch)));
    }
    let info = repo.branch_info()?;
    let default = default_target(&repo, s)?;
    let target = match target.filter(|t| branch_exists(&repo, t)) {
        Some(t) => t.to_owned(),
        None => default.clone().ok_or_else(|| IdeError::invalid("no branch to merge into"))?,
    };
    let mut others: Vec<ide_vcs::Branch> =
        repo.branches()?.into_iter().filter(|b| !b.remote && b.name != s.branch && b.name != target).collect();
    others.sort_by(|a, b| b.last_commit_ms.total_cmp(&a.last_commit_ms));
    let targets: Vec<String> = std::iter::once(target.clone()).chain(others.into_iter().map(|b| b.name)).collect();
    let query =
        LogQuery { range: Some(format!("{target}..{}", s.branch)), limit: COMMITS_SHOWN, ..LogQuery::default() };
    let commits: Vec<AgentMergeCommit> =
        repo.log(&query)?.into_iter().map(|c| AgentMergeCommit { short_id: c.short_id, summary: c.summary }).collect();
    let can_fast_forward = repo.count_commits(s.branch, &target)? == 0;
    let conflicts = if can_fast_forward { Some(Vec::new()) } else { repo.merge_conflicts(&target, s.branch).ok() };
    Ok(AgentMergePreview {
        branch: s.branch.to_owned(),
        squash_message: squash_message(s.title, &commits),
        merge_message: merge_message(s.title, s.branch, &target),
        target,
        targets,
        main_root: IpcPath(repo.root().to_path_buf()),
        main_branch: info.head,
        main_dirty: u32::try_from(repo.status()?.len()).unwrap_or(u32::MAX),
        commits,
        conflicts,
        can_fast_forward,
        uncommitted: worktree_dirty(s.cwd),
    })
}

/// Commits the worktree's uncommitted files to the session's branch, so they land too.
fn commit_worktree(s: &Session<'_>) -> IdeResult<()> {
    if !s.cwd.is_dir() {
        return Ok(());
    }
    let Some(wt) = discover(s.cwd)? else { return Ok(()) };
    if wt.status()?.is_empty() {
        return Ok(());
    }
    wt.stage(&[wt.root().to_path_buf()])?;
    wt.commit(s.title.trim(), false, false).map(drop)
}

/// Removes the session's worktree (keeping its branch) when it is still there. Everything in it was
/// committed before the merge: what was written since keeps it, with an error.
fn remove_worktree(s: &Session<'_>) -> IdeResult<bool> {
    if !s.cwd.exists() {
        return Ok(false);
    }
    worktree::nothing_uncommitted(&repo(s.cwd)?)?;
    worktree::remove_for_task(s.root, s.worktrees, s.cwd, s.task_id, None, None, None)?;
    Ok(true)
}

fn conflicted(repo: &Repo) -> Vec<String> {
    repo.status()
        .map(|all| all.into_iter().filter(|f| f.unstaged == Some(ChangeKind::Conflicted)).map(|f| f.rel_path).collect())
        .unwrap_or_default()
}

/// Does what `req` asks for `s`. With `same_branch` the session moves to the main checkout,
/// returned beside the result.
pub(crate) fn merge_back(s: &Session<'_>, req: &AgentMergeRequest) -> IdeResult<(AgentMergeResult, Option<Moved>)> {
    let repo = repo(s.root)?;
    if !branch_exists(&repo, s.branch) {
        return Err(IdeError::not_found(format!("branch {} no longer exists", s.branch)));
    }
    let head = repo.branch_info()?.head;
    let dirty = u32::try_from(repo.status()?.len()).unwrap_or(u32::MAX);
    if req.same_branch {
        return same_branch(s, &repo, head, dirty, req.confirm);
    }
    let target = req.target.as_str();
    if target == s.branch || !branch_exists(&repo, target) {
        return Err(IdeError::invalid(format!("can't merge into {target}")));
    }
    // Decision 2: a main checkout on another branch is switched only once the user agrees.
    if head.as_deref() != Some(target) && !req.confirm {
        return Ok((AgentMergeResult::NeedsConfirm { on: head, dirty }, None));
    }
    commit_worktree(s)?;
    let can_fast_forward = repo.count_commits(s.branch, target)? == 0;
    if req.mode == AgentMergeMode::FastForward && !can_fast_forward {
        return Err(IdeError::invalid(format!("{target} has commits {} lacks: squash or merge instead", s.branch)));
    }
    let predicted = if can_fast_forward { Some(Vec::new()) } else { repo.merge_conflicts(target, s.branch).ok() };
    if let Some(files) = predicted.as_ref().filter(|f| !f.is_empty())
        && !req.resolve_in_main
    {
        return Ok((AgentMergeResult::Conflicts { files: files.clone(), in_main: false }, None));
    }
    if head.as_deref() != Some(target) {
        resume::switch_to(&repo, target, &stash_message(s.title), true)?;
    }
    let message = req.message.as_deref().map(str::trim).filter(|m| !m.is_empty());
    let options = match req.mode {
        AgentMergeMode::FastForward => MergeOptions { ff_only: true, ..MergeOptions::default() },
        AgentMergeMode::Squash => MergeOptions { squash: true, ..MergeOptions::default() },
        AgentMergeMode::Merge => MergeOptions {
            no_ff: true,
            message: Some(message.map_or_else(|| merge_message(s.title, s.branch, target), str::to_owned)),
            ..MergeOptions::default()
        },
    };
    let branches = [s.branch.to_owned()];
    let mut outcome = repo.merge_attempt(&branches, &options, false)?;
    if let MergeOutcome::LocalChanges { files } = &outcome {
        if !req.confirm {
            let dirty = u32::try_from(files.len()).unwrap_or(u32::MAX);
            return Ok((AgentMergeResult::NeedsConfirm { on: Some(target.to_owned()), dirty }, None));
        }
        resume::shelve(&repo, &stash_message(s.title), true)?;
        outcome = repo.merge_attempt(&branches, &options, false)?;
    }
    let up_to_date = match outcome {
        MergeOutcome::Conflicts => {
            let files = predicted.filter(|f| !f.is_empty()).unwrap_or_else(|| conflicted(&repo));
            return Ok((AgentMergeResult::Conflicts { files, in_main: true }, None));
        }
        MergeOutcome::LocalChanges { .. } => {
            return Err(IdeError::invalid("local changes in the main checkout are in the way of the merge"));
        }
        MergeOutcome::AlreadyUpToDate => true,
        MergeOutcome::Squashed => {
            let commits = commits_between(&repo, target, s.branch)?;
            let text = message.map_or_else(|| squash_message(s.title, &commits), str::to_owned);
            repo.commit(&text, false, false)?;
            false
        }
        MergeOutcome::Done | MergeOutcome::ReadyToCommit => false,
    };
    let (removed, branch_deleted) = if req.remove_worktree {
        // The merge is done, so a worktree that has to stay is no error: it stays with its branch.
        match remove_worktree(s) {
            Ok(removed) => {
                // A squash leaves the branch's own commits off the target, but all of their changes are there.
                let landed = req.mode == AgentMergeMode::Squash || repo.count_commits(target, s.branch)? == 0;
                if landed {
                    repo.delete_branch(s.branch, true)?;
                }
                (removed, landed)
            }
            Err(e) => {
                tracing::warn!("merged {}, and its worktree stays: {}", s.branch, e.message);
                (false, false)
            }
        }
    } else {
        (false, false)
    };
    let result = if up_to_date {
        AgentMergeResult::UpToDate { removed, branch_deleted }
    } else {
        AgentMergeResult::Done { removed, branch_deleted }
    };
    Ok((result, None))
}

fn commits_between(repo: &Repo, target: &str, branch: &str) -> IdeResult<Vec<AgentMergeCommit>> {
    let query = LogQuery { range: Some(format!("{target}..{branch}")), limit: COMMITS_SHOWN, ..LogQuery::default() };
    Ok(repo.log(&query)?.into_iter().map(|c| AgentMergeCommit { short_id: c.short_id, summary: c.summary }).collect())
}

/// Decision 7, "same branch": the worktree goes, its branch is checked out in the main checkout,
/// and the session carries on there. Always asks first: it changes the main checkout's branch.
fn same_branch(
    s: &Session<'_>,
    repo: &Repo,
    head: Option<String>,
    dirty: u32,
    confirm: bool,
) -> IdeResult<(AgentMergeResult, Option<Moved>)> {
    if !confirm {
        return Ok((AgentMergeResult::NeedsConfirm { on: head, dirty }, None));
    }
    commit_worktree(s)?;
    let removed = remove_worktree(s)?;
    resume::switch_to(repo, s.branch, &stash_message(s.title), true)?;
    let (on, commit) = worktree::head_of(s.root)?;
    let note = format!(
        "Your worktree {} was removed. You now work in the main checkout at {} on your branch `{on}`; files keep their paths relative to it.",
        s.cwd.display(),
        s.root.display()
    );
    let moved = Moved {
        isolation: Isolation::Local,
        cwd: s.root.to_path_buf(),
        branch: None,
        base: s.base.map(str::to_owned).or(Some(on)),
        base_commit: Some(commit),
        note,
    };
    Ok((AgentMergeResult::Done { removed, branch_deleted: false }, Some(moved)))
}

fn stash_message(title: &str) -> String {
    format!("OpenIDEA: before merging back \u{201c}{title}\u{201d}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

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

    const ID: &str = "0123abcdffff";

    struct Fixture {
        _tmp: tempfile::TempDir,
        repo: PathBuf,
        worktrees: PathBuf,
        cwd: PathBuf,
        branch: String,
    }

    impl Fixture {
        fn session(&self) -> Session<'_> {
            Session {
                root: &self.repo,
                worktrees: &self.worktrees,
                cwd: &self.cwd,
                task_id: ID,
                title: "Harden login",
                branch: &self.branch,
                base: Some("main"),
            }
        }
        fn head(&self) -> String {
            worktree::head_of(&self.repo).unwrap().0
        }
        fn request(&self, mode: AgentMergeMode) -> AgentMergeRequest {
            AgentMergeRequest {
                target: "main".into(),
                mode,
                message: None,
                remove_worktree: true,
                same_branch: false,
                confirm: false,
                resolve_in_main: false,
            }
        }
    }

    /// A project on `main` with a session worktree that committed `b.txt` twice.
    fn session() -> Fixture {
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
        git(&c.cwd, &["add", "."]);
        git(&c.cwd, &["commit", "-q", "-m", "Rate limit sign-in"]);
        std::fs::write(c.cwd.join("b.txt"), "three\n").unwrap();
        git(&c.cwd, &["commit", "-q", "-am", "Lock accounts"]);
        Fixture { _tmp: tmp, repo, worktrees, cwd: c.cwd, branch: c.branch }
    }

    #[test]
    fn the_preview_lists_its_commits_and_what_merging_would_do() {
        let f = session();
        std::fs::write(f.cwd.join("c.txt"), "new").unwrap();
        std::fs::write(f.repo.join("dirty.txt"), "x").unwrap();
        let p = preview(&f.session(), None).unwrap();
        assert_eq!((p.target.as_str(), p.targets.first().map(String::as_str)), ("main", Some("main")));
        assert!(!p.targets.contains(&f.branch), "never its own branch");
        let subjects: Vec<&str> = p.commits.iter().map(|c| c.summary.as_str()).collect();
        assert_eq!(subjects, ["Lock accounts", "Rate limit sign-in"]);
        assert!(p.can_fast_forward);
        assert_eq!(p.conflicts, Some(Vec::new()));
        assert_eq!((p.uncommitted, p.main_dirty), (1, 1));
        assert_eq!(p.squash_message, "Harden login\n\n- Rate limit sign-in\n- Lock accounts");
        assert!(p.merge_message.starts_with(&format!("Merge branch '{}' into main", f.branch)));
    }

    #[test]
    fn a_fast_forward_lands_the_branch_and_removes_the_worktree_and_branch() {
        let f = session();
        std::fs::write(f.cwd.join("c.txt"), "left over").unwrap();
        let (result, moved) = merge_back(&f.session(), &f.request(AgentMergeMode::FastForward)).unwrap();
        assert_eq!(result, AgentMergeResult::Done { removed: true, branch_deleted: true });
        assert!(moved.is_none());
        assert_eq!(std::fs::read_to_string(f.repo.join("b.txt")).unwrap(), "three\n");
        assert!(f.repo.join("c.txt").is_file(), "the worktree's uncommitted file was committed first");
        assert!(!f.cwd.exists());
    }

    #[test]
    fn what_is_written_after_the_commit_keeps_the_worktree() {
        let f = session();
        commit_worktree(&f.session()).unwrap();
        std::fs::write(f.cwd.join("late.txt"), "mine").unwrap();
        assert!(remove_worktree(&f.session()).unwrap_err().message.contains("not committed"));
        assert_eq!(std::fs::read_to_string(f.cwd.join("late.txt")).unwrap(), "mine");
        std::fs::remove_file(f.cwd.join("late.txt")).unwrap();
        assert!(remove_worktree(&f.session()).unwrap());
    }

    #[test]
    fn a_squash_makes_one_commit_with_the_edited_message() {
        let f = session();
        std::fs::write(f.repo.join("other.txt"), "main moved").unwrap();
        git(&f.repo, &["add", "."]);
        git(&f.repo, &["commit", "-q", "-m", "main moved"]);
        let mut req = f.request(AgentMergeMode::Squash);
        req.message = Some("Harden sign-in".into());
        let (result, _) = merge_back(&f.session(), &req).unwrap();
        assert_eq!(result, AgentMergeResult::Done { removed: true, branch_deleted: true });
        let log = std::process::Command::new("git")
            .args(["log", "-1", "--format=%s%n%P"])
            .current_dir(&f.repo)
            .output()
            .unwrap();
        let log = String::from_utf8(log.stdout).unwrap();
        assert!(log.starts_with("Harden sign-in\n"));
        assert_eq!(log.lines().nth(1).unwrap().split(' ').count(), 1, "one parent: a squash, not a merge");
    }

    #[test]
    fn conflicts_stop_it_before_the_main_checkout_changes() {
        let f = session();
        std::fs::write(f.repo.join("b.txt"), "main's own\n").unwrap();
        git(&f.repo, &["add", "."]);
        git(&f.repo, &["commit", "-q", "-m", "main's b"]);
        let before = worktree::head_of(&f.repo).unwrap().1;
        let p = preview(&f.session(), None).unwrap();
        assert!(!p.can_fast_forward);
        assert_eq!(p.conflicts, Some(vec!["b.txt".to_owned()]));

        let (result, _) = merge_back(&f.session(), &f.request(AgentMergeMode::Merge)).unwrap();
        assert_eq!(result, AgentMergeResult::Conflicts { files: vec!["b.txt".into()], in_main: false });
        assert_eq!(worktree::head_of(&f.repo).unwrap().1, before);
        assert!(f.cwd.exists(), "the worktree stays");

        let mut req = f.request(AgentMergeMode::Merge);
        req.resolve_in_main = true;
        let (result, _) = merge_back(&f.session(), &req).unwrap();
        assert_eq!(result, AgentMergeResult::Conflicts { files: vec!["b.txt".into()], in_main: true });
        assert!(std::fs::read_to_string(f.repo.join("b.txt")).unwrap().contains("<<<<<<<"));
    }

    #[test]
    fn a_main_checkout_on_another_branch_is_switched_only_once_the_user_agrees() {
        let f = session();
        git(&f.repo, &["checkout", "-q", "-b", "feature"]);
        let req = f.request(AgentMergeMode::FastForward);
        let (result, _) = merge_back(&f.session(), &req).unwrap();
        assert_eq!(result, AgentMergeResult::NeedsConfirm { on: Some("feature".into()), dirty: 0 });
        assert_eq!(f.head(), "feature");

        let (result, _) = merge_back(&f.session(), &AgentMergeRequest { confirm: true, ..req }).unwrap();
        assert!(matches!(result, AgentMergeResult::Done { .. }));
        assert_eq!(f.head(), "main");
    }

    #[test]
    fn the_same_branch_is_checked_out_in_the_main_checkout_and_the_session_moves_there() {
        let f = session();
        let mut req = f.request(AgentMergeMode::FastForward);
        req.same_branch = true;
        let (result, _) = merge_back(&f.session(), &req).unwrap();
        assert!(matches!(result, AgentMergeResult::NeedsConfirm { .. }), "it always asks");

        req.confirm = true;
        let (result, moved) = merge_back(&f.session(), &req).unwrap();
        assert_eq!(result, AgentMergeResult::Done { removed: true, branch_deleted: false });
        assert_eq!(f.head(), f.branch);
        let moved = moved.unwrap();
        assert_eq!((moved.isolation, moved.cwd), (Isolation::Local, f.repo.clone()));
        assert!(!f.cwd.exists());
    }
}
