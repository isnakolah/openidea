//! What the host does for a quick task: the build at the hand-over, and Drop with its Undo.

use super::committer::{self, Uncommitted};
use super::git;
use super::resources::Places;
use super::runner::{Running, Stopped};
use super::workspace::{self, Wanted};
use super::{checks, confine, gate, names, review, versions};
use ide_core::{CancellationToken, IdeError, IdeResult, IpcPath};
use ide_factory::engine::quick as record;
use ide_factory::line::Start;
use ide_factory::{
    CommitRules, Fault, Proof, ProofKind, StartKind, State, TaskRecord, TaskState, Workspace, WorkspaceState, secrets,
};
use regex_lite::Regex;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, LazyLock};

/// Lines of a failed build its Builder reads at once.
const SAID: usize = 40;
/// Characters of a message or a line of code that is shown.
const SHOWN: usize = 200;
/// Lines after the name of a failed test in which its place is looked for.
const NEAR: usize = 40;

/// How the build at the hand-over went.
pub(super) enum Built {
    Yes,
    /// No build command is agreed, or it can't run on this computer.
    Skipped,
    /// `said`: for the Builder.
    No {
        said: String,
    },
}

/// Runs the project's build once in the folder of a quick task.
pub(super) async fn build(running: &Arc<Running>, task: u32, cancel: &CancellationToken) -> IdeResult<Built> {
    let _stop = running.stop_with(cancel);
    let Some(line) = running.commands_of(task).await?.build else { return Ok(Built::Skipped) };
    let read = |s: &State| {
        let t = s.tasks.get(&task).filter(|t| !t.finds)?;
        Some((t.workspace.path.as_ref()?.0.clone(), t.holder().map(str::to_owned)))
    };
    let Some((dir, member)) = running.factory.read(read).await? else { return Ok(Built::Skipped) };
    let start = Start { kind: StartKind::Check, task: Some(task), member, what: Some(line.clone()) };
    let builds = |s: &State| s.tasks.get(&task).is_some_and(|t| t.card.state == TaskState::Building);
    let room = super::erase(gate::room(running, start, builds, cancel)).await?;
    let _room = room.ok_or_else(|| IdeError::unavailable(format!("#{task} is not being built any more.")))?;

    let places = running.places_of(task).await?;
    let (at, command, stop) = (dir.clone(), line.clone(), cancel.clone());
    let (ran, found, commit) = super::blocking(move || {
        let ran = checks::run(&at, &command, confine::check(&places, &at).as_ref(), checks::TIMEOUT, &stop)?;
        let found = (!ran.passed()).then(|| fault(&ran.output, &at)).flatten().unwrap_or_default();
        Ok((ran, found, git::head(&at)?))
    })
    .await?;
    // One that took its whole time did run.
    if checks::could_not_run(&ran) && !ran.timed_out {
        tracing::warn!("factory: `{line}` could not be run for #{task}: {}", ran.how());
        return Ok(Built::Skipped);
    }
    if ran.passed() {
        let passed = running.factory.record(|c| {
            record::build_passed(c, task);
            Ok(())
        });
        passed.await?;
        return Ok(Built::Yes);
    }
    let text = ran.log(&line, &commit);
    let bytes = text.len() as f64;
    let digest = running.factory.keep_proof(text, "text/plain").await?;
    let proof = Proof {
        digest,
        kind: ProofKind::Log,
        title: line.clone(),
        detail: Some(ran.how()),
        moment_ms: None,
        bytes,
        available: true,
    };
    let asked = running.factory.record(move |c| record::build_failed(c, task, found, proof)).await?;
    let next = if asked {
        "The person is asked how it goes on. End your turn."
    } else {
        "Nothing was handed over. Fix it, then call board_built again."
    };
    let said = format!("The build `{line}` fails: {}. {next}\n\n{}", ran.how(), ran.tail(SAID));
    Ok(Built::No { said: secrets::mask(&said) })
}

// ---------------------------------------------------------------------------------------------
// Where it failed

