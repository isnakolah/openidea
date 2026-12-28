//! The few Git commands the factory runs itself. They run no hooks, sign nothing, ask nothing and
//! never push.

use ide_core::{IdeError, IdeResult};
use ide_factory::change::{CandidateFacts, FileChange};
use std::collections::BTreeMap;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// The mode of an entry that is not there, in a raw diff.
pub const NOTHING: &str = "000000";
/// A repository inside the repository.
pub const MODULE: &str = "160000";
pub const LINK: &str = "120000";

pub struct Output {
    pub ok: bool,
    pub stdout: String,
    pub stderr: String,
}

/// Output as Git wrote it: file contents and names need not be UTF-8.
pub struct Raw {
    pub ok: bool,
    pub stdout: Vec<u8>,
    pub stderr: String,
}

/// Runs `git` in `dir`; a non-zero exit is not an error.
pub fn run(dir: &Path, args: &[&str]) -> IdeResult<Output> {
    let out = raw(dir, args, None, None)?;
    Ok(Output { ok: out.ok, stdout: String::from_utf8_lossy(&out.stdout).into_owned(), stderr: out.stderr })
}

/// [`run`] with `input` on its standard input, and with `index` in place of the checkout's own.
pub fn raw(dir: &Path, args: &[&str], index: Option<&Path>, input: Option<&[u8]>) -> IdeResult<Raw> {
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
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(index) = index {
        cmd.env("GIT_INDEX_FILE", index);
    }
    ide_core::process::prepare(&mut cmd);
    let mut child = cmd.spawn()?;
    let pipe = child.stdin.take();
    // Beside the reading: Git may answer before it has read everything.
    let out = std::thread::scope(|scope| {
        if let (Some(mut pipe), Some(input)) = (pipe, input) {
            // One that ends early closes the pipe, and says why itself.
            scope.spawn(move || pipe.write_all(input));
        }
        child.wait_with_output()
    })?;
    Ok(Raw {
        ok: out.status.success(),
        stdout: out.stdout,
        stderr: String::from_utf8_lossy(&out.stderr).trim().to_owned(),
    })
}

/// [`raw`] that must succeed; its output.
pub fn bytes(dir: &Path, args: &[&str], index: Option<&Path>, input: Option<&[u8]>) -> IdeResult<Vec<u8>> {
    let out = raw(dir, args, index, input)?;
    if out.ok {
        return Ok(out.stdout);
    }
    let why = if out.stderr.is_empty() { String::from_utf8_lossy(&out.stdout).trim().to_owned() } else { out.stderr };
    Err(IdeError::unavailable(format!("git {}: {why}", args.first().copied().unwrap_or_default())))
}

/// The parts of a `-z` listing.
pub fn parts(out: &[u8]) -> Vec<String> {
    out.split(|b| *b == 0).filter(|p| !p.is_empty()).map(|p| String::from_utf8_lossy(p).into_owned()).collect()
}

/// `paths` as `-z` input.
pub fn listed<'a>(paths: impl IntoIterator<Item = &'a str>) -> Vec<u8> {
    paths.into_iter().flat_map(|p| p.bytes().chain([0])).collect()
}

/// What each object holds, in the order asked for; `None` for one that is not there.
pub fn contents(dir: &Path, objects: &[&str]) -> IdeResult<Vec<Option<Vec<u8>>>> {
    if objects.is_empty() {
        return Ok(Vec::new());
    }
    let input: String = objects.iter().map(|o| format!("{o}\n")).collect();
    let out = bytes(dir, &["cat-file", "--batch"], None, Some(input.as_bytes()))?;
    let broken = || IdeError::unavailable("git cat-file: the answer is not complete");
    let (mut found, mut at) = (Vec::with_capacity(objects.len()), 0);
    for _ in objects {
        let end = out[at..].iter().position(|b| *b == b'\n').ok_or_else(broken)? + at;
        let head = String::from_utf8_lossy(&out[at..end]).into_owned();
        at = end + 1;
        // A short name can mean two objects.
        if head.ends_with(" missing") || head.ends_with(" ambiguous") {
            found.push(None);
            continue;
        }
        let size: usize = head.rsplit(' ').next().and_then(|n| n.parse().ok()).ok_or_else(broken)?;
        found.push(Some(out.get(at..at + size).ok_or_else(broken)?.to_vec()));
        at += size + 1;
    }
    Ok(found)
}

/// A file as a tree has it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub mode: String,
    pub object: String,
}

