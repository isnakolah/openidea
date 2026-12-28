//! Commits and worktrees, read with a Git that runs nothing the repository's settings name.

use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::setup::{BranchFact, CommitFact, WorktreeFact, closes, refs, short};
use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

const MOST_COMMITS: usize = 3000;
const MOST_OUTPUT: u64 = 64 << 20;
const MOST_FILES: usize = 200;
const MOST_BRANCHES: usize = 200;

/// Agents by the names their commit trailers use.
const HELPERS: &[(&str, &str)] = &[
    ("claude", "Claude Code"),
    ("codex", "Codex"),
    ("copilot", "Copilot"),
    ("cursor", "Cursor"),
    ("gemini", "Gemini"),
    ("devin", "Devin"),
    ("aider", "Aider"),
];

/// A read-only Git command's output; stops at once when cancelled.
pub(super) fn git(root: &Path, program: Option<&Path>, args: &[&str], cancel: &CancellationToken) -> IdeResult<String> {
    let mut cmd = Command::new(program.unwrap_or(Path::new("git")));
    cmd.arg("-C").arg(root);
    ide_vcs::restrict(&mut cmd);
    cmd.args(["-c", "core.quotePath=false", "-c", "i18n.logOutputEncoding=UTF-8", "--no-pager"]).args(args);
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    ide_core::process::own_group(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| IdeError::unavailable(format!("Git could not be started: {e}")))?;
    let out = child.stdout.take().ok_or_else(|| IdeError::internal("git without output"))?;
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        out.take(MOST_OUTPUT).read_to_end(&mut bytes).map(|_| bytes)
    });
    let status = loop {
        if cancel.is_cancelled() {
            ide_core::process::kill_tree(&mut child);
            let _ = child.wait();
            return Err(IdeError::cancelled());
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if reader.is_finished() => {
                // All read, or more than is wanted.
                std::thread::sleep(Duration::from_millis(5));
                if matches!(child.try_wait(), Ok(None)) {
                    ide_core::process::kill_tree(&mut child);
                }
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(e) => return Err(IdeError::internal(e.to_string())),
        }
    };
    let bytes = reader
        .join()
        .map_err(|_| IdeError::internal("reading Git's output failed"))?
        .map_err(|e| IdeError::internal(e.to_string()))?;
    if !status.success() && bytes.is_empty() {
        return Err(IdeError::unavailable(format!("git {} failed", args.first().unwrap_or(&""))));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// The branch finished work goes to; `None` before the first commit.
pub(super) fn main_branch(
    root: &Path,
    program: Option<&Path>,
    cancel: &CancellationToken,
) -> IdeResult<Option<String>> {
    let ask = |args: &[&str]| match git(root, program, args, cancel) {
        Ok(text) => Ok(Some(text.trim().to_owned()).filter(|t| !t.is_empty())),
        Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled => Err(e),
        Err(_) => Ok(None),
    };
    let exists = |name: &str| {
        ask(&["rev-parse", "--verify", "--quiet", &format!("refs/heads/{name}")]).map(|found| found.is_some())
    };
    if let Some(remote) = ask(&["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"])?
        && let Some(name) = remote.strip_prefix("origin/")
        && exists(name)?
    {
        return Ok(Some(name.to_owned()));
    }
    for name in ["main", "master", "trunk", "develop"] {
        if exists(name)? {
            return Ok(Some(name.to_owned()));
        }
    }
    let head = ask(&["symbolic-ref", "--quiet", "--short", "HEAD"])?;
    Ok(match head {
        Some(head) if exists(&head)? => Some(head),
        _ => None,
    })
}

/// Name, newest commit and its time of every local branch with commits `main` does not have, the
/// newest first.
fn unmerged(
    root: &Path,
    program: Option<&Path>,
    main: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<(String, String, f64)>> {
    let not = format!("--no-merged=refs/heads/{main}");
    const FORMAT: &str = "--format=%(refname)%1f%(objectname)%1f%(committerdate:unix)";
    let list = git(root, program, &["for-each-ref", "--sort=-committerdate", &not, FORMAT, "refs/heads/"], cancel)?;
    let read = list.lines().filter_map(|line| {
        let mut f = line.split('\u{1f}');
        let name = f.next()?.strip_prefix("refs/heads/")?.to_owned();
        Some((name, f.next()?.to_owned(), f.next()?.trim().parse::<f64>().ok()? * 1000.0))
    });
    Ok(read.collect())
}

/// How many local branches have commits `main` does not have.
pub(super) fn count_unmerged(
    root: &Path,
    program: Option<&Path>,
    main: &str,
    cancel: &CancellationToken,
) -> IdeResult<u32> {
    Ok(unmerged(root, program, main, cancel)?.len() as u32)
}

/// The local branches with commits `main` does not have: how many, and how many are the person's own.
pub(super) fn branches(
    root: &Path,
    program: Option<&Path>,
    main: &str,
    login: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<BranchFact>> {
    let me = Person::read(root, program, login, cancel);
    let mut out = Vec::new();
    for (name, commit, last_ms) in unmerged(root, program, main, cancel)?.into_iter().take(MOST_BRANCHES) {
        let range = format!("refs/heads/{main}..refs/heads/{name}");
        let log = git(root, program, &["log", WORK, &range, "--"], cancel)?;
        let all: Vec<(f64, Option<bool>)> = log.lines().filter_map(|line| me.work(line)).collect();
        let own: Vec<f64> = all.iter().filter(|(_, own)| *own == Some(true)).map(|(at, _)| *at).collect();
        let known = all.len() == log.lines().count() && all.iter().all(|(_, own)| own.is_some());
        out.push(BranchFact {
            name,
            commit,
            ahead: log.lines().count() as u32,
            own: known.then_some(own.len() as u32),
            last_ms: own.iter().copied().reduce(f64::max).filter(|_| known).unwrap_or(last_ms),
            mine: !own.is_empty(),
        });
    }
    Ok(out)
}

/// What [`Person::work`] reads of each commit.
const WORK: &str = "--format=%H%x1f%ct%x1f%P%x1f%an%x1f%ae%x1f%cn%x1f%ce";
/// The end of the addresses GitHub gives to commits made there: `7+login@…` or `login@…`.
const HIDDEN: &str = "@users.noreply.github.com";

/// The person as commits know them.
struct Person {
    /// Empty when Git is set up with none.
    email: String,
    name: String,
    /// Who they are on GitHub.
    login: Option<String>,
    /// Commits of this project that no remote of somebody else has. `None` when there is no such
    /// remote, or it is not known whether it is somebody else's.
    apart: Option<HashSet<String>>,
}

impl Person {
    fn read(root: &Path, program: Option<&Path>, login: Option<&str>, cancel: &CancellationToken) -> Self {
        let set =
            |key: &str| git(root, program, &["config", "--get", key], cancel).unwrap_or_default().trim().to_lowercase();
        let login = login.map(str::to_lowercase);
        let apart = login.as_deref().and_then(|login| {
            let remotes = super::look::remotes_of_others(root, login);
            let not: Vec<String> = remotes.iter().map(|r| format!("--remotes={r}/*")).collect();
            let mut args = vec!["rev-list", "--branches", "--not"];
            args.extend(not.iter().map(String::as_str));
            let list = (!not.is_empty()).then(|| git(root, program, &args, cancel).ok())??;
            Some(list.lines().map(str::to_owned).collect())
        });
        Self { email: set("user.email"), name: set("user.name"), login, apart }
    }

    /// Whether they made commit `id` under this name and address. The name in Git is theirs with any
    /// address. Under neither it is somebody else's only with another login of GitHub, or when it
    /// came from somebody else's repository. `None`: it can't be told.
    fn is(&self, id: &str, name: &str, email: &str) -> Option<bool> {
        let email = email.trim().to_lowercase();
        if self.email.is_empty() {
            return None;
        }
        if email == self.email || (!self.name.is_empty() && name.trim().to_lowercase() == self.name) {
            return Some(true);
        }
        if let (Some(user), Some(login)) = (email.strip_suffix(HIDDEN), self.login.as_deref()) {
            return Some(user.split_once('+').map_or(user, |(_, login)| login) == login);
        }
        self.apart.as_ref().filter(|apart| !apart.contains(id)).map(|_| false)
    }

    /// Whether they made it, or an agent that wrote it under its own name and had them commit it.
    fn made(&self, id: &str, author: (&str, &str), committer: (&str, &str)) -> Option<bool> {
        match self.is(id, author.0, author.1) {
            Some(true) => Some(true),
            _ if helper("", author.0).is_some() => self.is(id, committer.0, committer.1),
            theirs => theirs,
        }
    }

    /// When a commit of [`WORK`] was made, and whether it is the person's work. A merge is not.
    fn work(&self, line: &str) -> Option<(f64, Option<bool>)> {
        let mut f = line.split('\u{1f}');
        let id = f.next()?;
        let (at, parents) = (f.next()?.parse::<f64>().ok()?, f.next()?);
        let author = (f.next()?, f.next()?);
        let committer = (f.next()?, f.next()?);
        let merge = parents.split_whitespace().count() > 1;
        Some((at * 1000.0, if merge { Some(false) } else { self.made(id, author, committer) }))
    }
}

/// Commits of the main branch and of the local branches that are not in it yet, newest first,
/// and how many were left out.
pub(super) fn commits(
    root: &Path,
    program: Option<&Path>,
    main: &str,
    login: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<(Vec<CommitFact>, usize)> {
    let me = Person::read(root, program, login, cancel);
    const FORMAT: &str = "--format=%x1e%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%at%x1f%P%x1f%S%x1f%s%x1f%b%x1d";
    let most = format!("--max-count={MOST_COMMITS}");
    let branch = format!("refs/heads/{main}");
    let landed = git(root, program, &["log", &most, "--name-only", "--relative", FORMAT, &branch, "--"], cancel)?;
    let not = format!("^{branch}");
    let open = git(
        root,
        program,
        &["log", &most, "--name-only", "--relative", "--source", FORMAT, "--branches", &not, "--"],
        cancel,
    )?;
    let mut out = parse(&open, false, &me);
    out.extend(parse(&landed, true, &me));
    let total: usize = git(root, program, &["rev-list", "--count", &branch, "--"], cancel)
        .ok()
        .and_then(|n| n.trim().parse().ok())
        .unwrap_or(0);
    let read = out.iter().filter(|c| c.landed).count();
    Ok((out, total.saturating_sub(read)))
}

fn parse(text: &str, landed: bool, me: &Person) -> Vec<CommitFact> {
    text.split('\u{1e}')
        .skip(1)
        .filter_map(|record| {
            let (head, files) = record.split_once('\u{1d}')?;
            let mut f = head.splitn(10, '\u{1f}');
            let id = f.next()?.to_owned();
            let (name, email) = (f.next()?, f.next()?);
            let committer = (f.next()?, f.next()?);
            let at: f64 = f.next()?.parse().ok()?;
            let parents = f.next()?.split_whitespace().count();
            let source = f.next()?;
            let subject = f.next()?;
            let body = f.next().unwrap_or_default();
            let whole = format!("{subject}\n{body}");
            Some(CommitFact {
                author: if me.is(&id, name, email) == Some(true) { "You".into() } else { name.to_owned() },
                // A merge is nobody's work, so it needs no answer.
                own: me.made(&id, (name, email), committer).or((parents > 1).then_some(false)),
                id,
                subject: short(subject, 200),
                helper: helper(body, name),
                at_ms: at * 1000.0,
                files: files
                    .lines()
                    .map(str::trim)
                    .filter(|l| !l.is_empty())
                    .take(MOST_FILES)
                    .map(Into::into)
                    .collect(),
                branch: (!landed).then(|| source.trim_start_matches("refs/heads/").to_owned()),
                landed,
                merge: parents > 1,
                refs: refs(&whole),
                closes: closes(&whole),
            })
        })
        .collect()
}

/// The agent that worked on a commit, by its trailers or as its author.
fn helper(body: &str, author: &str) -> Option<String> {
    let named = |text: &str| {
        let text = text.to_lowercase();
        HELPERS.iter().find(|(word, _)| text.contains(word)).map(|(_, name)| (*name).to_owned())
    };
    body.lines()
        .filter_map(|line| {
            let (key, value) = line.split_once(':')?;
            let key = key.trim().to_lowercase();
            matches!(key.as_str(), "co-authored-by" | "assisted-by" | "generated-by").then_some(value)
        })
        .find_map(named)
        .or_else(|| named(author))
}

/// Every checkout of the repository with what is not committed in it.
pub(super) fn worktrees(
    root: &Path,
    program: Option<&Path>,
    cancel: &CancellationToken,
) -> IdeResult<(Vec<WorktreeFact>, Vec<String>)> {
    let list = git(root, program, &["worktree", "list", "--porcelain"], cancel)?;
    let mut out = Vec::new();
    let mut unread = Vec::new();
    for (i, block) in list.split("\n\n").filter(|b| !b.trim().is_empty()).enumerate() {
        let field = |key: &str| block.lines().find_map(|l| l.strip_prefix(key)).map(str::trim);
        let Some(path) = field("worktree ") else { continue };
        if block.lines().any(|l| l == "bare") {
            continue;
        }
        let name = Path::new(path).file_name().map_or_else(|| path.to_owned(), |n| n.to_string_lossy().into_owned());
        let status = git(Path::new(path), program, &["status", "--porcelain=v1", "-z", "--no-renames"], cancel);
        let dirty = match status {
            Ok(text) => text.split('\0').filter_map(|l| l.get(3..)).filter(|p| !p.is_empty()).map(Into::into).collect(),
            Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled => return Err(e),
            Err(_) => {
                unread.push(name);
                continue;
            }
        };
        out.push(WorktreeFact {
            name,
            path: path.to_owned(),
            branch: field("branch ").map(|b| b.trim_start_matches("refs/heads/").to_owned()),
            main: i == 0,
            dirty,
        });
    }
    Ok((out, unread))
}

/// Paths relative to whichever checkout they are in.
pub(super) fn relative(path: &str, checkouts: &[PathBuf]) -> Option<String> {
    let path = Path::new(path);
    checkouts
        .iter()
        .filter_map(|root| path.strip_prefix(root).ok())
        // A worktree inside the project is the nearer one.
        .min_by_key(|rest| rest.components().count())
        .map(|rest| rest.to_string_lossy().replace('\\', "/"))
        .filter(|rest| !rest.is_empty())
}
