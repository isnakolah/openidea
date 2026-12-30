//! The folder a task is worked on in: a worktree on a branch of its own.
//!
//! A branch the person made is never checked out here and never moved. Work that goes on from their
//! commits gets a new branch that begins at them.
//!
//! These functions run Git and block.

use super::git::{self, branch_ref};
use super::made::{self, MadeBranch};
use super::resources::Places;
use super::runner::Stopped;
use super::{discovery, names, review, versions};
use crate::ops::factory::FactoryBranches;
use ide_core::{IdeError, IdeResult};
use ide_factory::repositories::elsewhere;
use ide_factory::{RepositoryId, State, Ticket, engine};
use ide_vcs::Repo;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

/// How long the remote may take to say which branches it has.
const REMOTE_ANSWERS: Duration = Duration::from_secs(10);

/// What the record says about it.
pub struct Wanted {
    pub task: u32,
    pub path: Option<PathBuf>,
    pub branch: Option<String>,
    /// The commit of the person it goes on from.
    pub start: Option<String>,
    /// What another task left out, as a file.
    pub patch: Option<PathBuf>,
    /// The ticket that names the branch, where branches are named like that.
    pub ticket: Option<Ticket>,
    pub pull_request: bool,
    /// The branch of its repository that work starts from.
    pub base: String,
    /// The repository it is worked on in; `None` is the factory's own project.
    pub repository: Option<RepositoryId>,
}

/// The project's folder in the task's worktree, made when it isn't there. Asked again after it was
/// cut off, it goes on with what it began.
pub fn of_task(places: &Places, wanted: &Wanted) -> Result<PathBuf, Stopped> {
    let root = &places.root;
    let folder = git::project_folder(root)?;
    let repository = elsewhere(wanted.repository.as_deref());
    let mut noted = made::read(&places.data)?.branches;
    noted.retain(|b| b.task == wanted.task && elsewhere(b.repository.as_deref()) == repository);
    if let Some(known) = wanted.path.as_ref().filter(|p| p.is_dir()) {
        if let Some(name) = &wanted.branch
            && let Err(e) = back_on_branch(known, name)
        {
            tracing::warn!("factory: {} stays on no branch: {}", known.display(), e.message);
        }
        // The person may have moved the task to a branch of theirs in it: that is theirs to do.
        return Ok(known.clone());
    }
    let repo = Repo::discover(root)?.ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
    std::fs::create_dir_all(&places.worktrees).map_err(IdeError::from)?;

    if let Some(name) = &wanted.branch {
        let ours = noted.iter().find(|b| b.name == *name);
        return again(places, &repo, wanted, name, ours).map(|top| git::in_checkout(&top, &folder));
    }
    // Begun by an attempt that was cut off before the record had it.
    for begun in noted.iter().rev() {
        let tip = git::commit_of(root, &branch_ref(&begun.name))?;
        let there = git::checkout_of(root, &begun.name)?;
        match (tip, there) {
            (Some(_), Some(at)) if versions::same(&at, &begun.path) => {
                return finish(places, &repo, wanted, begun.clone()).map(|top| git::in_checkout(&top, &folder));
            }
            (None, None) if std::fs::symlink_metadata(&begun.path).is_err() => {
                return make(places, &repo, wanted, begun.clone()).map(|top| git::in_checkout(&top, &folder));
            }
            // Somebody has the name or the folder now.
            _ => {}
        }
    }
    // A task for a ticket is named like any branch of that ticket.
    let (name, dir) = match &wanted.ticket {
        Some(ticket) => review::names(root, ticket)?,
        None => (names::task_branch(places, wanted.task), names::task_folder(places, wanted.task)),
    };
    let start = start_of(places, wanted)?;
    let (name, path) = free(root, &repo, &name, &places.worktrees.join(dir))?;
    let branch = begun(wanted, name, start, path);
    make(places, &repo, wanted, branch).map(|top| git::in_checkout(&top, &folder))
}

fn begun(wanted: &Wanted, name: String, start: String, path: PathBuf) -> MadeBranch {
    let repository = elsewhere(wanted.repository.as_deref()).map(str::to_owned);
    MadeBranch { task: wanted.task, name, start, path, ready: false, repository }
}

/// The branch the factory made for a task, whatever is checked out there now. `None` when it noted
/// none: a factory that is older than the notes.
pub fn branch_of(data: &Path, task: u32, repository: Option<&str>) -> IdeResult<Option<String>> {
    let own = |b: &MadeBranch| b.task == task && elsewhere(b.repository.as_deref()) == elsewhere(repository);
    Ok(made::read(data)?.branches.into_iter().rev().find(own).map(|b| b.name))
}