impl Entry {
    pub fn is_there(&self) -> bool {
        self.mode != NOTHING
    }
}

/// One line of a raw diff.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Difference {
    pub path: String,
    /// Its earlier name, when it was renamed.
    pub from: Option<String>,
    pub old: Entry,
    /// Of a file of the checkout only the mode is known.
    pub new: Entry,
}

/// `git diff --raw` with `args`, paths from the top of the repository.
pub fn differences(dir: &Path, args: &[&str], index: Option<&Path>) -> IdeResult<Vec<Difference>> {
    let mut all = vec!["diff", "--raw", "-z", "--no-abbrev", "--no-ext-diff"];
    all.extend(args);
    let mut found = Vec::new();
    let out = bytes(dir, &all, index, None)?;
    let mut parts = parts(&out).into_iter();
    while let (Some(what), Some(path)) = (parts.next(), parts.next()) {
        let fields: Vec<&str> = what.trim_start_matches(':').split(' ').collect();
        let &[old_mode, new_mode, old, new, state] = fields.as_slice() else {
            return Err(IdeError::unavailable("git diff: the answer can't be read"));
        };
        let entry = |mode: &str, object: &str| Entry { mode: mode.to_owned(), object: object.to_owned() };
        let (old, new) = (entry(old_mode, old), entry(new_mode, new));
        let (path, from) =
            if state.starts_with(['R', 'C']) { (parts.next().unwrap_or_default(), Some(path)) } else { (path, None) };
        found.push(Difference { path, from, old, new });
    }
    Ok(found)
}

/// The top folder of the checkout `dir` is in.
pub fn top(dir: &Path) -> IdeResult<PathBuf> {
    Ok(PathBuf::from(text(dir, &["rev-parse", "--show-toplevel"])?))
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
/// it does so in every folder that is opened, and it is nobody's work. The design book is work: a
/// screen that is captured for the first time goes along with what changed it.
pub fn made_by_ide(path: &str) -> bool {
    path.split('/').rev().skip(1).any(|part| part == ide_core::project_dir::DIR) && !in_design_book(path)
}

/// Whether `path` is a file of a design book, of the project at the top or of one in a folder.
fn in_design_book(path: &str) -> bool {
    let book = format!("{}/", super::design::FOLDER);
    path.starts_with(&book) || path.contains(&format!("/{book}"))
}

/// The part of [`made_by_ide`] a folder can lose without losing anything; a shelf is work.
pub fn says_nothing(path: &str) -> bool {
    let end = |name| path.strip_suffix(name).is_some_and(|p: &str| p.is_empty() || p.ends_with('/'));
    end(".openidea/.gitignore") || end(".openidea/changelists.json")
}

/// Commits everything in `dir` that is in no commit; `false` when there was nothing. Only the tests
/// commit like this: what a member hands over goes through [`super::committer`].
#[cfg(test)]
pub fn commit_all(dir: &Path, message: &str) -> IdeResult<bool> {
    let ours = format!(":(exclude,top,glob)**/{}/**", ide_core::project_dir::DIR);
    text(dir, &["add", "-A", "--", ":(top)", &ours])?;
    // Without a path: one that matches nothing yet is an error.
    text(dir, &["add", "-u"])?;
    let new = text(dir, &["ls-files", "-z", "--others", "--exclude-standard", "--full-name", ":(top)"])?;
    for path in new.split('\0').filter(|path| in_design_book(path)) {
        text(dir, &["add", "--", &format!(":(top,literal){path}")])?;
    }
    if run(dir, &["diff", "--cached", "--quiet"])?.ok {
        return Ok(false);
    }
    let identity = identity(dir)?;
    let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
    args.extend(["commit", "--quiet", "--no-verify", "-m", message]);
    text(dir, &args)?;
    Ok(true)
}

/// The folder the project's hooks are in, as it is set up: from the top of the checkout, or absolute.
pub fn hooks(dir: &Path) -> IdeResult<PathBuf> {
    // [`run`] turns hooks off with the last value of this setting. The one before it is the project's.
    let set = text(dir, &["config", "--type=path", "--get-all", "core.hooksPath"])?;
    match set.lines().rev().nth(1) {
        Some(path) => Ok(PathBuf::from(path)),
        None => Ok(dir.join(text(dir, &["rev-parse", "--git-common-dir"])?).join("hooks")),
    }
}

/// The version of the installed Git; `(0, 0)` when it says nothing that can be read.
pub fn version(dir: &Path) -> IdeResult<(u32, u32)> {
    Ok(version_of(&text(dir, &["version"])?))
}

/// "git version 2.39.5 (Apple Git-154)", "git version 2.44.0.windows.1".
fn version_of(said: &str) -> (u32, u32) {
    let number = said.split_whitespace().nth(2).unwrap_or_default();
    let mut parts = number.split('.').map(|part| part.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(major), Some(minor)) => (major, minor),
        _ => (0, 0),
    }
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
    leads_nowhere(worktree, &from, "HEAD")?;
    let files = numstat(&out)
        .into_iter()
        .map(|f| FileChange {
            path: in_project(&f.path, project),
            old_path: f.old_path.map(|p| in_project(&p, project)),
            ..f
        })
        .collect();
    let uncommitted = uncommitted(worktree, project)?;
    Ok(CandidateFacts { commit, tree, base: from, branch, files, uncommitted, contents: BTreeMap::new() })
}

