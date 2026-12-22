//! Merges a proven candidate. It is merged in a copy, the project's own tests (and a game's play
//! tests) run there on the merged result, and only then the branch moves forward, in one step and only from
//! where the copy began. What the person has open and not committed is never touched.

use super::checks;
use super::resources::Places;
use super::runner::Running;
use super::{confine, gate, git};
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::line::Start;
use ide_factory::state::EffectOutcome;
use ide_factory::{Candidate, Landing, Proof, ProofKind, StartKind, State};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Names the merge of a candidate in the history, so that a repeated landing finds it.
const TRAILER: &str = "Factory-Landing";
const SUITES: &str = "suites.json";
/// What the factory itself writes into the project.
const OWN: [&str; 2] = [ide_factory::policy::AGREEMENT, super::design::FOLDER];

/// What is known of a landing besides its commit, kept until the record has it.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Found {
    commit: String,
    rechecked: u32,
    suite: Option<(u32, u32)>,
    #[serde(default)]
    unsteady: Vec<String>,
}

/// How the project's own tests ended on a commit of the branch.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Suite {
    commit: String,
    command: String,
    passed: bool,
    counts: Option<(u32, u32)>,
}

enum Merge {
    /// The copy holds the merge; its commit.
    Made(String),
    /// Files that could not be merged, and the conflict itself.
    Conflict { files: Vec<String>, diff: String },
}