/// The branches home can be worked on from, and which open tasks a change would start over. Changes nothing.
pub fn work_branches(places: &Places, state: &State) -> IdeResult<FactoryBranches> {
    let (main, here, mut others) = discovery::local_branches(&places.root)?;
    let noted = made::read(&places.data)?.branches;
    let of_task = |name: &String| {
        noted.iter().any(|b| b.name == *name && elsewhere(b.repository.as_deref()).is_none())
            || state.tasks.values().any(|t| t.workspace.branch.as_ref() == Some(name))
    };
    others.retain(|b| Some(b) != main.as_ref() && Some(b) != here.as_ref() && !of_task(b));
    let now = state.delegation.branch.as_str();
    let (mut untouched, mut under_way) = (Vec::new(), Vec::new());
    for t in engine::branch::under_way(state) {
        let (path, branch) = (t.workspace.path.as_ref().map(|p| p.0.as_path()), t.workspace.branch.as_deref());
        let stands = match engine::branch::may_start_over(t) {
            true => standing(places, t.card.id, path, branch, [now, now])?,
            false => Standing::OwnWork,
        };
        match stands {
            Standing::Nothing => untouched.push(t.card.id),
            Standing::OwnWork => under_way.push(t.card.id),
        }
    }
    Ok(FactoryBranches { main, here, others, untouched, under_way })
}

pub fn has_branch(root: &Path, name: &str) -> IdeResult<bool> {
    git::commit_of(root, &branch_ref(name)).map(|c| c.is_some())
}

/// Whether the factory made the branch `name` for the task. One that is older than the notes goes by its
/// name: a branch the person gave the task is called otherwise.
pub fn is_made(places: &Places, task: u32, repository: Option<&str>, name: &str) -> IdeResult<bool> {
    let own = names::task_branch(places, task);
    let again = name.strip_prefix(&own).and_then(|rest| rest.strip_prefix('-'));
    let is_named = name == own || again.is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    Ok(is_named || branch_of(&places.data, task, repository)?.as_deref() == Some(name))
}

/// Deletes `branch`, whose work was merged into `into` here. Its folder may stay: it is left at the same
/// commit, on no branch, and no file in it changes. `open`: folders the person has open. Returns why the
/// branch has to stay, if it does.
pub fn let_go(
    places: &Places,
    branch: &str,
    folder: Option<&Path>,
    into: &str,
    open: &[PathBuf],
) -> IdeResult<Option<String>> {
    let root = &places.root;
    let Some(tip) = git::commit_of(root, &branch_ref(branch))? else { return Ok(None) };
    if branch == into || !git::contains(root, &branch_ref(into), &tip)? {
        return Ok(Some(format!("{into} does not have all of its commits")));
    }
    let used = format!("branch {}", branch_ref(branch));
    let listed = git::text(root, &["worktree", "list", "--porcelain"])?;
    let there = listed.split("\n\n").filter(|entry| entry.lines().any(|l| l == used));
    let there: Vec<PathBuf> =
        there.filter_map(|e| e.lines().next()?.strip_prefix("worktree ").map(PathBuf::from)).collect();
    let at = match there.as_slice() {
        [] => None,
        [at] if at.is_dir()
            && !versions::same(at, &git::top(root)?)
            && is_in(at, &places.worktrees)
            && folder.is_some_and(|f| is_in(f, at)) =>
        {
            Some(at)
        }
        _ => return Ok(Some("it is checked out in another folder".into())),
    };
    if let Some(at) = at {
        if open.iter().any(|o| is_in(o, at)) {
            return Ok(Some("its folder is open".into()));
        }
        // Whoever goes on with these commits them on the branch.
        if !git::uncommitted(at, "")?.is_empty() {
            return Ok(Some("its folder has changes that are in no commit".into()));
        }
        let repo = Repo::discover(at)?.ok_or_else(|| IdeError::unavailable("The worktree can't be read"))?;
        if repo.operation()?.is_some() {
            return Ok(Some("a merge or rebase in its folder is not finished".into()));
        }
        git::text(at, &["checkout", "--quiet", "--detach"])?;
    }
    let gone = review::forget_branch(root, branch, &tip);
    if gone.is_err()
        && let Some(at) = at
    {
        git::text(at, &["switch", "--quiet", "--no-guess", branch])?;
    }
    gone.map(|()| None)
}

/// Whether there is something in a task's branch and folder that is only there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Standing {
    /// Commits, changed files, or something the factory did not make: nobody takes that away.
    OwnWork,
    Nothing,
}

/// The branch and the folder of a task of home, as they stand.
struct Stand {
    standing: Standing,
    name: Option<String>,
    /// The checkout of its branch.
    at: Option<PathBuf>,
}

/// `path` and `branch` as the record has them. `bases`: branches of the project. What they have is not the
/// task's own.
pub fn standing(
    places: &Places,
    task: u32,
    path: Option<&Path>,
    branch: Option<&str>,
    bases: [&str; 2],
) -> IdeResult<Standing> {
    stand(places, task, path, branch, bases).map(|s| s.standing)
}