/// Refuses what a list of changed files doesn't show: a link that leads out of the repository, and
/// a repository inside it.
pub fn leads_nowhere(worktree: &Path, from: &str, to: &str) -> IdeResult<()> {
    let raw = text(worktree, &["diff", "--raw", "-z", "--no-renames", "--no-abbrev", from, to])?;
    let mut parts = raw.split('\0');
    while let (Some(what), Some(path)) = (parts.next(), parts.next()) {
        let mut fields = what.trim_start_matches(':').split(' ');
        let (Some(_), Some(mode), Some(_), Some(object)) = (fields.next(), fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        match mode {
            MODULE => {
                return Err(IdeError::invalid(format!(
                    "{path} is a repository of its own. Add its files, or ask the Lead for the submodule."
                )));
            }
            LINK => {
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

/// A path of the repository as one of the project in its folder `project`.
pub fn in_project(path: &str, project: &str) -> String {
    if project.is_empty() {
        return path.to_owned();
    }
    match path.strip_prefix(project).and_then(|rest| rest.strip_prefix('/')) {
        Some(rest) => rest.to_owned(),
        None => format!("../{path}"),
    }
}

/// The way back from [`in_project`].
pub fn in_repository(path: &str, project: &str) -> String {
    match path.strip_prefix("../") {
        Some(outside) if !project.is_empty() => outside.to_owned(),
        _ if project.is_empty() => path.to_owned(),
        _ => format!("{project}/{path}"),
    }
}

/// `added TAB removed TAB path NUL`, or for a rename `added TAB removed TAB NUL old NUL new NUL`.
fn numstat(out: &str) -> Vec<FileChange> {
    counted(out).into_iter().map(|(file, _)| file).collect()
}

/// The files of `--numstat -z`, each with whether it is binary.
pub fn counted(out: &str) -> Vec<(FileChange, bool)> {
    let mut files = Vec::new();
    let mut parts = out.split('\0');
    while let Some(line) = parts.next() {
        let mut columns = line.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) = (columns.next(), columns.next(), columns.next()) else {
            continue;
        };
        let binary = added == "-";
        let (added, removed) = (added.parse().unwrap_or(0), removed.parse().unwrap_or(0));
        let (old_path, path) = if path.is_empty() {
            let old = parts.next().unwrap_or_default().to_owned();
            (Some(old), parts.next().unwrap_or_default().to_owned())
        } else {
            (None, path.to_owned())
        };
        files.push((FileChange { path, old_path, added, removed }, binary));
    }
    files
}

/// The folder of the repository `root` is in: "" at its top.
pub fn project_folder(root: &Path) -> IdeResult<String> {
    Ok(text(root, &["rev-parse", "--show-prefix"])?.trim_end_matches('/').to_owned())
}

/// The project's folder `project` in the checkout at `top`. Joining "" would end the path with a `/`.
pub fn in_checkout(top: &Path, project: &str) -> PathBuf {
    if project.is_empty() { top.to_path_buf() } else { top.join(project) }
}

/// The checkout that has `branch` checked out.
pub fn checkout_of(dir: &Path, branch: &str) -> IdeResult<Option<PathBuf>> {
    let out = text(dir, &["worktree", "list", "--porcelain"])?;
    let wanted = format!("branch {}", branch_ref(branch));
    let entry = out.split("\n\n").find(|entry| entry.lines().any(|l| l == wanted));
    Ok(entry.and_then(|e| e.lines().next()?.strip_prefix("worktree ").map(PathBuf::from)).filter(|p| p.is_dir()))
}

/// A checkout of exactly `commit` at `path`, on no branch. One that is there is brought back to
/// the commit; what a check made in it is thrown away, so who calls this has saved it.
pub fn detached(root: &Path, path: &Path, commit: &str) -> IdeResult<()> {
    if path.is_dir() && head(path).is_ok_and(|h| h == commit) {
        super::saved::may_go(path)?;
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
        super::saved::may_go(path)?;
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

/// One checkout is looked at and removed at a time.
static DROPPING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

/// Removes a checkout the factory made for checking. Only ever called with its own paths. Who calls it
/// has saved what is in no commit there: anything written since, or a checkout nobody can look at, is an
/// error, and it stays as it is.
pub fn drop_checkout(root: &Path, path: &Path) -> IdeResult<()> {
    let _dropping = DROPPING.lock();
    if path.exists() {
        super::saved::may_go(path)?;
        let out = run(root, &["worktree", "remove", "--force", "--force", &path.to_string_lossy()])?;
        if !out.ok && path.exists() {
            std::fs::remove_dir_all(path)?;
        }
        super::saved::gone(path);
    }
    run(root, &["worktree", "prune"])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_version_is_read_from_what_git_says() {
        assert_eq!(version_of("git version 2.39.5 (Apple Git-154)"), (2, 39));
        assert_eq!(version_of("git version 2.44.0.windows.1"), (2, 44));
        assert_eq!(version_of("git version three"), (0, 0));
        assert_eq!(version_of("something else"), (0, 0));
        assert!(version_of("git version 2.9.0") < (2, 38) && version_of("git version 3.1.0") > (2, 38));
        assert!(version(&std::env::temp_dir()).unwrap() > (1, 0));
    }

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

    #[test]
    fn new_files_of_the_design_book_are_work() {
        for path in [
            ".openidea/design/built/orders/list.usual.html",
            "web/.openidea/design/screens/orders/list.json",
            ".openidea/design/.gitattributes",
        ] {
            assert!(!made_by_ide(path), "{path}");
        }
        for path in [".openidea/changelists.json", "web/.openidea/shelf/one.patch", ".openidea/designs/a.txt"] {
            assert!(made_by_ide(path), "{path}");
        }

        let dir = tempfile::tempdir().unwrap();
        let at = dir.path();
        text(at, &["init", "-q", "-b", "main"]).unwrap();
        let drawn = ".openidea/design/built/orders/list.usual.html";
        std::fs::create_dir_all(at.join(drawn).parent().unwrap()).unwrap();
        std::fs::write(at.join(drawn), "<p>Orders</p>\n").unwrap();
        std::fs::write(at.join(".openidea/changelists.json"), "{}").unwrap();
        assert_eq!(uncommitted(at, "").unwrap(), [drawn]);
        assert!(commit_all(at, "captured").unwrap());
        assert_eq!(text(at, &["show", "--name-only", "--format=", "HEAD"]).unwrap(), drawn);
    }

    #[test]
    fn objects_are_read_as_they_are() {
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path();
        text(at, &["init", "-q", "-b", "main"]).unwrap();
        let all: [&[u8]; 3] = [b"one\n\ntwo", b"", &[0, 255, 10, 0]];
        let made: Vec<String> = all
            .iter()
            .map(|b| bytes(at, &["hash-object", "-w", "--stdin"], None, Some(b)).unwrap())
            .map(|o| String::from_utf8(o).unwrap().trim().to_owned())
            .collect();
        let none = "1".repeat(made[0].len());
        let asked = [made[0].as_str(), &none, &made[1], &made[2]];
        let read = contents(at, &asked).unwrap();
        assert_eq!(read, [Some(all[0].to_vec()), None, Some(vec![]), Some(all[2].to_vec())]);
    }

    #[test]
    fn the_projects_own_hooks_are_found() {
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path();
        text(at, &["init", "-q", "-b", "main"]).unwrap();
        let usual = hooks(at).unwrap();
        // A computer may have hooks of its own set up for every project.
        assert!(usual.is_absolute() && usual != Path::new("/dev/null"), "{}", usual.display());
        text(at, &["config", "core.hooksPath", ".husky/_"]).unwrap();
        assert_eq!(hooks(at).unwrap(), Path::new(".husky/_"));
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
        for (path, project) in [("web/src/a.ts", "web"), ("website/a.ts", "web"), ("a.ts", "")] {
            assert_eq!(in_repository(&in_project(path, project), project), path);
        }
    }
}