pub async fn integrate(
    running: &Arc<Running>,
    task: u32,
    letter: &str,
    cancel: &CancellationToken,
) -> IdeResult<EffectOutcome> {
    let (title, candidate, branch, kind, tests, made_in) = running
        .factory
        .read(|s| {
            let record = s.tasks.get(&task)?;
            let candidate = record.candidates.iter().find(|k| k.letter == letter)?.clone();
            // Checks with a test in the project are run again with it.
            let tests = record.checks.iter().filter(|k| k.test.is_some()).count() as u32;
            let made_in = record.workspace.path.as_ref().map(|p| p.0.clone());
            Some((record.card.title.clone(), candidate, s.delegation.branch.clone(), s.kind.clone(), tests, made_in))
        })
        .await?
        .ok_or_else(|| IdeError::not_found(format!("#{task} has no candidate {letter}")))?;
    let landed = |found: Found| EffectOutcome::Integrated {
        landing: Landing {
            // The record gives the number.
            version: 0,
            commit: found.commit,
            branch: branch.clone(),
            at_ms: super::now_ms(),
            candidate: letter.to_owned(),
            rechecked: found.rechecked,
            suite_passed: found.suite.map(|s| s.0),
            suite_total: found.suite.map(|s| s.1),
            // The commit is kept as a version; a copy that runs without a build is not made.
            recovery_kept: false,
            unsteady: found.unsteady,
        },
    };

    let places = running.places.clone();
    let mark = format!("{TRAILER}: #{task}{letter} {}", candidate.commit);
    let note = places.data.join(format!("landing-{task}-{letter}.json"));
    let (root, target, sought, kept) = (places.root.clone(), branch.clone(), mark.clone(), note.clone());
    let (head, already) = super::blocking(move || {
        let head = git::commit_of(&root, &git::branch_ref(&target))?
            .ok_or_else(|| IdeError::unavailable(format!("The branch {target} does not exist")))?;
        Ok((head.clone(), landed_before(&root, &head, &sought, &kept)?))
    })
    .await?;
    if let Some(found) = already {
        return Ok(landed(found));
    }

    let stage = stage(&places.worktrees, task);
    let (root, copy, from, with) = (places.root.clone(), stage.clone(), head.clone(), candidate.clone());
    let message = format!("{title} (#{task})\n\n{mark}\n");
    let merged = super::blocking(move || merge(&root, &copy, &from, &with, &message)).await?;
    let commit = match merged {
        Merge::Made(commit) => commit,
        Merge::Conflict { files, diff } => {
            let bytes = diff.len() as f64;
            let digest = running.factory.keep_proof(diff.into_bytes(), "text/plain").await?;
            let proof = Proof {
                digest,
                kind: ProofKind::Diff,
                title: "What could not be merged".into(),
                detail: Some(files.join(", ")),
                moment_ms: None,
                bytes,
                available: true,
            };
            let reason = format!(
                "it conflicts with what landed on {branch} meanwhile, in {}. Merge {branch} into your branch and solve it there",
                files.join(", ")
            );
            return Ok(EffectOutcome::Rejected { reason, proof: vec![proof], conflict: true, files });
        }
    };

    // The tests that came with it are part of the project now. What its Tester ran besides says nothing
    // about the merge that they don't.
    let project = stage.join(git_folder(&places.root).await?);
    let mut unsteady = Vec::new();
    let mut again = false;
    let plays = kind == super::game::kind().id;
    let line = checks::suite(&project);
    let _room = if plays || line.is_some() {
        let start = Start { kind: StartKind::Landing, task: Some(task), member: None, what: line.clone() };
        let there = |s: &State| s.tasks.contains_key(&task);
        let room = super::erase(gate::room(running, start, there, cancel)).await?;
        Some(room.ok_or_else(|| IdeError::not_found(format!("There is no task #{task}")))?)
    } else {
        None
    };
    if plays {
        match play(running, &places, &project, (&stage, &head, &commit), cancel, &mut unsteady).await? {
            Plays::Held => again = true,
            Plays::NotHere => {}
            Plays::Broke { reason, proof } => {
                return Ok(EffectOutcome::Rejected { reason, proof: vec![proof], conflict: false, files: vec![] });
            }
        }
    }

    let mut suite = None;
    let mut tested = None;
    if let Some(line) = line {
        packages(&places, made_in, &stage, &project, cancel).await?;
        let ran = run_twice(&places, &project, &line, cancel, &mut unsteady).await?;
        // One that never ends may be the candidate's doing: what was there before tells.
        if checks::could_not_run(&ran) && !ran.timed_out {
            // This computer's fault: tried again later, and nobody's work goes back for it.
            return Ok(EffectOutcome::Failed {
                reason: format!("the project's tests (`{line}`) could not be run here: {}", ran.how()),
            });
        }
        again = true;
        let now = Suite {
            commit: commit.clone(),
            command: line.clone(),
            passed: ran.passed(),
            counts: checks::counts(&ran.output),
        };
        if !now.passed {
            // Only what this candidate broke is its fault.
            let (root, copy, base) = (places.root.clone(), stage.clone(), head.clone());
            let before = match known_suite(&places.data, &head, &line) {
                Some(before) => before,
                None => {
                    super::blocking(move || git::detached(&root, &copy, &base)).await?;
                    let ran = run_in(&places, &project, &line, cancel).await?;
                    let before = Suite {
                        commit: head.clone(),
                        command: line.clone(),
                        passed: ran.passed(),
                        counts: checks::counts(&ran.output),
                    };
                    remember_suite(&places.data, &before);
                    before
                }
            };
            if worse(&before, &now) {
                let proof = log(running, &line, &commit, &ran).await?;
                let count = now.counts.map(|(p, all)| format!(", {} of {all} failed", all - p)).unwrap_or_default();
                let reason = format!("the project's tests (`{line}`) fail with it{count}");
                return Ok(EffectOutcome::Rejected { reason, proof: vec![proof], conflict: false, files: vec![] });
            }
        }
        suite = now.counts;
        tested = Some(now);
    }
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }

    // The factory's own files join only now: a check like “only these files changed” is about the work.
    let (root, copy) = (places.root.clone(), stage.clone());
    let commit = super::blocking(move || {
        git::detached(&root, &copy, &commit)?;
        let folder = git::project_folder(&root)?;
        with_own_files(&root, &copy.join(folder))
    })
    .await?;
    if let Some(now) = tested {
        remember_suite(&places.data, &Suite { commit: commit.clone(), ..now });
    }

    let found = Found { commit: commit.clone(), rechecked: if again { tests } else { 0 }, suite, unsteady };
    let (root, copy, target, saved) = (places.root.clone(), stage, branch.clone(), found.clone());
    super::blocking(move || {
        let text = serde_json::to_vec(&saved).map_err(|e| IdeError::internal(e.to_string()))?;
        ide_vfs::write_atomic_private(&note, &text)?;
        advance(&root, &target, &head, &commit)?;
        if let Err(e) = git::drop_checkout(&root, &copy) {
            tracing::warn!("removing the landing copy {}: {}", copy.display(), e.message);
        }
        Ok(())
    })
    .await?;
    Ok(landed(found))
}

fn stage(worktrees: &Path, task: u32) -> PathBuf {
    worktrees.join(format!("land-{task}"))
}