fn stand(places: &Places, task: u32, path: Option<&Path>, branch: Option<&str>, bases: [&str; 2]) -> IdeResult<Stand> {
    let root = &places.root;
    let mut noted = made::read(&places.data)?.branches;
    noted.retain(|b| b.task == task && elsewhere(b.repository.as_deref()).is_none());
    // Begun by an attempt that was cut off before the record had it.
    let name = branch.map(str::to_owned).or_else(|| noted.last().map(|b| b.name.clone()));
    let is = |standing, at| Ok(Stand { standing, name: name.clone(), at });
    let has_folder = path.is_some_and(Path::is_dir);
    let tip = match &name {
        Some(name) => git::commit_of(root, &branch_ref(name))?,
        None => None,
    };
    let (Some(name), Some(tip)) = (&name, tip) else {
        return is(if has_folder { Standing::OwnWork } else { Standing::Nothing }, None);
    };
    if !is_made(places, task, None, name)? {
        return is(Standing::OwnWork, None);
    }
    let mut is_known = noted.iter().any(|b| b.name == *name && b.start == tip);
    for base in bases {
        is_known = is_known || git::contains(root, &branch_ref(base), &tip)?;
    }
    if !is_known {
        return is(Standing::OwnWork, None);
    }
    let Some(at) = git::checkout_of(root, name)? else {
        // Its folder is on another branch, or on none.
        return is(if has_folder { Standing::OwnWork } else { Standing::Nothing }, None);
    };
    let is_ours = !versions::same(&at, &git::top(root)?) && is_in(&at, &places.worktrees);
    if !is_ours || path.is_some_and(|p| !is_in(p, &at)) || !git::uncommitted(&at, "")?.is_empty() {
        return is(Standing::OwnWork, None);
    }
    let repo = Repo::discover(&at)?.ok_or_else(|| IdeError::unavailable("The worktree can't be read"))?;
    let in_the_middle = repo.operation()?.is_some();
    is(if in_the_middle { Standing::OwnWork } else { Standing::Nothing }, Some(at))
}

/// Begins the branch and the folder of a task of home again at `to`, when they hold nothing of its own. The
/// folder stays where it is, so that a conversation in it can go on. Asked again after a cut-off it finds
/// the same. `from`: the branch they were made from.
pub fn start_over(
    places: &Places,
    task: u32,
    path: Option<&Path>,
    branch: Option<&str>,
    from: &str,
    to: &str,
) -> Result<Standing, Stopped> {
    let root = &places.root;
    let Stand { standing, name, at } = stand(places, task, path, branch, [from, to])?;
    let Some(name) = name.filter(|_| standing == Standing::Nothing) else { return Ok(standing) };
    let start = git::commit_of(root, &branch_ref(to))?;
    let start = start.ok_or_else(|| Stopped::because(format!("The branch {to} does not exist")))?;
    if let Some(at) = &at {
        // A file Git ignores is nobody's work, and still not written over.
        git::text(at, &["switch", "--quiet", "--no-track", "--no-overwrite-ignore", "-C", &name, &start])?;
    } else if git::commit_of(root, &branch_ref(&name))?.is_some() {
        git::text(root, &["branch", "--quiet", "--no-track", "--force", &name, &start])?;
    }
    let mut noted = made::read(&places.data)?.branches;
    noted.retain(|b| b.task == task && b.name == name && elsewhere(b.repository.as_deref()).is_none());
    if let Some(ours) = noted.pop() {
        made::branch(&places.data, MadeBranch { start, ..ours })?;
    }
    Ok(standing)
}

/// Whether `path` is `folder` or lies in it, whatever links lead there.
fn is_in(path: &Path, folder: &Path) -> bool {
    let canon = |p: &Path| ide_core::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    canon(path).starts_with(canon(folder))
}

/// Makes the branch of a task again in its folder, where [`let_go`] took it away: the task goes on.
/// Whatever else is checked out there stays.
pub fn back_on_branch(folder: &Path, branch: &str) -> IdeResult<()> {
    if git::run(folder, &["symbolic-ref", "--quiet", "HEAD"])?.ok
        || git::commit_of(folder, &branch_ref(branch))?.is_some()
    {
        return Ok(());
    }
    git::text(folder, &["switch", "--quiet", "--no-track", "-c", branch]).map(drop)
}

