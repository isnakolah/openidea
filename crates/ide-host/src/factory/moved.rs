//! A Builder says that its task belongs in another repository, and what becomes of the folder it leaves.
//!
//! The host looks up every line the Builder names and counts what is written so far; the engine asks the
//! person ([`ide_factory::engine::moved`]). A folder that was left is never touched here: this only says
//! which ones a clean-up may look at.

use super::reading::copies::{self, NeighbourCopy};
use super::reading::digest;
use super::resources::Places;
use super::runner::Running;
use super::{blocking, git, made, review, versions};
use ide_agent::AgentTaskFactory;
use ide_core::{IdeError, IdeResult, IpcPath};
use ide_factory::change::Change;
use ide_factory::engine::moved::{so_far, written};
use ide_factory::policy::plain_path;
use ide_factory::repositories::elsewhere;
use ide_factory::setup::is_secret_file;
use ide_factory::state::TaskRecord;
use ide_factory::{
    Actor, BriefEvidence, BriefEvidenceKind, CodePlace, DecisionKind, FactoryAction, FactoryRequest, HOME, Left,
    RepositoryId, Role, State, TaskState, secrets,
};
use serde::Deserialize;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Lines of evidence that are looked up.
const LINES: usize = 6;
const WORDS: usize = 160;
const WHY: usize = 600;
const LARGEST: u64 = 2 << 20;

/// What `board_wrong_repository` is called with.
#[derive(Clone, Debug, Deserialize)]
pub struct Wrong {
    /// Its id, or the name it has in the factory.
    repository: String,
    why: String,
    #[serde(default)]
    evidence: Vec<Line>,
}

#[derive(Clone, Debug, Deserialize)]
struct Line {
    text: String,
    file: String,
    /// From 1.
    line: u32,
    /// Whose file it is; the one that is worked in when it is left out.
    repository: Option<String>,
}

/// One line of at most `most` characters, without secrets.
fn in_a_line(text: &str, most: usize) -> String {
    let text = secrets::mask(text).split_whitespace().collect::<Vec<_>>().join(" ");
    match text.char_indices().nth(most) {
        Some((end, _)) => format!("{}…", text[..end].trim_end()),
        None => text,
    }
}

fn id_of(repository: Option<&str>) -> &str {
    elsewhere(repository).unwrap_or(HOME)
}

/// The repository somebody names by its id or its name.
fn named(state: &State, given: &str) -> Option<RepositoryId> {
    let given = given.trim();
    if given == HOME || given.eq_ignore_ascii_case(&state.title) {
        return Some(HOME.into());
    }
    let by_id = state.repositories.iter().find(|r| r.id == given);
    by_id.or_else(|| state.repositories.iter().find(|r| r.name.eq_ignore_ascii_case(given))).map(|r| r.id.clone())
}

/// The line as a place, when it is there and says something.
fn place_at(copy: &NeighbourCopy, file: &str, line: u32) -> Option<CodePlace> {
    let given = Path::new(file.trim());
    let path = plain_path(&given.strip_prefix(&copy.dir).unwrap_or(given).to_string_lossy())?;
    let is_gits = path.split('/').any(|part| part.eq_ignore_ascii_case(".git"));
    if path.is_empty() || is_gits || is_secret_file(&path) {
        return None;
    }
    let line = line.checked_sub(1)?;
    let real = ide_core::canonicalize(copy.dir.join(&path)).ok()?;
    if !real.starts_with(ide_core::canonicalize(&copy.dir).ok()?) || std::fs::metadata(&real).ok()?.len() > LARGEST {
        return None;
    }
    let text = std::fs::read(real).ok()?;
    let text = String::from_utf8_lossy(&text);
    let said = text.lines().nth(line as usize).filter(|l| !l.trim().is_empty())?;
    Some(CodePlace { path, line, commit: copy.commit.clone(), digest: digest(said) })
}

/// The lines that are there, and what is said of the others.
fn look_up(copies: &[NeighbourCopy], lines: Vec<(Option<RepositoryId>, Line)>) -> (Vec<BriefEvidence>, Vec<String>) {
    let (mut found, mut dropped) = (Vec::new(), Vec::new());
    for (repository, line) in lines.into_iter().take(LINES) {
        let copy = repository.as_ref().and_then(|id| copies.iter().find(|c| c.repository == *id));
        match copy.and_then(|c| place_at(c, &line.file, line.line)) {
            Some(at) => found.push(BriefEvidence {
                kind: BriefEvidenceKind::File,
                text: in_a_line(&line.text, WORDS),
                repository,
                at: Some(at),
                ticket: None,
                task: None,
            }),
            None => dropped.push(format!("line {} of `{}`", line.line, in_a_line(&line.file, WORDS))),
        }
    }
    (found, dropped)
}

