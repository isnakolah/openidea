//! The few Git commands the factory runs itself. They run no hooks, sign nothing, ask nothing and
//! never push.

use ide_core::{IdeError, IdeResult};
use ide_factory::change::{CandidateFacts, FileChange};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub struct Output {
    pub ok: bool,
    pub stdout: String,
    pub stderr: String,
}

/// Runs `git` in `dir`; a non-zero exit is not an error.
pub fn run(dir: &Path, args: &[&str]) -> IdeResult<Output> {
    let program = ide_vcs::detected_git_executable().unwrap_or_else(|| PathBuf::from("git"));
    let mut cmd = Command::new(program);
    cmd.current_dir(dir)
        .args(["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", "-c", "core.fsmonitor=false"])
        .args(["-c", "core.quotePath=false"])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("GIT_MERGE_AUTOEDIT", "no")
        .env("LC_ALL", "C")
        .stdin(Stdio::null());
    ide_core::process::prepare(&mut cmd);
    let out = cmd.output()?;
    Ok(Output {
        ok: out.status.success(),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).trim().to_owned(),
    })
}

/// [`run`] that must succeed; its trimmed output.
pub fn text(dir: &Path, args: &[&str]) -> IdeResult<String> {
    let out = run(dir, args)?;
    if out.ok {
        return Ok(out.stdout.trim_end().to_owned());
    }
    let why = if out.stderr.is_empty() { out.stdout.trim().to_owned() } else { out.stderr };
    Err(IdeError::unavailable(format!("git {}: {why}", args.first().copied().unwrap_or_default())))
}

/// The commit `rev` names, when there is one.
pub fn commit_of(dir: &Path, rev: &str) -> IdeResult<Option<String>> {
    let out = run(dir, &["rev-parse", "--verify", "--quiet", "--end-of-options", &format!("{rev}^{{commit}}")])?;
    Ok(out.ok.then(|| out.stdout.trim().to_owned()).filter(|c| !c.is_empty()))
}

pub fn head(dir: &Path) -> IdeResult<String> {
    commit_of(dir, "HEAD")?.ok_or_else(|| IdeError::unavailable("The project has no commit yet"))
}

pub fn branch_ref(branch: &str) -> String {
    format!("refs/heads/{branch}")
}

/// Whether `ancestor` is part of the history of `of`.
pub fn contains(dir: &Path, of: &str, ancestor: &str) -> IdeResult<bool> {
    Ok(run(dir, &["merge-base", "--is-ancestor", ancestor, of])?.ok)
}

/// Commits with the author Git is set up with, or the factory when it is set up with none.
pub fn identity(dir: &Path) -> IdeResult<Vec<String>> {
    let known = run(dir, &["config", "user.email"])?;
    if known.ok && !known.stdout.trim().is_empty() {
        return Ok(Vec::new());
    }
    Ok(["-c", "user.name=OpenIDEA Factory", "-c", "user.email=factory@localhost"].map(str::to_owned).to_vec())
}

/// Whether the IDE put this new file there by itself (change lists, the shelf, their `.gitignore`):
/// it does so in every folder that is opened, and it is nobody's work.
pub fn made_by_ide(path: &str) -> bool {
    path.split('/').rev().skip(1).any(|part| part == ide_core::project_dir::DIR)
}

/// The part of [`made_by_ide`] a folder can lose without losing anything; a shelf is work.
pub fn says_nothing(path: &str) -> bool {
    let end = |name| path.strip_suffix(name).is_some_and(|p: &str| p.is_empty() || p.ends_with('/'));
    end(".openidea/.gitignore") || end(".openidea/changelists.json")
}

/// Commits everything in `dir` that is in no commit; `false` when there was nothing. New files of
/// the IDE stay out: see [`made_by_ide`].
pub fn commit_all(dir: &Path, message: &str) -> IdeResult<bool> {
    let ours = format!(":(exclude,top,glob)**/{}/**", ide_core::project_dir::DIR);
    text(dir, &["add", "-A", "--", ":(top)", &ours])?;
    text(dir, &["add", "-u", "--", ":(top)"])?;
    if run(dir, &["diff", "--cached", "--quiet"])?.ok {
        return Ok(false);
    }
    let identity = identity(dir)?;
    let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
    args.extend(["commit", "--quiet", "--no-verify", "-m", message]);
    text(dir, &args)?;
    Ok(true)
}

/// The Git tree of a commit: equal for two commits with the same files.
pub fn tree(dir: &Path, commit: &str) -> IdeResult<String> {
    Ok(text(dir, &["rev-parse", &format!("{commit}^{{tree}}")])?.trim().to_owned())
}