/// A workspace the record knows, whose folder is gone or was moved.
fn again(
    places: &Places,
    repo: &Repo,
    wanted: &Wanted,
    name: &str,
    ours: Option<&MadeBranch>,
) -> Result<PathBuf, Stopped> {
    let root = &places.root;
    if let Some(there) = git::checkout_of(root, name)? {
        if !there.starts_with(&places.worktrees) && ours.is_none_or(|b| !versions::same(&b.path, &there)) {
            return Err(IdeError::unavailable(format!(
                "{name} is checked out in {}. Finish or remove that worktree first.",
                there.display()
            ))
            .into());
        }
        return Ok(there);
    }
    let path = ours.map_or_else(|| places.worktrees.join(names::task_folder(places, wanted.task)), |b| b.path.clone());
    // Git still lists the folder that is gone: that entry ends, and no other.
    let gone = repo.worktrees()?.into_iter().find(|w| w.branch.as_deref() == Some(name) && !w.path.0.exists());
    if let Some(gone) = gone.filter(|w| !w.locked) {
        repo.remove_worktree(&gone.path.0, true)?;
    }
    if git::commit_of(root, &branch_ref(name))?.is_some() {
        let (_, path) = free_folder(repo, &path)?;
        if let Some(ours) = ours {
            made::branch(&places.data, MadeBranch { path: path.clone(), ..ours.clone() })?;
        }
        repo.add_worktree(&path, name, None)?;
        prepare(repo, &path);
        return Ok(path);
    }
    let (_, path) = free_folder(repo, &path)?;
    let start = start_of(places, wanted)?;
    make(places, repo, wanted, begun(wanted, name.to_owned(), start, path))
}

/// The commit the work begins at.
fn start_of(places: &Places, wanted: &Wanted) -> Result<String, Stopped> {
    let root = &places.root;
    if let Some(start) = &wanted.start {
        return git::commit_of(root, start)?.ok_or_else(|| {
            Stopped::because(format!(
                "The commit {} that #{} goes on from is not on this computer any more. Fetch its branch, then start the task again.",
                start.get(..7).unwrap_or(start),
                wanted.task
            ))
        });
    }
    let base = review::base_in(places, wanted.pull_request, &wanted.base, true);
    let start = git::commit_of(root, &base)?;
    // The person may be about to make the first one.
    Ok(start.ok_or_else(|| IdeError::unavailable(format!("The branch {} has no commit to start from", wanted.base)))?)
}

/// `name` and `path`, or the first of `-2`, `-3`… that nobody has, here or on the remote: a push
/// would land on somebody else's branch.
fn free(root: &Path, repo: &Repo, name: &str, path: &Path) -> IdeResult<(String, PathBuf)> {
    let remote = (!git::text(root, &["remote"])?.is_empty()).then(|| review::remote(root));
    let mut answers = true;
    let mut from = 1;
    loop {
        let (n, path) = free_after(repo, path, from)?;
        let name = if n == 1 { name.to_owned() } else { format!("{name}-{n}") };
        if !is_taken(root, remote.as_deref(), &mut answers, &name)? {
            return Ok((name, path));
        }
        from = n + 1;
    }
}

/// Without an answer of the remote, what was fetched from it last decides, and it is not asked again.
fn is_taken(root: &Path, remote: Option<&str>, answers: &mut bool, name: &str) -> IdeResult<bool> {
    if git::commit_of(root, &branch_ref(name))?.is_some() {
        return Ok(true);
    }
    let Some(remote) = remote else { return Ok(false) };
    if git::commit_of(root, &format!("refs/remotes/{remote}/{name}"))?.is_some() {
        return Ok(true);
    }
    if !*answers {
        return Ok(false);
    }
    on_remote(root, remote, name).or_else(|e| {
        tracing::info!("factory: asking {remote} for {name}: {}", e.message);
        *answers = false;
        Ok(false)
    })
}

/// Whether the remote has a branch of that name. Asks for no password.
fn on_remote(root: &Path, remote: &str, name: &str) -> IdeResult<bool> {
    let program = ide_vcs::detected_git_executable().unwrap_or_else(|| PathBuf::from("git"));
    let mut cmd = Command::new(program);
    cmd.current_dir(root)
        .args(["-c", "core.askPass=", "ls-remote", "--heads", "--", remote, &branch_ref(name)])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("SSH_ASKPASS_REQUIRE", "never")
        .env("LC_ALL", "C")
        .env_remove("GIT_ASKPASS")
        .env_remove("SSH_ASKPASS")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    ide_core::process::prepare(&mut cmd);
    let mut child = cmd.spawn()?;
    let mut out = child.stdout.take().ok_or_else(|| IdeError::internal("no output of git"))?;
    let (said, heard) = std::sync::mpsc::channel();
    // On its own thread: a helper of Git may keep the pipe open longer than Git lives.
    std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = said.send(std::io::Read::read_to_end(&mut out, &mut text).map(|_| text));
    });
    let answer = heard.recv_timeout(REMOTE_ANSWERS);
    if answer.is_err() {
        let _ = child.kill();
    }
    let status = child.wait()?;
    match answer {
        Ok(Ok(text)) if status.success() => Ok(!text.is_empty()),
        Ok(_) => Err(IdeError::unavailable("it gave no answer")),
        Err(_) => Err(IdeError::unavailable("it did not answer in time")),
    }
}