/// What is written in a folder since its work began, in commits and beside them.
#[derive(Clone, Debug, PartialEq)]
struct Count {
    files: u32,
    added: u32,
    removed: u32,
    base: String,
}

fn count(places: &Places, folder: &Path, task: u32, repository: Option<&str>, branch: &str) -> IdeResult<Count> {
    let target = review::base_in(places, true, branch, false);
    let common = git::run(folder, &["merge-base", "HEAD", &target])?;
    let base = if common.ok {
        common.stdout.trim().to_owned()
    } else {
        let own = |b: &&made::MadeBranch| b.task == task && id_of(b.repository.as_deref()) == id_of(repository);
        let begun = made::read(&places.data)?.branches.iter().rev().find(own).map(|b| b.start.clone());
        begun.ok_or_else(|| IdeError::unavailable("Nobody knows where the work began"))?
    };
    let diff = ["diff", "--no-ext-diff", "--no-textconv", "-M", "--numstat", "-z", &base, "--"];
    let changed = git::counted(&git::text(folder, &diff)?);
    let top = PathBuf::from(git::text(folder, &["rev-parse", "--show-toplevel"])?);
    let new = versions::listing(&top, &["ls-files", "-z", "--others", "--exclude-standard"])?;
    let mut out = Count { files: 0, added: 0, removed: 0, base };
    for (file, _) in changed {
        (out.files, out.added, out.removed) = (out.files + 1, out.added + file.added, out.removed + file.removed);
    }
    for path in new.iter().filter(|p| !git::made_by_ide(p)) {
        out.files += 1;
        let file = top.join(path);
        // A link's target is not looked at, and a large file is counted as one without lines.
        if std::fs::symlink_metadata(&file).is_ok_and(|m| m.is_file() && m.len() <= LARGEST) {
            out.added += String::from_utf8_lossy(&std::fs::read(&file)?).lines().count() as u32;
        }
    }
    Ok(out)
}

/// The tool `board_wrong_repository`: the Builder's turn ends with it.
pub async fn said(running: &Arc<Running>, seat: &AgentTaskFactory, role: Role, wrong: Wrong) -> IdeResult<String> {
    if role != Role::Builder {
        return Err(IdeError::invalid("Only the Builder of a task says that it belongs in another repository."));
    }
    let task = seat.task.ok_or_else(|| IdeError::invalid("You have no task now."))?;
    let asked = running.factory.read(|s| {
        let to = named(s, &wrong.repository).ok_or_else(|| {
            let known: Vec<&str> = std::iter::once(HOME).chain(s.repositories.iter().map(|r| r.id.as_str())).collect();
            IdeError::not_found(format!("The factory knows no such repository. It knows: {}.", known.join(", ")))
        })?;
        let t = s.tasks.get(&task).ok_or_else(|| IdeError::not_found(format!("There is no task #{task}.")))?;
        let here = t.repository().map(str::to_owned);
        let lines = wrong.evidence.iter().cloned().map(|l| {
            let of = l.repository.as_deref().map_or_else(|| Some(id_of(here.as_deref()).to_owned()), |r| named(s, r));
            (of, l)
        });
        let lines: Vec<_> = lines.collect();
        let branch = s.terms(here.as_deref()).branch;
        IdeResult::Ok((to, here, t.workspace.path.clone(), lines, branch))
    });
    let (to, here, folder, lines, branch) = asked.await??;

    let key = copies::home_key(running.host()?.as_ref(), &running.places.root);
    let mut known: Vec<NeighbourCopy> = Vec::new();
    for id in lines.iter().filter_map(|(id, _)| id.as_ref()) {
        if *id != id_of(here.as_deref())
            && !known.iter().any(|c| c.repository == *id)
            && let Some(copy) = copies::known(&key, id).await
        {
            known.push(copy);
        }
    }
    let (own, at) = (id_of(here.as_deref()).to_owned(), folder.clone());
    let (evidence, dropped) = blocking(move || {
        // Where it works, the line may not be in a commit yet: what counts is the file as it is.
        if let Some(IpcPath(dir)) = at {
            let commit = git::head(&dir).unwrap_or_default();
            known.push(NeighbourCopy { repository: own, dir, commit });
        }
        Ok(look_up(&known, lines))
    })
    .await?;

    let actor = Actor::Member { name: seat.member.clone(), role };
    let action = FactoryAction::SayWrongRepository { task, repository: to, why: in_a_line(&wrong.why, WHY), evidence };
    let request = FactoryRequest { id: uuid::Uuid::new_v4().simple().to_string(), action };
    running.factory.act(actor, request).await?;
    running.acted(&seat.member);
    // After the question: nobody writes in the folder any more. That it can't be counted stops nothing.
    if let Some(IpcPath(folder)) = folder
        && let Err(e) = note_count(running, task, here, folder, branch).await
    {
        tracing::warn!("factory: counting what #{task} has so far: {}", e.message);
    }
    let mut out = String::from("The person is asked. Stop here: change nothing more and end your turn.");
    if !dropped.is_empty() {
        let _ = write!(out, " Left out, because it is not there: {}.", dropped.join(", "));
    }
    Ok(out)
}