/// `src/a.ts:3:5`, `C:\orders\A.cs:12` and `/orders/A.cs:line 12`.
static COLONS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?P<file>(?:[A-Za-z]:[\\/])?[^\s:()\[\]"'`<>|]+):(?:line )?(?P<line>[0-9]+)(?::[0-9]+)?"#).unwrap()
});
/// `src/a.ts(3,5)`
static BRACKETS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?P<file>(?:[A-Za-z]:[\\/])?[^\s:()\[\]"'`<>|]+)\((?P<line>[0-9]+),[0-9]+(?:,[0-9]+)*\)"#).unwrap()
});
/// `File "orders/late.py", line 3`
static QUOTED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"File "(?P<file>[^"]+)", line (?P<line>[0-9]+)"#).unwrap());

/// A place an output names, and what stands after it on the line.
struct Named<'a> {
    file: String,
    /// 0-based.
    line: u32,
    rest: &'a str,
}

/// Where a build or a suite failed, read from its output. Names only files that are in `root`. `None`
/// when the output tells neither a place nor what is wrong.
pub(super) fn fault(output: &str, root: &Path) -> Option<Fault> {
    let output = checks::plain(output);
    let lines: Vec<&str> = output.lines().collect();
    let (place, text) = match checks::failing(&output).into_iter().next() {
        Some(test) => {
            let place = place_of_test(&lines, &test.name, root);
            let text = test.why.map_or_else(|| test.name.clone(), |why| format!("{}: {why}", test.name));
            (place, Some(text))
        }
        None => match error(&lines, root) {
            Some((named, text)) => (Some((named.file, named.line)), text),
            None => (None, lines.iter().find_map(|l| said_by(l)).map(str::to_owned)),
        },
    };
    let code = place.as_ref().and_then(|(file, line)| {
        let text = std::fs::read(root.join(file)).ok()?;
        // What tells a secret may stand above the line.
        let text = secrets::mask(&String::from_utf8_lossy(&text));
        text.lines().nth(*line as usize).and_then(shown)
    });
    let (file, line) = place.unzip();
    let text = text.and_then(|t| shown(&secrets::mask(&t)));
    (file.is_some() || text.is_some()).then_some(Fault { file, line, text, code })
}

/// One line of at most [`SHOWN`] characters; `None` when nothing is in it.
fn shown(text: &str) -> Option<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut = text.char_indices().nth(SHOWN).map(|(at, _)| format!("{}…", &text[..at]));
    Some(cut.unwrap_or(text)).filter(|t| !t.is_empty())
}

fn named<'a>(line: &'a str, root: &Path) -> Option<Named<'a>> {
    [&*QUOTED, &*BRACKETS, &*COLONS].into_iter().flat_map(|form| form.captures_iter(line)).find_map(|found| {
        let number: u32 = found.name("line")?.as_str().parse().ok()?;
        let file = inside(found.name("file")?.as_str(), root)?;
        Some(Named { file, line: number.checked_sub(1)?, rest: &line[found.get(0)?.end()..] })
    })
}

/// `file` as a path below `root`, when it is a file of the project there.
fn inside(file: &str, root: &Path) -> Option<String> {
    let path = Path::new(file.strip_prefix("file://").unwrap_or(file));
    let path = if path.is_absolute() {
        let whole = ide_core::canonicalize(path).ok()?;
        whole.strip_prefix(ide_core::canonicalize(root).ok()?).ok()?.to_path_buf()
    } else {
        path.components().filter(|c| *c != Component::CurDir).collect()
    };
    let own = path.components().all(|c| matches!(c, Component::Normal(name) if name != "node_modules"));
    let there = own && root.join(&path).is_file();
    there.then(|| path.to_string_lossy().replace('\\', "/"))
}

/// The message of a line that begins with "error", without its code: `error[E0308]: mismatched types`.
fn said_by(line: &str) -> Option<&str> {
    let rest = line.trim().strip_prefix("error").or_else(|| line.trim().strip_prefix("Error"))?;
    if !rest.starts_with([':', '[', ' ']) {
        return None;
    }
    let (code, said) = rest.split_once(':')?;
    let said = (!code.trim().contains(' ')).then_some(said.trim())?;
    (!said.is_empty()).then_some(said)
}