fn free_folder(repo: &Repo, path: &Path) -> IdeResult<(u32, PathBuf)> {
    free_after(repo, path, 1)
}

fn free_after(repo: &Repo, path: &Path, from: u32) -> IdeResult<(u32, PathBuf)> {
    let listed = repo.worktrees()?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    (from..)
        .map(|n| (n, if n == 1 { path.to_path_buf() } else { path.with_file_name(format!("{name}-{n}")) }))
        // One that Git lists may be on a disk that is not connected now.
        .find(|(_, p)| std::fs::symlink_metadata(p).is_err() && !listed.iter().any(|w| versions::same(&w.path.0, p)))
        .ok_or_else(|| IdeError::internal("no free folder"))
}

fn make(places: &Places, repo: &Repo, wanted: &Wanted, branch: MadeBranch) -> Result<PathBuf, Stopped> {
    made::branch(&places.data, branch.clone())?;
    repo.add_worktree(&branch.path, &branch.start, Some(&branch.name))?;
    finish(places, repo, wanted, branch)
}

/// Everything after Git has made the worktree.
fn finish(places: &Places, repo: &Repo, wanted: &Wanted, branch: MadeBranch) -> Result<PathBuf, Stopped> {
    if branch.ready {
        return Ok(branch.path);
    }
    if let Some(patch) = &wanted.patch {
        apply(&branch.path, patch, wanted.task)?;
    }
    prepare(repo, &branch.path);
    let path = branch.path.clone();
    made::branch(&places.data, MadeBranch { ready: true, ..branch })?;
    Ok(path)
}

fn apply(top: &Path, patch: &Path, task: u32) -> Result<(), Stopped> {
    if !patch.is_file() {
        return Err(Stopped::because(format!("The change #{task} starts with is not kept any more")));
    }
    let file = patch.to_string_lossy();
    // It is in there already when an attempt was cut off right after it.
    if git::run(top, &["apply", "--check", "--reverse", "--", &file])?.ok {
        return Ok(());
    }
    let put_in = git::run(top, &["apply", "--whitespace=nowarn", "--", &file])?;
    if put_in.ok {
        return Ok(());
    }
    Err(Stopped::because(format!(
        "The change #{task} starts with does not fit the project any more: {}",
        put_in.stderr
    )))
}

fn prepare(repo: &Repo, path: &Path) {
    if let Err(e) = repo.copy_worktree_config(path, ide_vcs::copy_worktree_dependencies_enabled()) {
        tracing::warn!("preparing {}: {}", path.display(), e.message);
    }
}

#[cfg(test)]
mod tests {
    use super::super::versions::tests::{Project, commit, git_in, project};
    use super::*;

    fn places(p: &Project) -> Places {
        let data = p.dir.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        Places { root: p.root.clone(), data, worktrees: p.worktrees.clone(), tag: String::new() }
    }

    fn wanted(task: u32) -> Wanted {
        Wanted {
            task,
            path: None,
            branch: None,
            start: None,
            patch: None,
            ticket: None,
            pull_request: false,
            base: "main".into(),
            repository: None,
        }
    }

    fn on(dir: &Path) -> String {
        git_in(dir, &["branch", "--show-current"])
    }

    /// `main` and `next`, which has a commit more, and a task that began on `main`.
    fn begun_on_main() -> (Project, Places, PathBuf) {
        let p = project();
        let places = places(&p);
        git_in(&p.root, &["switch", "-q", "-c", "next"]);
        std::fs::write(p.root.join("next.txt"), "next\n").unwrap();
        commit(&p.root, "What the work needs");
        git_in(&p.root, &["switch", "-q", "main"]);
        let at = of_task(&places, &wanted(2)).unwrap();
        (p, places, at)
    }

    fn over(places: &Places, at: &Path) -> Standing {
        start_over(places, 2, Some(at), Some("factory/2"), "main", "next").unwrap()
    }

    #[test]
    fn a_task_with_nothing_of_its_own_is_made_anew_in_its_folder() {
        let (p, places, at) = begun_on_main();
        std::fs::create_dir(at.join("node_modules")).unwrap();
        std::fs::write(at.join("node_modules/x"), "x").unwrap();
        let next = git_in(&p.root, &["rev-parse", "next"]);
        // The second time as after a cut-off.
        for _ in 0..2 {
            assert_eq!(over(&places, &at), Standing::Nothing);
            assert_eq!((on(&at).as_str(), git_in(&at, &["rev-parse", "HEAD"])), ("factory/2", next.clone()));
        }
        assert!(at.join("next.txt").is_file() && at.join("node_modules/x").is_file());
        assert_eq!(git_in(&at, &["status", "--porcelain"]), "");
        assert_eq!(made::read(&places.data).unwrap().branches[0].start, next);
        assert_eq!(on(&p.root), "main", "the person's checkout stays");
    }