async fn note_count(
    running: &Arc<Running>,
    task: u32,
    repository: Option<RepositoryId>,
    folder: PathBuf,
    branch: String,
) -> IdeResult<()> {
    let places = running.places_in(repository.as_deref()).await?;
    let counted = blocking(move || count(&places, &folder, task, repository.as_deref(), &branch)).await?;
    running
        .factory
        .record(move |c| {
            written(c, task, counted.files, counted.added, counted.removed, Some(counted.base));
            Ok(())
        })
        .await
}

/// What whoever goes on with a moved task has to know, for its first prompt. The words of the Builder
/// before are data, as everything of the board is.
pub fn about(state: &State, task: &TaskRecord) -> Option<String> {
    let here = id_of(task.repository());
    let left: Vec<&Left> = task.left.iter().filter(|l| l.repository != here).collect();
    let last = left.last()?;
    let mut out = format!("Moved here from {}.", in_a_line(&state.repository_name(Some(&last.repository)), WORDS));
    let asked = state.decisions.iter().rev().find(|d| {
        d.kind == DecisionKind::WrongRepository
            && d.task == Some(task.card.id)
            && id_of(d.repository.as_deref()) == here
    });
    if let Some(d) = asked {
        let _ = write!(out, " What was found there: {}", d.why.as_deref().unwrap_or_default());
        for line in &d.impact {
            let _ = write!(out, "\n- {line}");
        }
    }
    for l in left {
        let Some(path) = &l.workspace else { continue };
        let count = so_far(l).map(|c| format!(" ({c})")).unwrap_or_default();
        let at = path.0.display();
        let _ = write!(out, "\nWhat was written before{count} is in {at}. Read it, but change nothing there.");
    }
    Some(out)
}

// ---------------------------------------------------------------------------------------------
// Clean Up

/// The folder at `path` as one the task left in another repository. `None` for one it works in, or left
/// where it is again.
pub fn left_at<'a>(task: &'a TaskRecord, path: &Path) -> Option<&'a Left> {
    let here = id_of(task.repository());
    let is_it = |l: &&Left| {
        l.repository != here
            && l.workspace.as_ref().is_some_and(|w| versions::same(&w.0, path) || w.0.starts_with(path))
    };
    task.left.iter().find(is_it)
}

/// The places the folder at `path` belongs to: those of the repository it was left in, else those of the task.
pub fn places_at(places: &Places, state: &State, task: &TaskRecord, path: &Path) -> IdeResult<Places> {
    match left_at(task, path) {
        Some(left) => places.of(state, elsewhere(Some(&left.repository))),
        None => places.of_task(state, task),
    }
}

/// Folders a clean-up may look at: the new work of their task has landed. Whether one can really go is
/// for the checks of every worktree.
pub fn offered(state: &State) -> Vec<(u32, &Left)> {
    let mut out = Vec::new();
    for t in state.tasks.values().filter(|t| t.card.state == TaskState::Done && t.landing.is_some()) {
        let here = id_of(t.repository());
        let left = t.left.iter().filter(|l| l.repository != here && l.workspace.is_some());
        out.extend(left.map(|l| (t.card.id, l)));
    }
    out
}

