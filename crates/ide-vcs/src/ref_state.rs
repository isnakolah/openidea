//! Where a repository's branches, tags, remote-tracking branches and HEAD point, read in one go:
//! what the IDE compares before and after a command an agent runs, to see what it changed.

use ide_core::IdeResult;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// The refs of the repository a folder is in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RefState {
    /// The root of the working tree (git's real path).
    pub toplevel: PathBuf,
    /// The repository's common directory (git's real path): the same for all its worktrees.
    pub common_dir: PathBuf,
    /// The branch HEAD is on (`refs/heads/main`); `None` when it is detached.
    pub head_branch: Option<String>,
    /// The commit HEAD points at; `None` before the first commit.
    pub head: Option<String>,
    /// `refs/heads/*`, `refs/remotes/*` and `refs/tags/*` with the commit each points at (a tag
    /// peeled to its commit).
    pub refs: BTreeMap<String, String>,
}

fn git(dir: &Path, args: &[&str]) -> IdeResult<Option<String>> {
    let out = crate::cli::command(dir)?.args(args).output()?;
    Ok(out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned()))
}

/// The common directory of the repository `dir` is in, as git spells its real path (symbolic
/// links resolved), or `None` outside a repository.
pub fn common_dir(dir: &Path) -> Option<PathBuf> {
    let out = git(dir, &["rev-parse", "--path-format=absolute", "--git-common-dir"]).ok()??;
    let line = out.lines().next()?.trim();
    (!line.is_empty()).then(|| PathBuf::from(line))
}

/// Whether `a` and `b` are in the same repository (the main working tree or one of its linked
/// worktrees, git's `--git-common-dir`).
pub fn same_repository(a: &Path, b: &Path) -> bool {
    common_dir(a).is_some_and(|common| common_dir(b).as_ref() == Some(&common))
}

/// The main working tree of the repository when `dir` is in one of its linked worktrees: the
/// folder holding the repository's `.git` directory. `None` in the main working tree itself, in
/// a bare repository's worktrees, and outside a repository.
pub fn main_worktree(dir: &Path) -> Option<PathBuf> {
    let out = git(dir, &["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"]).ok()??;
    let mut lines = out.lines();
    let (toplevel, common) = (Path::new(lines.next()?.trim()), Path::new(lines.next()?.trim()));
    let main = common.parent().filter(|_| common.file_name().is_some_and(|n| n == ".git"))?;
    (main != toplevel).then(|| main.to_path_buf())
}

/// The main working tree of the repository when `root` is the top of one of its linked
/// worktrees, read from the worktree's `.git` file and its `commondir` without running git:
/// cheap enough for lists of folders. `None` for the main working tree, a folder below a
/// worktree's top, a submodule, a bare repository's worktree, and outside a repository.
pub fn linked_worktree_main(root: &Path) -> Option<PathBuf> {
    let dot = root.join(".git");
    if !std::fs::symlink_metadata(&dot).ok()?.file_type().is_file() {
        return None;
    }
    let text = std::fs::read_to_string(&dot).ok()?;
    let raw = text.lines().find_map(|line| line.strip_prefix("gitdir:"))?.trim();
    if raw.is_empty() {
        return None;
    }
    let git_dir = PathBuf::from(raw);
    let git_dir = if git_dir.is_absolute() { git_dir } else { root.join(git_dir) };
    // Only a linked worktree's git directory names a common one (a submodule's has none).
    let common = std::fs::read_to_string(git_dir.join("commondir")).ok()?;
    let common = PathBuf::from(common.trim());
    let common = dunce::canonicalize(if common.is_absolute() { common } else { git_dir.join(common) }).ok()?;
    let main = common.parent().filter(|_| common.file_name().is_some_and(|n| n == ".git"))?;
    Some(main.to_path_buf())
}