/// The copy of a merge that was turned down: its task may be set aside and never come back.
pub async fn forget(running: &Arc<Running>, task: u32) {
    let (root, copy) = (running.places.root.clone(), stage(&running.places.worktrees, task));
    if let Err(e) = super::blocking(move || git::drop_checkout(&root, &copy)).await {
        tracing::warn!("removing the copy of a merge: {}", e.message);
    }
}

async fn git_folder(root: &Path) -> IdeResult<String> {
    let root = root.to_path_buf();
    super::blocking(move || git::project_folder(&root)).await
}

/// The packages the merged result needs: those of the workspace it was made in, then whatever else
/// landed meanwhile asks for. Without them the tests say what is missing.
async fn packages(
    places: &Places,
    made_in: Option<PathBuf>,
    stage: &Path,
    project: &Path,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let Some(line) = checks::install(project) else { return Ok(()) };
    if let Some(from) = made_in.filter(|p| p.is_dir()) {
        let to = stage.to_path_buf();
        let copied = super::blocking(move || match ide_vcs::Repo::discover(&from)? {
            Some(repo) => repo.clone_dependencies(&to).map(|copy| copy.warning),
            None => Ok(None),
        });
        if let Some(warning) = copied.await.unwrap_or_else(|e| Some(e.message)) {
            tracing::warn!("packages for a landing: {warning}");
        }
    }
    let ran = run_in(places, project, line, cancel).await?;
    if !ran.passed() {
        tracing::warn!("`{line}` for a landing: {}\n{}", ran.how(), ran.tail(10));
    }
    Ok(())
}

async fn run_in(places: &Places, dir: &Path, line: &str, cancel: &CancellationToken) -> IdeResult<checks::Ran> {
    let (places, dir, line, cancel) = (places.clone(), dir.to_path_buf(), line.to_owned(), cancel.clone());
    super::blocking(move || checks::run(&dir, &line, confine::check(&places, &dir).as_ref(), checks::TIMEOUT, &cancel))
        .await
}

/// A run that failed is repeated once on the same result: one that passes then says nothing
/// against the candidate, and is remembered as unsteady. One that took its whole time is not.
async fn run_twice(
    places: &Places,
    dir: &Path,
    line: &str,
    cancel: &CancellationToken,
    unsteady: &mut Vec<String>,
) -> IdeResult<checks::Ran> {
    let first = run_in(places, dir, line, cancel).await?;
    if first.passed() || first.timed_out {
        return Ok(first);
    }
    let second = run_in(places, dir, line, cancel).await?;
    if !second.passed() {
        return Ok(first);
    }
    unsteady.push(line.to_owned());
    Ok(second)
}

async fn log(running: &Arc<Running>, line: &str, commit: &str, ran: &checks::Ran) -> IdeResult<Proof> {
    let text = ran.log(line, commit);
    let bytes = text.len() as f64;
    let digest = running.factory.keep_proof(text, "text/plain").await?;
    Ok(Proof {
        digest,
        kind: ProofKind::Log,
        title: line.to_owned(),
        detail: Some(format!("{}, on the merged result", ran.how())),
        moment_ms: None,
        bytes,
        available: true,
    })
}

enum Plays {
    Held,
    /// This computer can't run the game.
    NotHere,
    Broke {
        reason: String,
        proof: Proof,
    },
}