/// Those of them whose folder is gone. One that can't be looked at counts as there.
pub fn gone(places: &Places, state: &State) -> Vec<(u32, IpcPath)> {
    let is_gone = |left: &Left, path: &IpcPath| {
        let reached = places.of(state, elsewhere(Some(&left.repository)));
        reached.is_ok_and(|at| at.worktrees.parent().is_some_and(Path::is_dir))
            && std::fs::symlink_metadata(&path.0).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
    };
    let found = offered(state).into_iter().filter_map(|(id, left)| Some((id, left, left.workspace.as_ref()?)));
    found.filter(|(_, left, path)| is_gone(left, path)).map(|(id, _, path)| (id, path.clone())).collect()
}

/// Records what [`gone`] found. The branch stays named: it is still there.
pub fn note_gone(c: &mut Change<'_>, gone: &[(u32, IpcPath)]) {
    for (id, path) in gone {
        let Some(t) = c.state.tasks.get_mut(id) else { continue };
        for left in t.left.iter_mut().filter(|l| l.workspace.as_ref() == Some(path)) {
            left.workspace = None;
        }
        c.touch(*id);
    }
}

#[cfg(test)]
mod tests {
    use super::super::resources::tests::works_in;
    use super::super::versions::tests::{Project, git_in, project};
    use super::*;
    use ide_factory::Landing;

    fn places(p: &Project) -> Places {
        let base = p.root.parent().unwrap();
        Places {
            root: p.root.clone(),
            data: base.join("data"),
            worktrees: base.join("shop.worktrees"),
            tag: String::new(),
        }
    }

    /// A worktree of the project on a branch of its own.
    fn folder(p: &Project) -> PathBuf {
        let at = places(p).worktrees.join("ORD-846");
        git_in(&p.root, &["worktree", "add", "-q", "-b", "fix/ORD-846", &at.to_string_lossy(), "main"]);
        at
    }

    fn landing() -> Landing {
        Landing {
            version: 1,
            commit: "c1".into(),
            branch: "main".into(),
            at_ms: 5.0,
            candidate: "A".into(),
            rechecked: 1,
            suite_passed: None,
            suite_total: None,
            unsteady: vec![],
            unchecked: vec![],
            recovery_kept: true,
            built: false,
        }
    }

    fn left(repository: &str, path: &Path) -> Left {
        Left {
            repository: repository.into(),
            workspace: Some(IpcPath(path.to_path_buf())),
            branch: Some("fix/ORD-846".into()),
            files: 2,
            added: 18,
            removed: 3,
            base: None,
        }
    }

    #[test]
    fn everything_written_is_counted_also_what_is_in_no_commit() {
        let p = project();
        let at = folder(&p);
        let base = git_in(&at, &["rev-parse", "HEAD"]);
        let now = || count(&places(&p), &at, 59, None, "main").unwrap();
        assert_eq!(now(), Count { files: 0, added: 0, removed: 0, base: base.clone() });

        std::fs::write(at.join("a.txt"), "two\nthree\n").unwrap();
        git_in(&at, &["commit", "-qam", "Change it"]);
        std::fs::write(at.join("own.txt"), "own\nmore\n").unwrap();
        std::fs::write(at.join("new.txt"), "1\n2\n3\n").unwrap();
        std::fs::write(at.join(".env.local"), "KEY=1\n").unwrap();
        assert_eq!(now(), Count { files: 3, added: 6, removed: 1, base });
        assert!(at.join("new.txt").is_file(), "counting changes nothing");
    }

    #[test]
    fn a_folder_that_is_not_there_is_an_error_and_not_nothing() {
        let p = project();
        let gone = places(&p).worktrees.join("gone");
        assert!(count(&places(&p), &gone, 59, None, "main").is_err());
    }