    #[test]
    fn a_task_with_a_commit_or_a_changed_file_is_left_alone() {
        for commits in [true, false] {
            let (_p, places, at) = begun_on_main();
            std::fs::write(at.join("late.txt"), "no\n").unwrap();
            if commits {
                commit(&at, "Refuse late orders");
            }
            let before = (git_in(&at, &["rev-parse", "HEAD"]), git_in(&at, &["status", "--porcelain"]));
            assert_eq!(over(&places, &at), Standing::OwnWork);
            assert_eq!((git_in(&at, &["rev-parse", "HEAD"]), git_in(&at, &["status", "--porcelain"])), before);
            assert!(!at.join("next.txt").exists());
        }
    }

    #[test]
    fn a_branch_of_the_person_is_never_begun_again() {
        let (p, places, at) = begun_on_main();
        git_in(&at, &["switch", "-q", "-c", "mine"]);
        assert_eq!(over(&places, &at), Standing::OwnWork, "its folder is on another branch");
        let mine = start_over(&places, 2, Some(&at), Some("mine"), "main", "next").unwrap();
        assert_eq!(mine, Standing::OwnWork);
        assert_eq!(git_in(&p.root, &["rev-parse", "mine"]), git_in(&p.root, &["rev-parse", "main"]));
    }

    #[test]
    fn without_a_folder_only_the_branch_begins_again() {
        let (p, places, at) = begun_on_main();
        git_in(&p.root, &["worktree", "remove", at.to_str().unwrap()]);
        assert_eq!(over(&places, &at), Standing::Nothing);
        assert_eq!(git_in(&p.root, &["rev-parse", "factory/2"]), git_in(&p.root, &["rev-parse", "next"]));
        assert_eq!(start_over(&places, 7, None, None, "main", "next").unwrap(), Standing::Nothing, "nothing was made");
    }

    #[test]
    fn the_branches_to_choose_from_are_the_projects_own() {
        let (p, places, at) = begun_on_main();
        git_in(&p.root, &["branch", "release/2.4"]);
        git_in(&p.root, &["switch", "-q", "next"]);
        let mut state = State::new("p", "Orders", "web");
        state.delegation.branch = "main".into();
        let mut task = ide_factory::state::TaskRecord::new(2, "Refuse late orders", 1.0);
        task.workspace.path = Some(ide_core::IpcPath(at.clone()));
        task.workspace.branch = Some("factory/2".into());
        state.tasks.insert(2, task);
        let found = work_branches(&places, &state).unwrap();
        assert_eq!((found.main.as_deref(), found.here.as_deref()), (Some("main"), Some("next")));
        assert_eq!(found.others, ["release/2.4"]);
        assert_eq!((found.untouched, found.under_way), (vec![2], vec![]));
        std::fs::write(at.join("late.txt"), "no\n").unwrap();
        let found = work_branches(&places, &state).unwrap();
        assert_eq!((found.untouched, found.under_way), (vec![], vec![2]));
    }

    #[test]
    fn work_handed_over_goes_on_beside_the_persons_branch() {
        let p = project();
        let places = places(&p);
        git_in(&p.root, &["switch", "-q", "-c", "csv-export"]);
        std::fs::write(p.root.join("export.txt"), "half\n").unwrap();
        let mine = commit(&p.root, "Begin the export");
        std::fs::write(p.root.join("own.txt"), "not committed\n").unwrap();
        std::fs::write(p.root.join("notes.txt"), "mine\n").unwrap();

        let at = of_task(&places, &Wanted { start: Some(mine.clone()), ..wanted(2) }).unwrap();
        assert_eq!((on(&at).as_str(), git_in(&at, &["rev-parse", "HEAD"])), ("factory/2", mine.clone()));
        let noted = made::read(&places.data).unwrap().branches[0].path.clone();
        assert_eq!(at.as_os_str(), noted.as_os_str(), "the record and the list write it the same way");
        assert_eq!(std::fs::read_to_string(at.join("own.txt")).unwrap(), "own\n");
        assert!(!at.join("notes.txt").exists());
        std::fs::write(at.join("export.txt"), "whole\n").unwrap();
        commit(&at, "Finish the export");
        // The person's branch, checkout and open files are as they were.
        assert_eq!((on(&p.root).as_str(), git_in(&p.root, &["rev-parse", "csv-export"])), ("csv-export", mine));
        assert_eq!(std::fs::read_to_string(p.root.join("own.txt")).unwrap(), "not committed\n");
        assert_eq!(std::fs::read_to_string(p.root.join("notes.txt")).unwrap(), "mine\n");
        assert_eq!(std::fs::read_to_string(p.root.join("export.txt")).unwrap(), "half\n");
    }