/// Plays all of the game's play tests on the merged result. One that fails is played once more, and
/// then on what was there before: only what this candidate broke is its fault.
async fn play(
    running: &Arc<Running>,
    places: &Places,
    project: &Path,
    (stage, before, merged): (&Path, &str, &str),
    cancel: &CancellationToken,
    unsteady: &mut Vec<String>,
) -> IdeResult<Plays> {
    let failed = |played: &[super::game::Played]| -> Vec<(String, String)> {
        played.iter().filter_map(|p| Some((p.name.clone(), p.wrong.clone()?))).collect()
    };
    let Some(first) = super::game::play_suite(project, None, cancel).await? else { return Ok(Plays::NotHere) };
    let mut wrong = failed(&first);
    if wrong.is_empty() {
        return Ok(Plays::Held);
    }
    let names = |wrong: &[(String, String)]| wrong.iter().map(|(name, _)| name.clone()).collect::<Vec<_>>();
    let Some(second) = super::game::play_suite(project, Some(&names(&wrong)), cancel).await? else {
        return Ok(Plays::NotHere);
    };
    let still = failed(&second);
    let (keep, passed): (Vec<_>, Vec<_>) =
        wrong.into_iter().partition(|(name, _)| still.iter().any(|(n, _)| n == name));
    unsteady.extend(passed.into_iter().map(|(name, _)| name));
    wrong = keep;
    if wrong.is_empty() {
        return Ok(Plays::Held);
    }
    let at = |commit: &str| {
        let (root, copy, commit) = (places.root.clone(), stage.to_path_buf(), commit.to_owned());
        super::blocking(move || git::detached(&root, &copy, &commit))
    };
    at(before).await?;
    let old = super::game::play_suite(project, Some(&names(&wrong)), cancel).await;
    at(merged).await?;
    let old = failed(&old?.unwrap_or_default());
    wrong.retain(|(name, _)| !old.iter().any(|(n, _)| n == name));
    if wrong.is_empty() {
        return Ok(Plays::Held);
    }
    let text = wrong.iter().map(|(name, why)| format!("{name}\n{why}\n")).collect::<Vec<_>>().join("\n");
    let bytes = text.len() as f64;
    let digest = running.factory.keep_proof(text.into_bytes(), "text/plain").await?;
    let proof = Proof {
        digest,
        kind: ProofKind::Log,
        title: "Play tests on the merged result".into(),
        detail: None,
        moment_ms: None,
        bytes,
        available: true,
    };
    let (name, why) = &wrong[0];
    let more = if wrong.len() > 1 { format!(", and {} more", wrong.len() - 1) } else { String::new() };
    Ok(Plays::Broke { reason: format!("“{name}” does not hold any more ({why}){more}"), proof })
}

/// Whether tests that passed before fail now. Without counts only a red suite over a green one
/// says so.
fn worse(before: &Suite, now: &Suite) -> bool {
    match (before.passed, before.counts, now.counts) {
        (true, _, _) => true,
        (false, Some((old, old_all)), Some((new, new_all))) => new < old || new_all - new > old_all - old,
        // It failed before and nobody can tell what is new: don't blame the candidate, and the
        // landing carries no count.
        (false, _, _) => false,
    }
}

fn suites(data: &Path) -> Vec<Suite> {
    std::fs::read(data.join(SUITES)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn known_suite(data: &Path, commit: &str, command: &str) -> Option<Suite> {
    suites(data).into_iter().find(|s| s.commit == commit && s.command == command)
}

fn remember_suite(data: &Path, suite: &Suite) {
    let mut all = suites(data);
    all.retain(|s| s.commit != suite.commit || s.command != suite.command);
    all.push(suite.clone());
    let from = all.len().saturating_sub(20);
    let written = serde_json::to_vec(&all[from..]).map_err(|e| e.to_string());
    let written =
        written.and_then(|b| ide_vfs::write_atomic_private(&data.join(SUITES), &b).map_err(|e| e.to_string()));
    if let Err(e) = written {
        tracing::warn!("remembering the test result: {e}");
    }
}

/// The landing of this candidate, when the branch already has it.
fn landed_before(root: &Path, head: &str, mark: &str, note: &Path) -> IdeResult<Option<Found>> {
    let found =
        git::text(root, &["log", "-n", "1", "--format=%H", "--fixed-strings", &format!("--grep={mark}"), head, "--"])?;
    let Some(commit) = found.lines().next().map(str::to_owned) else { return Ok(None) };
    let saved: Option<Found> = std::fs::read(note).ok().and_then(|b| serde_json::from_slice(&b).ok());
    Ok(Some(saved.filter(|s| s.commit == commit).unwrap_or(Found { commit, ..Default::default() })))
}

/// Merges the candidate in a copy of the branch.
fn merge(root: &Path, stage: &Path, head: &str, candidate: &Candidate, message: &str) -> IdeResult<Merge> {
    if git::commit_of(root, &candidate.commit)?.is_none() {
        return Err(IdeError::not_found(format!("The commit of candidate {} is gone", candidate.letter)));
    }
    git::detached(root, stage, head)?;
    let identity = git::identity(stage)?;
    let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
    args.extend(["merge", "--no-ff", "--no-verify", "--quiet", "-m", message, &candidate.commit]);
    let out = git::run(stage, &args)?;
    if out.ok {
        let commit = git::head(stage)?;
        if commit == head {
            return Err(IdeError::invalid("The branch already has everything in this candidate"));
        }
        return Ok(Merge::Made(commit));
    }
    let conflicts = git::text(stage, &["diff", "--name-only", "--diff-filter=U", "-z"])?;
    let files: Vec<String> = conflicts.split('\0').filter(|f| !f.is_empty()).map(str::to_owned).collect();
    let diff = git::text(stage, &["diff", "--no-ext-diff"])?;
    git::run(stage, &["merge", "--abort"])?;
    if files.is_empty() {
        return Err(IdeError::unavailable(format!("Git could not merge it: {} {}", out.stderr, out.stdout.trim())));
    }
    Ok(Merge::Conflict { files, diff })
}

/// Adds the factory's own files, as they are now, to the merge in the copy: they enter the history
/// with a version and never by themselves. Answers the commit that has them. Ignored ones stay out.
fn with_own_files(root: &Path, project: &Path) -> IdeResult<String> {
    for folder in OWN {
        let (from, to) = (root.join(folder), project.join(folder));
        // A link would bring in something else.
        if !std::fs::symlink_metadata(&from).is_ok_and(|m| m.is_dir()) {
            continue;
        }
        if std::fs::symlink_metadata(&to).is_ok() {
            std::fs::remove_dir_all(&to)?;
        }
        copy_files(&from, &to)?;
        // An ignored folder is an error to name, not to have.
        if git::run(project, &["check-ignore", "--quiet", "--no-index", "--", folder])?.ok {
            continue;
        }
        git::text(project, &["add", "-A", "--", folder])?;
    }
    if !git::run(project, &["diff", "--cached", "--quiet"])?.ok {
        let identity = git::identity(project)?;
        let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
        args.extend(["commit", "--amend", "--no-edit", "--no-verify", "--quiet"]);
        git::text(project, &args)?;
    }
    git::head(project)
}

fn copy_files(from: &Path, to: &Path) -> IdeResult<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let at = to.join(entry.file_name());
        if kind.is_dir() {
            copy_files(&entry.path(), &at)?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), at)?;
        }
    }
    Ok(())
}