/// What the work in `worktree` changes since it left `base`. `project` is the folder of the
/// repository the project is in: paths outside it keep their way out and are never allowed.
pub fn facts(worktree: &Path, base: &str, project: &str) -> IdeResult<CandidateFacts> {
    let commit = head(worktree)?;
    let tree = tree(worktree, "HEAD")?;
    let branch = text(worktree, &["rev-parse", "--abbrev-ref", "HEAD"])?;
    let from = text(worktree, &["merge-base", base, "HEAD"])?;
    let out = text(worktree, &["diff", "--numstat", "-z", "-M", "--no-ext-diff", &from, "HEAD"])?;
    leads_nowhere(worktree, &from)?;
    let files = numstat(&out)
        .into_iter()
        .map(|f| FileChange {
            path: in_project(&f.path, project),
            old_path: f.old_path.map(|p| in_project(&p, project)),
            ..f
        })
        .collect();
    let uncommitted = uncommitted(worktree, project)?;
    Ok(CandidateFacts { commit, tree, base: from, branch, files, uncommitted })
}

/// Refuses what a list of changed files doesn't show: a link that leads out of the repository, and
/// a repository inside it.
fn leads_nowhere(worktree: &Path, from: &str) -> IdeResult<()> {
    let raw = text(worktree, &["diff", "--raw", "-z", "--no-renames", "--no-abbrev", from, "HEAD"])?;
    let mut parts = raw.split('\0');
    while let (Some(what), Some(path)) = (parts.next(), parts.next()) {
        let mut fields = what.trim_start_matches(':').split(' ');
        let (Some(_), Some(mode), Some(_), Some(object)) = (fields.next(), fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        match mode {
            "160000" => {
                return Err(IdeError::invalid(format!(
                    "{path} is a repository of its own. Add its files, or ask the Lead for the submodule."
                )));
            }
            "120000" => {
                let to = text(worktree, &["cat-file", "-p", object])?;
                let mut depth = path.split('/').count() as i64 - 1;
                let out = Path::new(&to).is_absolute()
                    || to.split('/').any(|part| {
                        depth += match part {
                            ".." => -1,
                            "" | "." => 0,
                            _ => 1,
                        };
                        depth < 0
                    });
                if out {
                    return Err(IdeError::invalid(format!(
                        "{path} is a link to {to}, outside the project. Remove it."
                    )));
                }
            }
            _ => {}
        }
    }
    Ok(())
}

/// Changed files that are in no commit, as paths in the project, without the IDE's own new ones.
pub fn uncommitted(worktree: &Path, project: &str) -> IdeResult<Vec<String>> {
    changed(worktree, project, made_by_ide)
}

/// Changed files that are in no commit, without the new ones `skip` names.
pub fn changed(worktree: &Path, project: &str, skip: fn(&str) -> bool) -> IdeResult<Vec<String>> {
    let status = text(worktree, &["status", "--porcelain", "-z", "--untracked-files=all"])?;
    let mut uncommitted = Vec::new();
    let mut parts = status.split('\0').filter(|p| !p.is_empty());
    while let Some(line) = parts.next() {
        let (Some(state), Some(path)) = (line.get(..2), line.get(3..)) else { continue };
        if state == "??" && skip(path) {
            continue;
        }
        uncommitted.push(in_project(path, project));
        if state.contains(['R', 'C']) {
            parts.next();
        }
    }
    Ok(uncommitted)
}

fn in_project(path: &str, project: &str) -> String {
    if project.is_empty() {
        return path.to_owned();
    }
    match path.strip_prefix(project).and_then(|rest| rest.strip_prefix('/')) {
        Some(rest) => rest.to_owned(),
        None => format!("../{path}"),
    }
}

/// `added TAB removed TAB path NUL`, or for a rename `added TAB removed TAB NUL old NUL new NUL`.
fn numstat(out: &str) -> Vec<FileChange> {
    let mut files = Vec::new();
    let mut parts = out.split('\0');
    while let Some(line) = parts.next() {
        let mut columns = line.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) = (columns.next(), columns.next(), columns.next()) else {
            continue;
        };
        // `-` for a binary file.
        let (added, removed) = (added.parse().unwrap_or(0), removed.parse().unwrap_or(0));
        let (old_path, path) = if path.is_empty() {
            let old = parts.next().unwrap_or_default().to_owned();
            (Some(old), parts.next().unwrap_or_default().to_owned())
        } else {
            (None, path.to_owned())
        };
        files.push(FileChange { path, old_path, added, removed });
    }
    files
}

/// The folder of the repository `root` is in: "" at its top.
pub fn project_folder(root: &Path) -> IdeResult<String> {
    Ok(text(root, &["rev-parse", "--show-prefix"])?.trim_end_matches('/').to_owned())
}

/// The checkout that has `branch` checked out.
pub fn checkout_of(dir: &Path, branch: &str) -> IdeResult<Option<PathBuf>> {
    let out = text(dir, &["worktree", "list", "--porcelain"])?;
    let wanted = format!("branch {}", branch_ref(branch));
    let entry = out.split("\n\n").find(|entry| entry.lines().any(|l| l == wanted));
    Ok(entry.and_then(|e| e.lines().next()?.strip_prefix("worktree ").map(PathBuf::from)).filter(|p| p.is_dir()))
}