/// The refs of the repository `dir` is in; `None` outside a working tree.
pub fn ref_state(dir: &Path) -> IdeResult<Option<RefState>> {
    let Some(out) = git(dir, &["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"])? else {
        return Ok(None);
    };
    let mut lines = out.lines();
    let (Some(toplevel), Some(common)) = (lines.next(), lines.next()) else { return Ok(None) };
    let head_branch = git(dir, &["symbolic-ref", "-q", "HEAD"])?.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
    let head = git(dir, &["rev-parse", "-q", "--verify", "HEAD^{commit}"])?
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    let listed = git(
        dir,
        &[
            "for-each-ref",
            "--format=%(objectname)%09%(*objectname)%09%(refname)",
            "refs/heads",
            "refs/remotes",
            "refs/tags",
        ],
    )?
    .unwrap_or_default();
    let refs = listed
        .lines()
        .filter_map(|line| {
            let mut parts = line.splitn(3, '\t');
            let (id, peeled, name) = (parts.next()?, parts.next()?, parts.next()?);
            let id = if peeled.is_empty() { id } else { peeled };
            // `refs/remotes/origin/HEAD` only names the remote's default branch.
            (!name.ends_with("/HEAD")).then(|| (name.to_owned(), id.to_owned()))
        })
        .collect();
    Ok(Some(RefState { toplevel: toplevel.into(), common_dir: common.into(), head_branch, head, refs }))
}

/// When commit `id` was committed (seconds since the epoch), if it exists.
pub fn commit_time(dir: &Path, id: &str) -> Option<i64> {
    git(dir, &["show", "-s", "--format=%ct", id, "--"]).ok()??.trim().parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn run(dir: &Path, args: &[&str]) {
        let out = Command::new("git").current_dir(dir).args(args).output().unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    #[test]
    fn reads_branches_tags_and_head_of_a_repository_and_its_worktree() {
        let tmp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(tmp.path()).unwrap();
        let repo = base.join("repo with space");
        std::fs::create_dir_all(repo.join("sub")).unwrap();
        run(&repo, &["init", "-q", "-b", "main"]);
        assert_eq!(ref_state(&repo).unwrap().unwrap().head, None, "no commit yet");
        run(&repo, &["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "one"]);
        run(&repo, &["-c", "user.name=a", "-c", "user.email=a@b", "tag", "-a", "v1", "-m", "v1"]);
        let state = ref_state(&repo.join("sub")).unwrap().unwrap();
        assert_eq!(state.toplevel, repo);
        assert_eq!(state.common_dir, repo.join(".git"));
        assert_eq!(state.head_branch.as_deref(), Some("refs/heads/main"));
        let head = state.head.clone().unwrap();
        assert_eq!(state.refs.get("refs/heads/main"), Some(&head));
        assert_eq!(state.refs.get("refs/tags/v1"), Some(&head), "annotated tags are peeled");
        assert!(commit_time(&repo, &head).is_some());

        run(&repo, &["worktree", "add", "-q", "--detach", "../wt"]);
        let wt = ref_state(&base.join("wt")).unwrap().unwrap();
        assert_eq!((wt.common_dir, wt.head_branch, wt.head), (repo.join(".git"), None, Some(head)));
        assert_eq!(common_dir(&base.join("wt")), Some(repo.join(".git")));
        assert_eq!(common_dir(&base), None);
        assert_eq!(ref_state(&base).unwrap(), None);

        assert_eq!(main_worktree(&base.join("wt")), Some(repo.clone()));
        assert_eq!(main_worktree(&repo.join("sub")), None, "the main working tree has none");
        assert_eq!(main_worktree(&base), None);
        assert!(same_repository(&repo, &base.join("wt")));
        assert!(!same_repository(&repo, &base));

        assert_eq!(linked_worktree_main(&base.join("wt")), Some(repo.clone()), "read without running git");
        assert_eq!(linked_worktree_main(&repo), None, "the main working tree has none");
        assert_eq!(linked_worktree_main(&repo.join("sub")), None);
        assert_eq!(linked_worktree_main(&base), None);
    }
}