    #[test]
    fn a_commit_that_is_gone_starts_nothing() {
        let p = project();
        let places = places(&p);
        let error = of_task(&places, &Wanted { start: Some("1".repeat(40)), ..wanted(2) }).unwrap_err();
        assert!(error.message.contains("1111111 that #2 goes on from is not on this computer"), "{}", error.message);
        assert!(!p.worktrees.join("factory-2").exists());
        assert_eq!(git_in(&p.root, &["branch", "--format=%(refname:short)"]), "main");
    }

    #[test]
    fn names_the_person_has_are_left_to_them() {
        let p = project();
        let places = places(&p);
        git_in(&p.root, &["branch", "factory/3"]);
        std::fs::create_dir_all(p.worktrees.join("factory-3-2")).unwrap();
        let at = of_task(&places, &wanted(3)).unwrap();
        assert_eq!((on(&at).as_str(), at.file_name().unwrap().to_str()), ("factory/3-3", Some("factory-3-3")));
        let made = made::read(&places.data).unwrap().branches;
        assert_eq!(made.iter().map(|b| b.name.as_str()).collect::<Vec<_>>(), ["factory/3-3"]);
        // Asked again before the record has it: the same one.
        assert_eq!(of_task(&places, &wanted(3)).unwrap(), at);
        // The record has it and its folder is gone.
        std::fs::remove_dir_all(&at).unwrap();
        let known = Wanted { path: Some(at.clone()), branch: Some("factory/3-3".into()), ..wanted(3) };
        assert_eq!(of_task(&places, &known).unwrap(), at);
        assert_eq!(on(&at), "factory/3-3");
    }