    #[test]
    fn only_lines_that_are_there_are_shown() {
        let p = project();
        std::fs::write(p.root.join(".env"), "KEY=1\n").unwrap();
        let copy = NeighbourCopy { repository: HOME.into(), dir: p.root.clone(), commit: "c1".into() };
        let line = |file: &str, line: u32| {
            let text = "shows  it\nas it is".into();
            (Some(HOME.to_owned()), Line { text, file: file.into(), line, repository: None })
        };
        let whole = p.root.join("own.txt");
        let lines = vec![
            line("a.txt", 1),
            line(&whole.to_string_lossy(), 1),
            line("a.txt", 0),
            line("a.txt", 9),
            line("../a.txt", 1),
            line(".env", 1),
        ];
        let (found, dropped) = look_up(std::slice::from_ref(&copy), lines);
        let places: Vec<_> = found.iter().map(|e| e.at.as_ref().map(|a| (a.path.as_str(), a.line)).unwrap()).collect();
        assert_eq!(places, [("a.txt", 0), ("own.txt", 0)]);
        assert_eq!(found[0].text, "shows it as it is");
        assert_eq!(dropped.len(), 4);
        // A repository without a copy proves nothing.
        let (_, elsewhere) = look_up(&[copy], vec![(Some("payments".into()), line("a.txt", 1).1)]);
        assert_eq!(elsewhere.len(), 1);
    }

    #[test]
    fn a_repository_is_named_by_its_id_or_its_name() {
        let mut state = State::new("p", "orders", "web");
        works_in(&mut state, "payments", Path::new("/w/payments"));
        assert_eq!(named(&state, "Payments").as_deref(), Some("payments"));
        assert_eq!(named(&state, "orders").as_deref(), Some(HOME));
        assert_eq!(named(&state, "notify"), None);
    }

    #[test]
    fn what_was_left_is_offered_once_the_new_work_landed_and_not_where_the_task_is() {
        let mut state = State::new("p", "orders", "web");
        works_in(&mut state, "payments", Path::new("/w/payments"));
        let (old, new) = (Path::new("/w/orders.worktrees/ORD-846"), Path::new("/w/payments.worktrees/ORD-846"));
        let mut t = TaskRecord::new(59, "Total is wrong with a deposit", 1.0);
        t.card.repository = Some("payments".into());
        t.left = vec![left(HOME, old), left("payments", new)];
        state.tasks.insert(59, t);
        assert!(offered(&state).is_empty(), "it is not done");
        state.tasks.get_mut(&59).unwrap().card.state = TaskState::Done;
        assert!(offered(&state).is_empty(), "it did not land");
        state.tasks.get_mut(&59).unwrap().landing = Some(landing());
        let found: Vec<_> = offered(&state).into_iter().map(|(id, l)| (id, l.repository.as_str())).collect();
        assert_eq!(found, [(59, HOME)]);
        let t = &state.tasks[&59];
        assert!(left_at(t, old).is_some() && left_at(t, new).is_none());
    }

    #[test]
    fn only_a_folder_that_is_surely_gone_is_noted_as_gone() {
        let p = project();
        let at = folder(&p);
        let mut state = State::new("p", "orders", "web");
        works_in(&mut state, "payments", Path::new("/w/payments"));
        let mut t = TaskRecord::new(59, "Total is wrong with a deposit", 1.0);
        (t.card.repository, t.card.state) = (Some("payments".into()), TaskState::Done);
        (t.landing, t.left) = (Some(landing()), vec![left(HOME, &at)]);
        state.tasks.insert(59, t);
        assert!(gone(&places(&p), &state).is_empty());
        let away = Places { worktrees: PathBuf::from("/not/connected/shop.worktrees"), ..places(&p) };
        std::fs::remove_dir_all(&at).unwrap();
        assert!(gone(&away, &state).is_empty(), "its disk may not be connected");
        let found = gone(&places(&p), &state);
        assert_eq!(found, [(59, IpcPath(at))]);
        note_gone(&mut Change::new(&mut state, &Actor::Host, 9.0), &found);
        let left = &state.tasks[&59].left[0];
        assert_eq!((&left.workspace, left.branch.as_deref()), (&None, Some("fix/ORD-846")));
    }

    #[test]
    fn who_goes_on_reads_where_the_earlier_work_is() {
        let mut state = State::new("p", "orders", "web");
        works_in(&mut state, "payments", Path::new("/w/payments"));
        let mut t = TaskRecord::new(59, "Total is wrong with a deposit", 1.0);
        assert_eq!(about(&state, &t), None);
        t.card.repository = Some("payments".into());
        t.left = vec![left(HOME, Path::new("/w/orders.worktrees/ORD-846"))];
        let text = about(&state, &t).unwrap();
        assert!(text.starts_with("Moved here from orders."), "{text}");
        assert!(text.contains("(2 files, +18 −3) is in /w/orders.worktrees/ORD-846."), "{text}");
    }
}