/// A checkout of exactly `commit` at `path`, on no branch. One that is there is brought back to
/// the commit; what is in it was made by a check and is thrown away.
pub fn detached(root: &Path, path: &Path, commit: &str) -> IdeResult<()> {
    if path.is_dir() && head(path).is_ok_and(|h| h == commit) {
        text(path, &["reset", "--hard", "--quiet", commit])?;
        return Ok(());
    }
    drop_checkout(root, path)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let repo = ide_vcs::Repo::discover(root)?.ok_or_else(|| IdeError::unavailable("The project has no repository"))?;
    repo.add_worktree(path, commit, None)?;
    if let Err(e) = repo.copy_worktree_config(path, ide_vcs::copy_worktree_dependencies_enabled()) {
        tracing::warn!("preparing the checkout {}: {e}", path.display());
    }
    Ok(())
}

/// Brings the checkout at `path` to `commit` where it is, so that who works in it can stay there.
/// `clean` also takes away files a check left; what Git ignores stays.
pub fn moved(root: &Path, path: &Path, commit: &str, clean: bool) -> IdeResult<()> {
    if path.is_dir() && head(path).is_ok() {
        let there = run(path, &["checkout", "--quiet", "--detach", "--force", commit])?;
        if there.ok && head(path)? == commit {
            if clean {
                text(path, &["clean", "-fdq"])?;
            }
            return Ok(());
        }
    }
    detached(root, path, commit)
}

/// Removes a checkout the factory made for checking. Only ever called with its own paths.
pub fn drop_checkout(root: &Path, path: &Path) -> IdeResult<()> {
    if path.exists() {
        let out = run(root, &["worktree", "remove", "--force", "--force", &path.to_string_lossy()])?;
        if !out.ok && path.exists() {
            std::fs::remove_dir_all(path)?;
        }
    }
    run(root, &["worktree", "prune"])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_are_counted_with_renames_and_binaries() {
        let out = "3\t1\tsrc/a.ts\0-\t-\tlogo.png\x000\t0\t\0old name.ts\0new\tname.ts\0";
        let files = numstat(out);
        assert_eq!(files.len(), 3);
        assert_eq!((files[0].path.as_str(), files[0].added, files[0].removed), ("src/a.ts", 3, 1));
        assert_eq!((files[1].path.as_str(), files[1].added), ("logo.png", 0));
        assert_eq!((files[2].old_path.as_deref(), files[2].path.as_str()), (Some("old name.ts"), "new\tname.ts"));
    }

    #[test]
    fn new_files_of_the_ide_are_nobodys_work() {
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path();
        let write = |path: &str, text: &str| {
            std::fs::create_dir_all(at.join(path).parent().unwrap()).unwrap();
            std::fs::write(at.join(path), text).unwrap();
        };
        text(at, &["init", "-q", "-b", "main"]).unwrap();
        write("a.txt", "one");
        write(".openidea/kept.json", "{}");
        text(at, &["add", "-A"]).unwrap();
        text(at, &["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "-m", "first"]).unwrap();

        write(".openidea/.gitignore", "/shelf/");
        write("web/.openidea/changelists.json", "{}");
        assert!(uncommitted(at, "").unwrap().is_empty());
        assert!(changed(at, "", says_nothing).unwrap().is_empty());
        write("web/.openidea/shelf/one.patch", "mine");
        assert_eq!(changed(at, "", says_nothing).unwrap(), ["web/.openidea/shelf/one.patch"]);
        assert!(!commit_all(at, "nothing").unwrap());
        write("b.txt", "two");
        write(".openidea/kept.json", "[]");
        assert_eq!(uncommitted(at, "").unwrap(), [".openidea/kept.json", "b.txt"], "a tracked file counts");
        assert!(commit_all(at, "work").unwrap());
        assert_eq!(text(at, &["show", "--name-only", "--format=", "HEAD"]).unwrap(), ".openidea/kept.json\nb.txt");
    }

    #[cfg(unix)]
    #[test]
    fn a_candidate_brings_no_way_out() {
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path();
        let link = |to: &str, name: &str| std::os::unix::fs::symlink(to, at.join(name)).unwrap();
        text(at, &["init", "-q", "-b", "main"]).unwrap();
        text(at, &["config", "user.name", "a"]).unwrap();
        text(at, &["config", "user.email", "a@b"]).unwrap();
        text(at, &["commit", "-q", "--allow-empty", "-m", "first"]).unwrap();
        text(at, &["switch", "-q", "-c", "work"]).unwrap();
        std::fs::create_dir(at.join("src")).unwrap();
        std::fs::write(at.join("a.txt"), "one").unwrap();
        link("../a.txt", "src/a.txt");
        commit_all(at, "a link inside").unwrap();
        assert_eq!(facts(at, "refs/heads/main", "").unwrap().files.len(), 2);
        link("../../etc/passwd", "src/out");
        commit_all(at, "a link outside").unwrap();
        assert!(facts(at, "refs/heads/main", "").unwrap_err().message.contains("outside the project"));
    }

    #[test]
    fn a_path_outside_the_project_says_so() {
        assert_eq!(in_project("web/src/a.ts", "web"), "src/a.ts");
        assert_eq!(in_project("website/a.ts", "web"), "../website/a.ts");
        assert_eq!(in_project("a.ts", ""), "a.ts");
    }
}