/// Moves `branch` from `from` to `to`, together with the checkout that has it. Git itself refuses
/// where that would touch a file with changes that are not committed.
fn advance(root: &Path, branch: &str, from: &str, to: &str) -> IdeResult<()> {
    let Some(checkout) = git::checkout_of(root, branch)? else {
        git::text(root, &["update-ref", "-m", "factory: landed", &git::branch_ref(branch), to, from])?;
        return Ok(());
    };
    if git::head(&checkout)? != from {
        return Err(IdeError::unavailable(format!("{branch} moved while the merge was tested. It is merged again.")));
    }
    let busy = git::text(&checkout, &["rev-parse", "--git-dir"])?;
    let busy = checkout.join(busy);
    if ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]
        .iter()
        .any(|f| busy.join(f).exists())
    {
        return Err(IdeError::unavailable(format!(
            "You are in the middle of a merge or rebase on {branch}. The version waits until that is finished."
        )));
    }
    let changed = git::text(&checkout, &["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, to])?;
    let changed: BTreeSet<&str> = changed.split('\0').filter(|f| !f.is_empty()).collect();
    let status = git::text(&checkout, &["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"])?;
    let folder = git::project_folder(root)?;
    let own: Vec<PathBuf> = OWN.iter().map(|f| Path::new(&folder).join(f)).collect();
    let mut in_the_way = Vec::new();
    let mut newer = Vec::new();
    for line in status.split('\0') {
        let (Some(state), Some(path)) = (line.get(..2), line.get(3..)) else { continue };
        if !changed.contains(path) {
            continue;
        }
        // Left by a landing that was cut off: the file already is what it is about to become.
        if state.starts_with([' ', '?']) && is_as_in(&checkout, path, to)? {
            git::text(&checkout, &["--literal-pathspecs", "add", "-A", "--", path])?;
        } else if own.iter().any(|f| Path::new(path).starts_with(f)) {
            newer.push(path.to_owned());
        } else {
            in_the_way.push(path.to_owned());
        }
    }
    if !in_the_way.is_empty() {
        let more = in_the_way.len().saturating_sub(3);
        in_the_way.truncate(3);
        let rest = if more > 0 { format!(" and {more} more") } else { String::new() };
        return Err(IdeError::unavailable(format!(
            "You have changes in {}{rest} that are not committed, and this version changes the same files. Commit them or put \
             them aside, and it lands. Nothing was changed.",
            in_the_way.join(", ")
        )));
    }
    // The factory went on writing its own files meanwhile. The version gets what was tested, the
    // folder keeps what is there now.
    let kept: Vec<(&String, Option<Vec<u8>>)> =
        newer.iter().map(|path| (path, std::fs::read(checkout.join(path)).ok())).collect();
    let moved = newer.iter().try_for_each(|path| as_in(&checkout, path, to)).and_then(|()| {
        git::text(
            &checkout,
            &["-c", "merge.autostash=false", "merge", "--ff-only", "--no-overwrite-ignore", "--quiet", to],
        )
        .map(drop)
    });
    for (path, bytes) in kept {
        let at = checkout.join(path);
        match bytes {
            Some(bytes) => ide_vfs::write_atomic(&at, &bytes).map(drop)?,
            None if at.exists() => std::fs::remove_file(&at)?,
            None => {}
        }
        if moved.is_err() {
            git::run(&checkout, &["--literal-pathspecs", "reset", "--quiet", "--", path])?;
        }
    }
    moved
}

/// Makes one file, and what is staged of it, what `commit` has.
fn as_in(checkout: &Path, path: &str, commit: &str) -> IdeResult<()> {
    if git::run(checkout, &["rev-parse", "--verify", "--quiet", &format!("{commit}:{path}")])?.ok {
        return git::text(checkout, &["--literal-pathspecs", "checkout", "--quiet", commit, "--", path]).map(drop);
    }
    git::text(checkout, &["--literal-pathspecs", "rm", "--quiet", "--force", "--ignore-unmatch", "--", path])?;
    match std::fs::remove_file(checkout.join(path)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

fn is_as_in(checkout: &Path, path: &str, commit: &str) -> IdeResult<bool> {
    let wanted = git::run(checkout, &["rev-parse", "--verify", "--quiet", &format!("{commit}:{path}")])?;
    let at: PathBuf = checkout.join(path);
    if std::fs::symlink_metadata(&at).is_err() {
        return Ok(!wanted.ok);
    }
    let have = git::run(checkout, &["hash-object", "--", path])?;
    Ok(wanted.ok && have.ok && have.stdout == wanted.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Shop {
        _dir: tempfile::TempDir,
        root: PathBuf,
        stage: PathBuf,
    }

    fn shop() -> Shop {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("shop");
        std::fs::create_dir(&root).unwrap();
        let shop = Shop { _dir: dir, stage: base.join("shop.worktrees/land-1"), root };
        shop.git(&["init", "-q", "-b", "main"]);
        shop.git(&["config", "user.email", "a@example.com"]);
        shop.git(&["config", "user.name", "A"]);
        shop.write("a.txt", "one\n");
        shop.write("b.txt", "one\n");
        git::commit_all(&shop.root, "first").unwrap();
        shop
    }

    impl Shop {
        fn git(&self, args: &[&str]) -> String {
            git::text(&self.root, args).unwrap()
        }
        fn write(&self, path: &str, text: &str) {
            std::fs::write(self.root.join(path), text).unwrap();
        }
        fn read(&self, path: &str) -> String {
            std::fs::read_to_string(self.root.join(path)).unwrap()
        }
        /// A commit on a branch of its own that writes `path`; `main` stays checked out.
        fn candidate(&self, path: &str, text: &str) -> Candidate {
            self.git(&["checkout", "-q", "-b", "work"]);
            self.write(path, text);
            git::commit_all(&self.root, "work").unwrap();
            let commit = git::head(&self.root).unwrap();
            self.git(&["checkout", "-q", "main"]);
            Candidate {
                letter: "A".into(),
                round: 1,
                commit,
                base: String::new(),
                branch: "work".into(),
                by: "Builder-1".into(),
                at_ms: 0.0,
                files: 1,
                added: 1,
                removed: 1,
                state: ide_factory::CandidateState::Passed,
                note: None,
            }
        }
        fn merged(&self, candidate: &Candidate) -> (String, String) {
            let head = git::head(&self.root).unwrap();
            match merge(&self.root, &self.stage, &head, candidate, "Work (#1)\n\nFactory-Landing: #1A x\n").unwrap() {
                Merge::Made(commit) => (head, commit),
                Merge::Conflict { files, .. } => panic!("{files:?}"),
            }
        }
    }

    #[test]
    fn a_merge_lands_beside_open_edits_and_never_over_them() {
        let shop = shop();
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        assert_eq!(shop.read("a.txt"), "one\n", "the copy is not the person's checkout");

        shop.write("a.txt", "mine\n");
        let refused = advance(&shop.root, "main", &head, &commit).unwrap_err().message;
        assert!(refused.contains("a.txt"), "{refused}");
        assert_eq!((shop.read("a.txt"), git::head(&shop.root).unwrap()), ("mine\n".into(), head.clone()));

        shop.write("a.txt", "one\n");
        shop.write("b.txt", "mine\n");
        advance(&shop.root, "main", &head, &commit).unwrap();
        assert_eq!((shop.read("a.txt"), shop.read("b.txt")), ("two\n".into(), "mine\n".into()));
        let found = landed_before(&shop.root, &commit, "Factory-Landing: #1A x", Path::new("none")).unwrap();
        assert_eq!(found.unwrap().commit, commit);
    }

    #[test]
    fn a_landing_cut_off_half_way_is_finished() {
        let shop = shop();
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        // The file was written, the branch did not move.
        shop.write("a.txt", "two\n");
        advance(&shop.root, "main", &head, &commit).unwrap();
        assert_eq!(git::head(&shop.root).unwrap(), commit);
        assert!(shop.git(&["status", "--porcelain"]).is_empty());
    }

    #[test]
    fn a_conflict_names_its_files_and_a_moved_branch_is_not_overwritten() {
        let shop = shop();
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        shop.write("a.txt", "three\n");
        git::commit_all(&shop.root, "meanwhile").unwrap();
        assert!(advance(&shop.root, "main", &head, &commit).is_err());
        assert_eq!(shop.read("a.txt"), "three\n");
        let now = git::head(&shop.root).unwrap();
        let Merge::Conflict { files, diff } = merge(&shop.root, &shop.stage, &now, &candidate, "x").unwrap() else {
            panic!("no conflict")
        };
        assert_eq!(files, ["a.txt"]);
        assert!(diff.contains("three") && diff.contains("two"));
    }

    #[test]
    fn a_suite_that_was_red_before_blames_only_new_failures() {
        let suite = |passed, counts| Suite { commit: String::new(), command: String::new(), passed, counts };
        assert!(worse(&suite(true, None), &suite(false, None)));
        assert!(!worse(&suite(false, Some((40, 42))), &suite(false, Some((41, 43)))));
        assert!(worse(&suite(false, Some((40, 42))), &suite(false, Some((39, 42)))));
        assert!(!worse(&suite(false, None), &suite(false, None)));
    }

    #[test]
    fn the_factorys_own_files_enter_the_history_with_a_version_only() {
        let shop = shop();
        shop.git(&["switch", "-q", "-c", "work"]);
        shop.write("a.txt", "two\n");
        git::commit_all(&shop.root, "work").unwrap();
        let commit = git::head(&shop.root).unwrap();
        shop.git(&["switch", "-q", "main"]);
        let head = git::head(&shop.root).unwrap();
        std::fs::create_dir_all(shop.root.join(".openidea/factory")).unwrap();
        shop.write(".openidea/factory/plan.md", "plan 1\n");
        shop.write(".openidea/other.txt", "mine\n");
        shop.write("b.txt", "not committed\n");

        shop.git(&["worktree", "add", "-q", "--detach", &shop.stage.to_string_lossy(), &head]);
        git::text(&shop.stage, &["merge", "--no-ff", "-q", "-m", "landing", &commit]).unwrap();
        let to = with_own_files(&shop.root, &shop.stage).unwrap();
        // The record moved on while the merge was tested.
        shop.write(".openidea/factory/plan.md", "plan 2\n");
        advance(&shop.root, "main", &head, &to).unwrap();

        assert_eq!(git::head(&shop.root).unwrap(), to);
        assert_eq!(shop.git(&["show", "HEAD:.openidea/factory/plan.md"]), "plan 1");
        assert_eq!(
            (shop.read(".openidea/factory/plan.md").as_str(), shop.read("a.txt").as_str()),
            ("plan 2\n", "two\n")
        );
        let status = shop.git(&["status", "--porcelain", "--untracked-files=all"]);
        assert_eq!(status, " M .openidea/factory/plan.md\n M b.txt\n?? .openidea/other.txt");
        assert_eq!(shop.git(&["log", "-1", "--format=%P"]), format!("{head} {commit}"));
    }
}