/// The first error a compiler reports at a place. Its warnings are none.
fn error<'a>(lines: &[&'a str], root: &Path) -> Option<(Named<'a>, Option<String>)> {
    let mut head: Option<&str> = None;
    let mut warned = false;
    // Python names the innermost place last, and says what went wrong after it.
    let mut traced: Option<(Named<'a>, usize)> = None;
    for (i, line) in lines.iter().copied().enumerate() {
        let text = line.trim();
        if let Some(said) = said_by(text) {
            (head, warned) = (Some(said), false);
        } else if text.starts_with("warning") || text.starts_with("note:") || text.starts_with("help:") {
            (head, warned) = (None, true);
        }
        let Some(at) = named(line, root) else { continue };
        if text.starts_with("File \"") {
            traced = Some((at, i));
            continue;
        }
        if text.starts_with("-->") {
            // rustc says what it is one line above.
            if !warned {
                return Some((at, head.map(str::to_owned)));
            }
            continue;
        }
        let rest = at.rest.trim_start_matches([':', ' ', '-']).trim();
        let is_other = ["warning", "note", "info", "In file included"].iter().any(|word| rest.starts_with(word));
        if is_other || text.starts_with("In file included") {
            continue;
        }
        if let Some(said) = said_by(rest) {
            // .NET names the project after the message.
            let said = said.rsplit_once(" [").filter(|_| said.ends_with("proj]")).map_or(said, |(said, _)| said);
            return Some((at, Some(said.to_owned())));
        }
        if at.rest.starts_with(':') && !rest.is_empty() {
            return Some((at, Some(rest.to_owned())));
        }
        if text.contains("panicked at ") || text.starts_with("at ") || text.starts_with('\u{276f}') {
            let said = head.map(str::to_owned).or_else(|| Some(lines.get(i + 1)?.trim().to_owned()));
            return Some((at, said.filter(|s| !s.is_empty())));
        }
    }
    let (at, i) = traced?;
    let said = lines[i + 1..].iter().find(|l| !l.is_empty() && !l.starts_with(char::is_whitespace));
    Some((at, said.map(|s| (*s).to_owned())))
}

/// The first place named under a failed test.
fn place_of_test(lines: &[&str], name: &str, root: &Path) -> Option<(String, u32)> {
    let heads = lines.iter().enumerate().filter(|(_, l)| l.contains(name) && !l.trim_start().starts_with("test "));
    heads.map(|(i, _)| i).find_map(|i| {
        // The name of a test may hold its file, without a line.
        let under = lines[i..].iter().take(NEAR).enumerate();
        under
            .take_while(|(n, l)| *n == 0 || !l.starts_with("---- "))
            .find_map(|(_, l)| named(l, root))
            .map(|at| (at.file, at.line))
    })
}

// ---------------------------------------------------------------------------------------------
// Drop and Undo

/// Ends the message of the commit with what was in no commit, so that a repeated Drop knows it.
const TRAILER: &str = "Factory-Dropped";

/// Keeps the last commit of the task and what is in none, then removes its folder and branch. Answers
/// both. What `rules` leave out of a commit, such as a secret, goes with the folder. Cut off at any
/// point and asked again, it goes on.
pub(super) fn drop_work(
    places: &Places,
    task: &TaskRecord,
    rules: &CommitRules,
) -> Result<(Option<String>, Option<String>), Stopped> {
    let (root, id) = (&places.root, task.card.id);
    let hidden = names::dropped_ref(places, id);
    let branch = task.workspace.branch.as_deref();
    let top = match &task.workspace.path {
        Some(path) => Some(versions::checkout_root(&path.0, &git::project_folder(root)?)),
        None => None,
    };
    if let Some(top) = top.as_deref() {
        if !places.worktrees.is_dir() {
            // Its disk may not be connected now.
            return Err(IdeError::unavailable(format!("{} can't be reached now", places.worktrees.display())).into());
        }
        // What an attempt that was cut off had put aside is kept already.
        remove_folder(&aside(top))?;
    }
    let there = top.as_deref().filter(|top| top.is_dir());
    let (tip, saved) = match there {
        Some(top) => {
            may_drop(places, top, branch)?;
            put_away(places, top, task, rules, &hidden)?
        }
        None => {
            let kept = kept(root, &hidden, id)?;
            let at = match branch {
                Some(name) => git::commit_of(root, &git::branch_ref(name))?,
                None => None,
            };
            match (at, kept) {
                (Some(at), Some((tip, saved))) if tip == at => (tip, saved),
                (Some(at), _) => {
                    git::text(root, &["update-ref", &hidden, &at])?;
                    (at, None)
                }
                (None, Some(kept)) => kept,
                (None, None) => return Ok((None, None)),
            }
        }
    };
    if let Some(top) = top.as_deref() {
        // Git still lists the folder that is gone: that entry ends, and no other.
        let listed = git::text(root, &["worktree", "list", "--porcelain"])?;
        let name = resolved(top);
        for at in listed.lines().filter_map(|l| l.strip_prefix("worktree ")) {
            if resolved(Path::new(at)) == name && !top.exists() {
                git::text(root, &["worktree", "remove", "--force", "--force", at])?;
            }
        }
        super::saved::gone(top);
        if let Err(e) = remove_folder(&aside(top)) {
            // Its work is kept, and nothing uses it any more.
            tracing::warn!("factory: {} stays: {}", aside(top).display(), e.message);
        }
    }
    // A branch of the person is theirs.
    if let Some(name) = branch
        && workspace::is_made(places, id, task.card.repository.as_deref(), name)?
    {
        review::forget_branch(root, name, &tip)?;
    }
    Ok((Some(tip), saved))
}

/// `path` without the links that lead to its folder. It may be gone itself.
fn resolved(path: &Path) -> PathBuf {
    let folder = path.parent().and_then(|p| ide_core::canonicalize(p).ok());
    folder.zip(path.file_name()).map_or_else(|| path.to_path_buf(), |(folder, name)| folder.join(name))
}

/// Where the folder goes in one step before it is deleted: one that is half deleted looks like work.
fn aside(top: &Path) -> PathBuf {
    let name = top.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    top.with_file_name(format!("{name}.dropped"))
}

fn remove_folder(at: &Path) -> IdeResult<()> {
    match std::fs::remove_dir_all(at) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Refuses a folder that is not the task's own to remove.
fn may_drop(places: &Places, top: &Path, branch: Option<&str>) -> Result<(), Stopped> {
    let canon = |p: &Path| ide_core::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let (at, all) = (canon(top), canon(&places.worktrees));
    let own = at != all && at.starts_with(&all) && !versions::same(top, &places.root);
    if !own || !git::top(top).is_ok_and(|found| versions::same(&found, top)) {
        return Err(Stopped::because(format!("{} is no folder the factory made for it", top.display())));
    }
    let on = git::run(top, &["symbolic-ref", "--quiet", "--short", "HEAD"])?;
    let on = on.stdout.trim();
    match branch {
        Some(own) if !on.is_empty() && on != own => {
            Err(Stopped::because(format!("Its folder is on the branch {on}, not on {own}. Switch it back first")))
        }
        _ => Ok(()),
    }
}

/// Keeps what is in the folder under `hidden` and moves the folder out of the way.
fn put_away(
    places: &Places,
    top: &Path,
    task: &TaskRecord,
    rules: &CommitRules,
    hidden: &str,
) -> Result<(String, Option<String>), Stopped> {
    let id = task.card.id;
    let index = places.data.join(format!("drop-{id}.index"));
    let hold = || -> Result<(String, Option<String>), Stopped> {
        let tip = git::head(top)?;
        let all = all_of(top, task, rules, &index)?;
        let saved = if all.tree == git::tree(top, &tip)? { None } else { Some(commit(top, &all.tree, &tip, id)?) };
        let keeps = saved.as_deref().unwrap_or(&tip);
        git::text(&places.root, &["update-ref", hidden, keeps])?;
        if git::commit_of(&places.root, hidden)?.as_deref() != Some(keeps) {
            return Err(IdeError::unavailable("What was built could not be kept").into());
        }
        let away = aside(top);
        std::fs::rename(top, &away).map_err(IdeError::from)?;
        // Somebody may have written there until now.
        let same = git::head(&away).is_ok_and(|head| head == tip)
            && all_of(&away, task, rules, &index).is_ok_and(|now| now == all);
        if !same {
            std::fs::rename(&away, top).map_err(IdeError::from)?;
            // It may have what was written there between the look and the copy. All is in the folder.
            git::text(&places.root, &["update-ref", "-d", hidden])?;
            return Err(IdeError::unavailable("Something was written in its folder just now").into());
        }
        Ok((tip, saved))
    };
    let done = hold();
    let _ = std::fs::remove_file(&index);
    done
}

/// What is in no commit, as [`committer::uncommitted`] keeps it.
fn all_of(top: &Path, task: &TaskRecord, rules: &CommitRules, index: &Path) -> Result<Uncommitted, Stopped> {
    let all = committer::uncommitted(top, task, rules, index)?;
    // Git keeps only the number of a commit for a repository inside, not what is in it.
    match all.modules.first() {
        Some(path) => Err(Stopped::because(format!(
            "{} is a repository of its own, and what is in it can't be kept. Move it somewhere else first",
            secrets::mask(path)
        ))),
        None => Ok(all),
    }
}

fn commit(top: &Path, tree: &str, on: &str, id: u32) -> IdeResult<String> {
    let message = format!("What was in no commit when it was dropped\n\n{TRAILER}: #{id}");
    let mut args = git::identity(top)?;
    args.extend(["commit-tree", tree, "-p", on, "-m", &message].map(str::to_owned));
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    Ok(git::text(top, &args)?.trim().to_owned())
}

/// The last commit an earlier Drop kept, and the one with what was in none.
fn kept(root: &Path, hidden: &str, id: u32) -> IdeResult<Option<(String, Option<String>)>> {
    let Some(kept) = git::commit_of(root, hidden)? else { return Ok(None) };
    let message = git::text(root, &["log", "-n", "1", "--format=%B", &kept, "--"])?;
    let mark = format!("{TRAILER}: #{id}");
    let on = if message.lines().any(|l| l == mark) { git::commit_of(root, &format!("{kept}^"))? } else { None };
    Ok(Some(match on {
        Some(tip) => (tip, Some(kept)),
        None => (kept, None),
    }))
}

/// Makes the branch and the folder of a dropped task again. What was in no commit is in none again.
pub(super) fn bring_back(places: &Places, task: &TaskRecord) -> Result<Workspace, Stopped> {
    let (root, id) = (&places.root, task.card.id);
    let gone = || Stopped::because(format!("What was built for #{id} is not kept any more"));
    let dropped = task.quick.as_ref().and_then(|q| q.dropped.as_ref()).ok_or_else(gone)?;
    let tip = dropped.tip.as_deref().ok_or_else(gone)?;
    for commit in [Some(tip), dropped.saved.as_deref()].into_iter().flatten() {
        git::commit_of(root, commit)?.ok_or_else(gone)?;
    }
    let branch = dropped.branch.clone().unwrap_or_else(|| names::task_branch(places, id));
    let name = git::branch_ref(&branch);
    match git::commit_of(root, &name)? {
        Some(at) if at == tip => {}
        Some(_) => {
            return Err(Stopped::because(format!("There is another branch {branch} now. Rename it first")));
        }
        // Only when nobody made it meanwhile.
        None => drop(git::text(root, &["update-ref", &name, tip, &"0".repeat(tip.len())])?),
    }
    let wanted = Wanted {
        task: id,
        path: None,
        branch: Some(branch.clone()),
        start: Some(tip.to_owned()),
        patch: None,
        ticket: None,
        pull_request: false,
        base: String::new(),
        repository: task.card.repository.clone(),
    };
    let path = workspace::of_task(places, &wanted)?;
    if let Some(saved) = &dropped.saved {
        git::text(&git::top(&path)?, &["restore", &format!("--source={saved}"), "--worktree", "--", ":/"])?;
    }
    let hidden = names::dropped_ref(places, id);
    if git::commit_of(root, &hidden)?.is_some() {
        git::text(root, &["update-ref", "-d", &hidden])?;
    }
    Ok(Workspace {
        state: WorkspaceState::Ready,
        path: Some(IpcPath(path)),
        branch: Some(branch),
        note: None,
        running: None,
        on: None,
    })
}

#[cfg(test)]
mod tests {
    use super::super::versions::tests::{Project, commit, git_in, project};
    use super::*;
    use ide_factory::WorkSteps;
    use ide_factory::state::Dropped;

    fn places(p: &Project) -> Places {
        let data = p.dir.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        Places { root: p.root.clone(), data, worktrees: p.worktrees.clone(), tag: String::new() }
    }

    fn write(top: &Path, path: &str, text: &str) {
        std::fs::create_dir_all(top.join(path).parent().unwrap()).unwrap();
        std::fs::write(top.join(path), text).unwrap();
    }

    /// Task 1 with one commit, and an edited, a new, a deleted and an ignored file.
    fn quick() -> (Project, Places, PathBuf, String) {
        let mut p = project();
        write(&p.root, "src/gone.ts", "old\n");
        commit(&p.root, "Something to delete");
        let at = p.worktree(1);
        write(&at, "src/late.ts", "one\n");
        let tip = commit(&at, "Refuse late orders");
        write(&at, "src/late.ts", "two\n");
        write(&at, "src/new.ts", "new\n");
        std::fs::remove_file(at.join("src/gone.ts")).unwrap();
        write(&at, ".env.local", "PORT=1\n");
        let task = p.state.tasks.get_mut(&1).unwrap();
        task.work_steps = WorkSteps::QUICK;
        task.quick = Some(Default::default());
        let places = places(&p);
        (p, places, at, tip)
    }

    fn drop_now(places: &Places, task: &TaskRecord) -> Result<(Option<String>, Option<String>), Stopped> {
        drop_work(places, task, &CommitRules::default())
    }

    fn dropped(p: &Project, tip: Option<String>, saved: Option<String>) -> TaskRecord {
        let mut task = p.state.tasks[&1].clone();
        let branch = task.workspace.branch.take();
        task.workspace.path = None;
        task.quick.as_mut().unwrap().dropped =
            Some(Dropped { at_ms: 1.0, question: "result-1".into(), branch, tip, saved });
        task
    }

    fn branches(p: &Project) -> String {
        git_in(&p.root, &["for-each-ref", "--format=%(refname:short)", "refs/heads/factory/"])
    }

    #[test]
    fn what_was_dropped_comes_back_as_it_was() {
        let (p, places, at, tip) = quick();
        let before = git_in(&at, &["status", "--porcelain"]);
        let (kept, saved) = drop_now(&places, &p.state.tasks[&1]).unwrap();
        assert_eq!(kept.as_deref(), Some(tip.as_str()));
        assert!(!at.exists() && !aside(&at).exists() && branches(&p).is_empty());
        assert!(!git_in(&p.root, &["worktree", "list"]).contains("t-1"));
        let files = git_in(&p.root, &["ls-tree", "-r", "--name-only", saved.as_deref().unwrap()]);
        assert!(files.contains("src/new.ts") && !files.contains("src/gone.ts") && !files.contains(".env.local"));

        // Asked again after it was cut off, it says the same.
        let again = drop_now(&places, &p.state.tasks[&1]).unwrap();
        assert_eq!(again, (kept.clone(), saved.clone()));

        let task = dropped(&p, kept, saved);
        let back = bring_back(&places, &task).unwrap();
        let folder = back.path.unwrap().0;
        assert_eq!((back.state, back.branch.as_deref()), (WorkspaceState::Ready, Some("factory/1")));
        assert_eq!(git_in(&folder, &["rev-parse", "HEAD"]), tip);
        assert_eq!(git_in(&folder, &["branch", "--show-current"]), "factory/1");
        assert_eq!(git_in(&folder, &["status", "--porcelain"]), before);
        assert_eq!(std::fs::read_to_string(folder.join("src/late.ts")).unwrap(), "two\n");
        assert_eq!(git::commit_of(&p.root, &names::dropped_ref(&places, 1)).unwrap(), None);
        // The same once more: the record had not heard of it.
        assert_eq!(bring_back(&places, &task).unwrap().path.unwrap().0, folder);
    }

    #[test]
    fn what_no_commit_may_have_is_not_kept() {
        let (p, places, at, tip) = quick();
        let secret = ["f2Lm9Pz4", "Rt8Wn3Vb"].concat();
        let line = format!("const token: string = \"{secret}\";\n");
        write(&at, "src/key.ts", &line);
        write(&at, "src/late.ts", &format!("two\n{line}"));
        write(&at, "orders.pem", "a certificate\n");
        write(&at, "tmp/notes.txt", "a note\n");
        let (kept, saved) = drop_now(&places, &p.state.tasks[&1]).unwrap();
        assert_eq!((kept.as_deref(), at.exists()), (Some(tip.as_str()), false));

        let hidden = names::dropped_ref(&places, 1);
        assert_eq!(git::commit_of(&p.root, &hidden).unwrap(), saved);
        let changed = git_in(&p.root, &["diff", "--name-status", "--no-renames", &tip, &hidden]);
        assert_eq!(changed.lines().collect::<Vec<_>>(), ["D\tsrc/gone.ts", "A\tsrc/new.ts"]);
        // Not in the store either, where no ref leads to it.
        let all = ["cat-file", "--batch-all-objects", "--batch", "--unordered"];
        let store = git::bytes(&p.root, &all, None, None).unwrap();
        assert!(!String::from_utf8_lossy(&store).contains(&secret));

        let folder = bring_back(&places, &dropped(&p, kept, saved)).unwrap().path.unwrap().0;
        assert_eq!(std::fs::read_to_string(folder.join("src/late.ts")).unwrap(), "one\n");
        assert!(folder.join("src/new.ts").exists() && !folder.join("src/gone.ts").exists());
        assert!(["src/key.ts", "orders.pem", "tmp/notes.txt"].iter().all(|f| !folder.join(f).exists()));
    }

    #[test]
    fn a_drop_that_was_cut_off_goes_on() {
        // The folder was put aside and half deleted.
        let (p, places, at, tip) = quick();
        let (task, rules) = (&p.state.tasks[&1], CommitRules::default());
        let (_, saved) = put_away(&places, &at, task, &rules, &names::dropped_ref(&places, 1)).unwrap();
        assert!(!at.exists() && aside(&at).exists() && saved.is_some());
        std::fs::remove_dir_all(aside(&at).join("src")).unwrap();
        assert_eq!(drop_now(&places, &p.state.tasks[&1]).unwrap(), (Some(tip), saved));
        assert!(!aside(&at).exists() && branches(&p).is_empty());
    }

    #[test]
    fn with_everything_committed_only_the_last_commit_is_kept() {
        let mut p = project();
        let at = p.worktree(1);
        write(&at, "src/late.ts", "one\n");
        let tip = commit(&at, "Refuse late orders");
        let places = places(&p);
        assert_eq!(drop_now(&places, &p.state.tasks[&1]).unwrap(), (Some(tip.clone()), None));
        assert_eq!(git::commit_of(&p.root, &names::dropped_ref(&places, 1)).unwrap(), Some(tip.clone()));
        assert_eq!(drop_now(&places, &p.state.tasks[&1]).unwrap(), (Some(tip), None));
    }

    #[test]
    fn a_task_without_a_folder_has_nothing_to_keep() {
        let p = project();
        let task = TaskRecord::new(7, "Refuse late orders", 0.0);
        assert_eq!(drop_now(&places(&p), &task).unwrap(), (None, None));
    }

    #[test]
    fn a_branch_of_the_person_stays() {
        let (mut p, places, at, tip) = quick();
        git_in(&at, &["branch", "-m", "late-orders"]);
        p.state.tasks.get_mut(&1).unwrap().workspace.branch = Some("late-orders".into());
        drop_now(&places, &p.state.tasks[&1]).unwrap();
        assert!(!at.exists());
        assert_eq!(git::commit_of(&p.root, "refs/heads/late-orders").unwrap(), Some(tip));
    }

    #[test]
    fn what_can_not_be_kept_is_not_dropped() {
        let (p, places, at, _) = quick();
        let stays = |said: &str| {
            let stopped = drop_now(&places, &p.state.tasks[&1]).unwrap_err();
            assert!(stopped.for_good && stopped.message.contains(said), "{stopped:?}");
            assert!(at.join("src/new.ts").exists() && branches(&p).contains("factory/1"));
        };
        let inner = at.join("vendor/kitchen");
        std::fs::create_dir_all(&inner).unwrap();
        git_in(&inner, &["init", "-q", "-b", "main"]);
        write(&inner, "a.txt", "a\n");
        git_in(&inner, &["add", "-A"]);
        git_in(&inner, &["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "-m", "x"]);
        stays("vendor/kitchen is a repository of its own");
        std::fs::remove_dir_all(at.join("vendor")).unwrap();

        git_in(&at, &["switch", "-q", "-c", "other"]);
        stays("on the branch other");
    }

    #[test]
    fn only_a_folder_of_the_factory_is_removed() {
        let (mut p, places, _, _) = quick();
        let task = p.state.tasks.get_mut(&1).unwrap();
        task.workspace.path = Some(IpcPath(p.root.clone()));
        let stopped = drop_now(&places, task).unwrap_err();
        assert!(stopped.for_good && p.root.join(".git").exists(), "{stopped:?}");
    }

    #[test]
    fn nothing_comes_back_over_another_branch_or_from_nothing() {
        let (p, places, _, _) = quick();
        assert!(bring_back(&places, &dropped(&p, None, None)).unwrap_err().for_good);
        assert!(bring_back(&places, &dropped(&p, Some("1".repeat(40)), None)).unwrap_err().for_good);
        let (tip, saved) = drop_now(&places, &p.state.tasks[&1]).unwrap();
        git_in(&p.root, &["branch", "factory/1", "main"]);
        let stopped = bring_back(&places, &dropped(&p, tip, saved)).unwrap_err();
        assert!(stopped.for_good && stopped.message.contains("another branch factory/1"), "{stopped:?}");
    }

    /// A project with `src/late.ts` and more, whose third line is `  return open;`.
    fn sources() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for file in ["src/late.ts", "src/late.rs", "src/Late.cs", "orders/late.py", "late.go", "src/late.test.ts"] {
            write(dir.path(), file, "// one\n// two\n  return open;\n");
        }
        dir
    }

    #[test]
    fn the_place_of_an_error_is_read_from_what_a_compiler_says() {
        let dir = sources();
        let whole = dir.path().join("src/Late.cs");
        let dotnet = format!(
            "{0}(1,2): warning CS0168: never used [/w/Orders.csproj]\n{0}(3,5): error CS0103: The name 'open' does not \
             exist [/w/Orders.csproj]",
            whole.display()
        );
        let rust =
            "warning: unused variable\n --> src/late.rs:1:5\n\nerror[E0308]: mismatched types\n --> src/late.rs:3:9\n";
        let python = "Traceback (most recent call last):\n  File \"orders/late.py\", line 1, in <module>\n  File \
                      \"orders/late.py\", line 3, in late\n    return open\nNameError: name 'open' is not defined\n";
        for (output, file, said) in [
            (rust, "src/late.rs", "mismatched types"),
            ("src/late.ts(3,5): error TS2304: Cannot find name 'open'.", "src/late.ts", "Cannot find name 'open'."),
            ("src/late.ts:3:5 - error TS2304: Cannot find name 'open'.", "src/late.ts", "Cannot find name 'open'."),
            ("# orders\n./late.go:3:5: undefined: open", "late.go", "undefined: open"),
            ("late.go:1:1: warning: old\nlate.go:3:5: error: not open", "late.go", "not open"),
            (&dotnet, "src/Late.cs", "The name 'open' does not exist"),
            (python, "orders/late.py", "NameError: name 'open' is not defined"),
        ] {
            let found = fault(output, dir.path()).unwrap();
            assert_eq!((found.file.as_deref(), found.line), (Some(file), Some(2)), "{output}");
            assert_eq!(found.text.as_deref(), Some(said), "{output}");
            assert_eq!(found.code.as_deref(), Some("return open;"), "{output}");
        }
    }

    #[test]
    fn the_place_of_a_failed_test_is_read_under_its_name() {
        let dir = sources();
        let cargo = "running 2 tests\ntest late::opens ... ok\ntest late::refuses ... FAILED\n\nfailures:\n\n---- \
                     late::refuses stdout ----\n\nthread 'late::refuses' panicked at src/late.rs:3:9:\nit was \
                     taken\n\ntest result: FAILED. 1 passed; 1 failed\n";
        let vitest = " FAIL  src/late.test.ts > late > refuses\nAssertionError: expected true to be false\n \u{276f} \
                      src/late.test.ts:3:20\n";
        let dotnet = "  Failed Orders.Late.Refuses [12 ms]\n  Error Message:\n   It was taken\n  Stack Trace:\n     at \
                      Orders.Late.Refuses() in src/Late.cs:line 3\n";
        for (output, file, said) in [
            (cargo, "src/late.rs", "refuses: it was taken"),
            (vitest, "src/late.test.ts", "refuses: expected true to be false"),
            (dotnet, "src/Late.cs", "Refuses: It was taken"),
        ] {
            let found = fault(output, dir.path()).unwrap();
            assert_eq!((found.file.as_deref(), found.line), (Some(file), Some(2)), "{output}");
            assert_eq!(found.text.as_deref(), Some(said), "{output}");
        }
    }

    #[test]
    fn a_place_outside_the_project_is_not_named() {
        let dir = sources();
        write(dir.path(), "node_modules/kit/a.js", "a\nb\nc\n");
        for output in [
            "node_modules/kit/a.js:3:1: error: broken",
            "/usr/include/late.h:3:1: error: broken",
            "../late.go:3:1: broken",
            "Listening on localhost:3000",
            "",
        ] {
            assert_eq!(fault(output, dir.path()), None, "{output}");
        }
        let linker = fault("error: linking with `cc` failed\n", dir.path()).unwrap();
        assert_eq!(linker.text.as_deref(), Some("linking with `cc` failed"));
    }

    #[cfg(unix)]
    mod builds {
        use super::*;
        use ide_factory::state::Lease;
        use ide_factory::{Factory, FactoryPaths, Role};

        const LIMIT: std::time::Duration = std::time::Duration::from_secs(60);

        /// A test that hangs fails instead. The token ends a command that still runs: the runtime waits for it.
        async fn in_time(test: impl AsyncFnOnce(CancellationToken)) {
            let cancel = CancellationToken::new();
            if tokio::time::timeout(LIMIT, test(cancel.clone())).await.is_err() {
                cancel.cancel();
                panic!("it did not end in {LIMIT:?}");
            }
        }

        struct Shop {
            p: Project,
            running: Arc<Running>,
            /// `running` only knows it weakly.
            _host: Arc<crate::Host>,
        }

        impl Drop for Shop {
            fn drop(&mut self) {
                self.running.halt();
            }
        }

        /// Quick task 1 in the hands of its Builder. `build`: what the person agreed to.
        async fn shop(build: Option<&str>) -> Shop {
            let mut p = project();
            let at = p.worktree(1);
            write(&at, "late.go", "a\nb\n  return open\n");
            let places = places(&p);
            let base = p.dir.path().join("host");
            std::fs::create_dir_all(&base).unwrap();
            let host = crate::Host::new(crate::HostConfig::for_test(&base)).shared();
            let paths = FactoryPaths { root: places.root.clone(), data: places.data.clone() };
            let factory = Factory::activate(paths, super::super::super::on_word::tests::setup()).await.unwrap();
            let mut task = p.state.tasks[&1].clone();
            task.work_steps = WorkSteps::QUICK;
            task.quick = Some(Default::default());
            task.card.state = TaskState::Building;
            let put = factory.record(move |c| {
                let member = c.state.members.iter_mut().find(|m| m.role == Role::Builder).unwrap();
                member.task = Some(1);
                let until_ms = c.now_ms + 3_600_000.0;
                task.lease = Some(Lease { member: member.name.clone(), generation: 1, until_ms });
                c.state.tasks.insert(1, task);
                c.touch(1);
                Ok(())
            });
            put.await.unwrap();
            if let Some(line) = build {
                let agreement = p.root.join(ide_factory::policy::AGREEMENT);
                std::fs::create_dir_all(&agreement).unwrap();
                std::fs::write(agreement.join("factory.toml"), format!("build = {line:?}\n")).unwrap();
            }
            let running = Running::start(&host, factory, places, "orders".into(), false);
            // Nothing goes before the machine was looked at, and only a factory that works does that.
            running.gate.looked(running.gate.look());
            Shop { p, running, _host: host }
        }

        async fn build(shop: &Shop, cancel: &CancellationToken) -> IdeResult<Built> {
            super::super::build(&shop.running, 1, cancel).await
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_build_runs_in_the_folder_of_the_task() {
            in_time(async |cancel| {
                let shop = shop(Some("test -f late.go")).await;
                assert!(!shop.p.root.join("late.go").exists());
                assert!(matches!(build(&shop, &cancel).await.unwrap(), Built::Yes));
            })
            .await;
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_build_that_fails_is_said_to_its_builder() {
            in_time(async |cancel| {
                let shop = shop(Some("echo late.go:3:5: undefined: open; exit 2")).await;
                let Built::No { said } = build(&shop, &cancel).await.unwrap() else { panic!("it does not build") };
                assert!(said.contains("exit code 2") && said.contains("undefined: open"), "{said}");
                assert!(said.contains("board_built"), "{said}");
            })
            .await;
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn without_a_build_or_its_program_nothing_is_held_up() {
            in_time(async |cancel| {
                for line in [None, Some("exit 127")] {
                    let shop = shop(line).await;
                    assert!(matches!(build(&shop, &cancel).await.unwrap(), Built::Skipped), "{line:?}");
                }
            })
            .await;
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_build_that_is_stopped_is_no_try() {
            in_time(async |cancel| {
                let shop = shop(Some("touch begun; sleep 600")).await;
                let begun = shop.p.state.tasks[&1].workspace.path.as_ref().unwrap().0.join("begun");
                let stop = async {
                    while !begun.exists() {
                        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                    }
                    cancel.cancel();
                };
                let (ended, ()) = tokio::join!(build(&shop, &cancel), stop);
                assert!(matches!(ended, Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled));
                let tries = shop.running.factory.read(|s| s.tasks[&1].quick.as_ref().unwrap().build_tries).await;
                assert_eq!(tries.unwrap(), 0);
            })
            .await;
        }
    }
}