    #[test]
    fn a_change_that_was_left_out_is_what_the_task_starts_with() {
        let p = project();
        let places = places(&p);
        std::fs::write(p.root.join("a.txt"), "two\n").unwrap();
        let patch = places.data.join("m1.patch");
        std::fs::write(&patch, format!("{}\n", git_in(&p.root, &["diff"]))).unwrap();
        git_in(&p.root, &["checkout", "-q", "--", "a.txt"]);

        let task = |id| Wanted { patch: Some(patch.clone()), ..wanted(id) };
        let at = of_task(&places, &task(4)).unwrap();
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "two\n");
        // Cut off right after it was applied.
        let begun = made::read(&places.data).unwrap().branches.remove(0);
        made::branch(&places.data, MadeBranch { ready: false, ..begun }).unwrap();
        assert_eq!(of_task(&places, &task(4)).unwrap(), at);
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "two\n");
        // Later the agent goes on in it: nothing is put in again.
        std::fs::write(at.join("a.txt"), "three\n").unwrap();
        assert_eq!(of_task(&places, &task(4)).unwrap(), at);
        assert_eq!(std::fs::read_to_string(at.join("a.txt")).unwrap(), "three\n");

        std::fs::write(p.root.join("a.txt"), "other\n").unwrap();
        commit(&p.root, "meanwhile");
        let error = of_task(&places, &task(5)).unwrap_err();
        assert!(error.message.contains("does not fit the project any more"), "{}", error.message);
        std::fs::remove_file(&patch).unwrap();
        assert!(of_task(&places, &task(6)).unwrap_err().message.contains("not kept any more"));
    }

    /// Task 1 worked in its own folder and was merged into main.
    fn merged(p: &Project) -> (Places, PathBuf, String) {
        let places = places(p);
        let at = of_task(&places, &wanted(1)).unwrap();
        std::fs::write(at.join("late.txt"), "no\n").unwrap();
        let tip = commit(&at, "Refuse late orders");
        git_in(&p.root, &["merge", "-q", "--no-ff", "-m", "Refuse late orders", &tip]);
        (places, at, tip)
    }

    fn branches(p: &Project) -> String {
        git_in(&p.root, &["for-each-ref", "--format=%(refname:short)", "refs/heads"])
    }

    #[test]
    fn a_merged_branch_goes_its_folder_stays_and_a_new_round_has_the_branch_again() {
        let p = project();
        let (places, at, tip) = merged(&p);
        assert_eq!(let_go(&places, "factory/1", Some(&at), "main", &[]).unwrap(), None);
        assert_eq!(branches(&p), "main");
        assert_eq!((on(&at).as_str(), git_in(&at, &["rev-parse", "HEAD"])), ("", tip.clone()));
        assert_eq!(std::fs::read_to_string(at.join("late.txt")).unwrap(), "no\n");
        assert_eq!(let_go(&places, "factory/1", Some(&at), "main", &[]).unwrap(), None, "asked again");

        let known = Wanted { path: Some(at.clone()), branch: Some("factory/1".into()), ..wanted(1) };
        assert_eq!(of_task(&places, &known).unwrap(), at);
        assert_eq!((on(&at).as_str(), git_in(&at, &["rev-parse", "HEAD"])), ("factory/1", tip));
    }

    #[test]
    fn a_branch_that_is_still_needed_stays() {
        let p = project();
        let (places, at, _) = merged(&p);
        let why = |open: &[PathBuf]| let_go(&places, "factory/1", Some(&at), "main", open).unwrap().unwrap();
        assert!(why(std::slice::from_ref(&at)).contains("open"));
        std::fs::write(at.join("notes.txt"), "mine\n").unwrap();
        assert!(why(&[]).contains("in no commit"));
        // Committed, it is in no version.
        commit(&at, "My own fix");
        assert!(why(&[]).contains("does not have all of its commits"));
        assert_eq!((branches(&p).as_str(), on(&at).as_str()), ("factory/1\nmain", "factory/1"));
        // Where the person has it is theirs.
        git_in(&p.root, &["merge", "-q", "factory/1"]);
        git_in(&at, &["switch", "-q", "--detach"]);
        git_in(&p.root, &["switch", "-q", "factory/1"]);
        assert!(why(&[]).contains("another folder"));
        assert_eq!(on(&p.root), "factory/1");
    }

    #[test]
    fn only_a_branch_the_factory_made_is_its_to_delete() {
        let p = project();
        let places = places(&p);
        for (name, made) in [("factory/1", true), ("factory/1-2", true), ("factory/12", false), ("fix/ORD-123", false)]
        {
            assert_eq!(is_made(&places, 1, None, name).unwrap(), made, "{name}");
        }
    }

    /// `there` as the repository `payments` of the factory of `home`.
    fn both(home: &mut Project, there: &Project) -> (Places, Places) {
        super::super::resources::tests::works_in(&mut home.state, "payments", &there.root);
        let own = places(home);
        let at = own.of(&home.state, Some("payments")).unwrap();
        (own, at)
    }

    fn there(task: u32) -> Wanted {
        Wanted { repository: Some("payments".into()), ..wanted(task) }
    }

    #[test]
    fn a_task_elsewhere_gets_its_folder_beside_that_repository() {
        use super::super::resources::tests::{called, whole};
        let (mut p, payments) = (project(), called("payments"));
        let (own, at) = both(&mut p, &payments);
        let before = whole(&p);
        let path = of_task(&at, &there(4)).unwrap();
        assert_eq!(path, payments.worktrees.join("factory-shop-4"));
        assert_eq!(on(&path), "factory/shop-4");
        assert_eq!(of_task(&at, &there(4)).unwrap(), path, "asked again before the record has it");
        assert_eq!(whole(&p), before, "nothing was made in the project itself");
        assert_eq!(on(&payments.root), "main");

        // A task of the same number at home is not that one.
        assert_eq!(on(&of_task(&own, &wanted(4)).unwrap()), "factory/4");
        let branch = |repository| branch_of(&own.data, 4, repository).unwrap();
        assert_eq!(branch(Some("payments")).as_deref(), Some("factory/shop-4"));
        assert_eq!((branch(None).as_deref(), branch(Some("menu"))), (Some("factory/4"), None));
        // What is checked out there later doesn't change what was made.
        git_in(&path, &["switch", "-q", "-c", "mine"]);
        assert_eq!(branch(Some("payments")).as_deref(), Some("factory/shop-4"));
    }

    /// `p` with a remote that has `main`.
    fn with_remote(p: &Project) -> PathBuf {
        let remote = p.dir.path().join("origin.git");
        git_in(&p.root, &["init", "-q", "--bare", remote.to_str().unwrap()]);
        git_in(&p.root, &["remote", "add", "origin", remote.to_str().unwrap()]);
        git_in(&p.root, &["push", "-q", "origin", "main"]);
        remote
    }

    #[test]
    fn a_name_the_remote_has_is_left_to_whoever_has_it() {
        let p = project();
        let places = places(&p);
        let remote = with_remote(&p);
        // Pushed by somebody else since the last fetch.
        git_in(&remote, &["branch", "factory/3", "main"]);
        git_in(&remote, &["branch", "other/factory/4", "main"]);
        assert_eq!(on(&of_task(&places, &wanted(3)).unwrap()), "factory/3-2");
        assert_eq!(on(&of_task(&places, &wanted(4)).unwrap()), "factory/4");
    }

    #[test]
    fn without_the_remote_what_was_fetched_decides() {
        let p = project();
        let places = places(&p);
        let remote = with_remote(&p);
        git_in(&remote, &["branch", "factory/3", "main"]);
        git_in(&remote, &["branch", "factory/3-2", "main"]);
        git_in(&p.root, &["fetch", "-q", "origin"]);
        std::fs::rename(&remote, remote.with_file_name("away.git")).unwrap();
        assert_eq!(on(&of_task(&places, &wanted(3)).unwrap()), "factory/3-3");
        assert_eq!(on(&of_task(&places, &wanted(4)).unwrap()), "factory/4", "work starts offline");
    }
}
