//! Builds and tests the project as its branch has it, in a copy of its own. The person's folder is
//! never built in, and the copy is gone when this ends.

use super::super::landing::{self, Suite};
use super::super::resources::Places;
use super::super::{blocking, checks, confine, saved};
use super::*;
use crate::project::{agent_worktrees_dir, project_key};
use futures::FutureExt as _;
use futures::future::BoxFuture;
use ide_factory::{MissingTool, PrepareStep, TriedCommand, TryState, secrets};
use ide_sdk::dotnet::DotnetStatus;
use std::collections::BTreeSet;
use std::sync::atomic::{AtomicUsize, Ordering};

/// The copy, beside those the team works in.
const COPY: &str = "setup-main";
/// In the host's private folder as long as there is a copy: the process that made it, its
/// commit, and [`FOLDER`] when the folder it is in was made for it.
const MADE: &str = "setup-copy";
const FOLDER: &str = "folder";
/// Failing tests a result names.
const MOST_FAILING: usize = 50;
/// Last lines kept of a run that says nothing better.
const LINES: usize = 12;

fn places(paths: &FactoryPaths) -> Places {
    let home = || dirs::home_dir().unwrap_or_else(|| paths.data.clone());
    Places {
        root: paths.root.clone(),
        data: paths.data.clone(),
        worktrees: agent_worktrees_dir(&paths.root, || {
            home().join(".openidea").join("worktrees").join(project_key(&paths.root))
        }),
        tag: String::new(),
    }
}

/// Removes a copy that an app left behind when it ended in the middle.
pub(super) fn clear_left_over(paths: &FactoryPaths) {
    let made = paths.data.join(MADE);
    let Ok(by) = std::fs::read_to_string(&made) else { return };
    let pid = by.split_whitespace().next().and_then(|pid| pid.parse::<u32>().ok());
    let another = pid.is_some_and(|pid| pid != std::process::id() && ide_core::process::process_alive(pid));
    if !another {
        remove(paths, &places(paths).worktrees.join(COPY));
    }
}

/// Whether the folder of the copies was made for a copy that is still there.
pub(super) fn made_folder(data: &Path) -> bool {
    std::fs::read_to_string(data.join(MADE)).is_ok_and(|made| made.split_whitespace().skip(2).any(|w| w == FOLDER))
}

/// Keeps what somebody wrote into the copy, which is about to be removed or reset. After an error
/// the copy has to stay as it is.
fn save(paths: &FactoryPaths, copy: &Path) -> IdeResult<()> {
    let made = std::fs::read_to_string(paths.data.join(MADE)).unwrap_or_default();
    // Its own commit is no work, also when the branch has moved on without it.
    let known: BTreeSet<String> = made.split_whitespace().skip(1).take(1).map(str::to_owned).collect();
    if let Some(kept) = saved::keep(&paths.data, copy, &known, saved::Kind::Setup)? {
        tracing::info!("the setup's copy of the project: {}", kept.said());
    }
    Ok(())
}

fn remove(paths: &FactoryPaths, copy: &Path) {
    // Without a removed copy the note stays, and the next start tries again.
    let removed = save(paths, copy)
        .and_then(|()| git::drop_checkout(&paths.root, copy))
        .map(|()| {
            // Only an empty folder can be removed like this. One that a start took over is the
            // team's, which may be about to make its first copy there.
            let taken_over = made::read(&paths.data).is_ok_and(|made| made.folder);
            if made_folder(&paths.data) && !taken_over {
                let _ = copy.parent().map(std::fs::remove_dir);
            }
        })
        .and_then(|()| Ok(std::fs::remove_file(paths.data.join(MADE))?));
    if let Err(e) = removed {
        tracing::warn!("removing the setup's copy of the project: {}", e.message);
    }
}

/// As part of a reading: whatever the project says, unless both results are known for this commit.
pub(super) async fn while_reading(
    open: &Arc<Open>,
    cancel: &CancellationToken,
    tell: &(dyn Fn() + Sync),
) -> IdeResult<()> {
    let Some(setup) = open.setup() else { return Ok(()) };
    if setup.sources.iter().any(|s| s.id == source::CHECKS && s.state == SourceState::Skipped) {
        return Ok(());
    }
    run(open, &[SetupCommand::Build, SetupCommand::Tests], false, cancel, tell).await
}

/// Runs the build or the tests again. The results arrive with the review.
pub(crate) async fn again(host: &Arc<Host>, window: &str, which: Vec<SetupCommand>) -> IdeResult<()> {
    let project = host.project(window)?;
    let paths = host.factory.paths(host, window)?;
    let open = host.factory.discovery().open(&paths)?;
    let setup = open.unaccepted()?;
    let facts = setup.facts.ok_or_else(|| IdeError::unavailable("The project was not read yet"))?;
    if facts.git != GitState::Ready {
        return Err(IdeError::unavailable("The project has no commit yet, so there is nothing to copy"));
    }
    let wanted: Vec<SetupCommand> = [SetupCommand::Build, SetupCommand::Tests]
        .into_iter()
        .filter(|w| which.contains(w) && facts.command(*w).command.is_some())
        .collect();
    if wanted.is_empty() {
        return Err(IdeError::invalid("Write the command first"));
    }
    let cancel = CancellationToken::new();
    std::mem::replace(&mut *open.trying.lock(), cancel.clone()).cancel();
    open.show(|r| wanted.iter().for_each(|w| r.facts().trying(*w)));
    told(&project.sink);
    let sink = project.sink.clone();
    super::super::spawn(&host.runtime.clone(), async move {
        let tell = || told(&sink);
        if let Err(e) = run(&open, &wanted, true, &cancel, &tell).await
            && e.kind != ErrorKind::Cancelled
        {
            tracing::warn!("trying the project's commands: {}", e.message);
        }
        tell();
    });
    Ok(())
}

/// Makes the copy, runs what is `wanted` in it and takes it away. `again`: also what is known.
async fn run(
    open: &Arc<Open>,
    wanted: &[SetupCommand],
    again: bool,
    cancel: &CancellationToken,
    tell: &(dyn Fn() + Sync),
) -> IdeResult<()> {
    let _one = open.copy.lock().await;
    // The start waited for the copy that was there, and wants no other.
    if open.unaccepted().is_err() {
        return Ok(());
    }
    let Some(facts) = open.setup().and_then(|s| s.facts) else { return Ok(()) };
    let lines: Vec<(SetupCommand, String)> =
        wanted.iter().filter_map(|w| Some((*w, facts.command(*w).command.clone()?))).collect();
    let (root, stop, chosen) = (open.root.clone(), cancel.clone(), open.branch());
    let main = blocking(move || {
        let branch = match chosen {
            Some(branch) => Some(branch),
            None => history::proposed_branch(&root, None, &stop)?,
        };
        let Some(branch) = branch else { return Ok(None) };
        Ok(git::commit_of(&root, &git::branch_ref(&branch))?.map(|commit| (branch, commit)))
    })
    .await?;
    let Some((branch, commit)) = main.filter(|_| !lines.is_empty()) else { return Ok(()) };
    let known = |(which, line): &(SetupCommand, String)| {
        matches!(facts.command(*which).state, TryState::Passed | TryState::Failed)
            && landing::known_suite(&open.paths.data, &commit, line).is_some()
    };
    if !again && lines.iter().all(known) {
        return Ok(());
    }
    let ended = in_copy(open, &lines, &branch, &commit, cancel, tell).await;
    let (paths, copy) = (open.paths.clone(), places(&open.paths).worktrees.join(COPY));
    blocking(move || {
        remove(&paths, &copy);
        Ok(())
    })
    .await?;
    match ended {
        Ok(()) => Ok(()),
        Err(e) if e.kind == ErrorKind::Cancelled => {
            open.show(|r| r.facts().nothing_runs());
            Err(e)
        }
        // The rest of the plan does not depend on it.
        Err(e) => lines
            .iter()
            .try_for_each(|(which, line)| keep(open, *which, line, Outcome::CanNotRun(None, Some(e.message.clone())))),
    }
}

async fn in_copy(
    open: &Arc<Open>,
    lines: &[(SetupCommand, String)],
    branch: &str,
    commit: &str,
    cancel: &CancellationToken,
    tell: &(dyn Fn() + Sync),
) -> IdeResult<()> {
    let places = places(&open.paths);
    let copy = places.worktrees.join(COPY);
    open.step(Step::Building, 0.0, format!("Building a copy of {branch}"));
    open.show(|r| lines.iter().for_each(|(which, _)| r.facts().trying(*which)));
    tell();
    let project = {
        let (paths, copy, commit) = (open.paths.clone(), copy.clone(), commit.to_owned());
        blocking(move || {
            std::fs::create_dir_all(&paths.data)?;
            // One that could not be removed before.
            save(&paths, &copy)?;
            git::drop_checkout(&paths.root, &copy)?;
            let missing = copy.parent().is_some_and(|folder| std::fs::symlink_metadata(folder).is_err());
            let folder = if missing || made_folder(&paths.data) { FOLDER } else { "" };
            std::fs::write(paths.data.join(MADE), format!("{} {commit} {folder}", std::process::id()))?;
            git::detached(&paths.root, &copy, &commit)?;
            Ok(git::in_checkout(&copy, &git::project_folder(&paths.root)?))
        })
        .await?
    };
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    let one = One { places: &places, data: &open.paths.data, from: &open.root, copy: &copy, project: &project, commit };
    let begins = |which: SetupCommand| {
        if which == SetupCommand::Tests {
            open.step(Step::Testing, 0.0, "Running the tests in the copy");
            tell();
        }
        futures::future::ready(Ok::<(), IdeError>(())).boxed()
    };
    let ends = |which: SetupCommand, line: &str, outcome: Outcome| -> IdeResult<()> {
        keep(open, which, line, outcome)?;
        tell();
        Ok(())
    };
    try_all(&one, lines, cancel, &begins, &ends).await
}

/// A copy that commands are run in.
struct One<'a> {
    places: &'a Places,
    data: &'a Path,
    /// The checkout whose packages it takes.
    from: &'a Path,
    copy: &'a Path,
    /// The project's folder in the copy.
    project: &'a Path,
    commit: &'a str,
}

/// Installs, then runs each line in turn. After a build that fails the tests are not run. An error of
/// `begins` ends it before that line.
async fn try_all<'a>(
    one: &One<'_>,
    lines: &[(SetupCommand, String)],
    cancel: &CancellationToken,
    begins: &(dyn Fn(SetupCommand) -> BoxFuture<'a, IdeResult<()>> + Sync),
    ends: &(dyn Fn(SetupCommand, &str, Outcome) -> IdeResult<()> + Sync),
) -> IdeResult<()> {
    let (places, project) = (one.places, one.project.to_path_buf());
    landing::packages(places, Some(one.from.to_path_buf()), one.copy, &project, cancel).await?;
    let mut built = Ok(());
    for (which, line) in lines {
        begins(*which).await?;
        if *which == SetupCommand::Tests
            && let Err(outcome) = built
        {
            return ends(*which, line, outcome);
        }
        let (at, places, text, stop) = (project.clone(), places.clone(), line.clone(), cancel.clone());
        let (ran, missing) = blocking(move || {
            let sandbox = confine::check(&places, &at);
            let ran = checks::run(&at, &text, sandbox.as_ref(), checks::TIMEOUT, &stop)?;
            let missing = if ran.passed() { None } else { missing(&at, &text, &ran) };
            Ok((ran, missing))
        })
        .await?;
        let outcome = outcome(*which, &ran, missing);
        built = match &outcome {
            Outcome::Passed(..) => Ok(()),
            Outcome::CanNotRun(missing, note) => Err(Outcome::CanNotRun(missing.clone(), note.clone())),
            Outcome::Failed { .. } => {
                Err(Outcome::CanNotRun(None, Some("The build fails, so the tests were not run.".into())))
            }
        };
        if ran.code.is_some() && !matches!(outcome, Outcome::CanNotRun(..)) {
            let counts = checks::counts(&ran.output).filter(|_| *which == SetupCommand::Tests);
            let suite = Suite { commit: one.commit.to_owned(), command: line.clone(), passed: ran.passed(), counts };
            landing::remember_suite(one.data, &suite);
        }
        ends(*which, line, outcome)?;
    }
    Ok(())
}

/// Who hears how far the host is while it makes a repository ready.
pub(crate) trait Report: Send + Sync {
    /// Before a stage or a command. `false`: nobody wants it any more.
    fn began(&self, step: PrepareStep) -> BoxFuture<'_, IdeResult<bool>>;
    /// A command has ended, or will not be run.
    fn tried(&self, result: TriedCommand) -> BoxFuture<'_, IdeResult<()>>;
}

/// Passes on the results nobody was told yet.
async fn tell_results(
    report: Option<&dyn Report>,
    results: &Mutex<Vec<TriedCommand>>,
    told: &AtomicUsize,
) -> IdeResult<()> {
    let Some(report) = report else { return Ok(()) };
    let new = results.lock()[told.load(Ordering::Acquire)..].to_vec();
    for result in new {
        report.tried(result).await?;
        told.fetch_add(1, Ordering::AcqRel);
    }
    Ok(())
}

/// Tries a repository's `build` and `tests` in a copy of `branch`, as its remote has it, or of the main
/// branch when that is empty. The copy is gone when this ends. Before the person `approved` the work
/// there nothing is run without a sandbox, and this is an error. One result for each command given, the
/// build's first. `report` hears of each as it begins and ends; when it wants no more, this is cancelled
/// before the next one.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn try_in(
    _host: &Arc<Host>,
    places: &Places,
    branch: &str,
    build: Option<&str>,
    tests: Option<&str>,
    approved: bool,
    report: Option<&dyn Report>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<TriedCommand>> {
    let given = [(SetupCommand::Build, build), (SetupCommand::Tests, tests)];
    let given = given.into_iter().filter_map(|(which, line)| Some((which, line?.trim().to_owned())));
    let lines: Vec<(SetupCommand, String)> = given.filter(|(_, line)| !line.is_empty()).collect();
    if lines.is_empty() {
        return Ok(Vec::new());
    }
    if let Some(why) = confine::missing(&places.root).filter(|_| !approved) {
        return Err(IdeError::unavailable(format!("The commands are tried when you approve. {why}")));
    }
    // One copy at a time, as in the setup.
    static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one = ONE.lock().await;
    let copy = places.worktrees.join(format!("setup-{}main", places.tag));
    let note = places.data.join(format!("{MADE}-{}", project_key(&places.root)));
    let (at, to, by, stop) = (places.clone(), copy.clone(), note.clone(), cancel.clone());
    let branch = branch.to_owned();
    let made = blocking(move || {
        let branch = if branch.is_empty() { history::proposed_branch(&at.root, None, &stop)? } else { Some(branch) };
        let commit = branch.map(|b| tip_of(&at.root, &b)).transpose()?.flatten();
        let commit = commit.ok_or_else(|| IdeError::unavailable("The repository has no commit yet"))?;
        std::fs::create_dir_all(&at.data)?;
        // One that an app left behind.
        drop_try(&at, &to, &by)?;
        std::fs::write(&by, format!("{} {commit}", std::process::id()))?;
        std::fs::create_dir_all(&at.worktrees)?;
        git::detached(&at.root, &to, &commit)?;
        Ok((git::in_checkout(&to, &git::project_folder(&at.root)?), commit))
    })
    .await;
    let (results, told) = (Mutex::new(Vec::new()), AtomicUsize::new(0));
    let ended = match &made {
        Err(e) => Err(e.clone()),
        Ok(_) if cancel.is_cancelled() => Err(IdeError::cancelled()),
        Ok((project, commit)) => {
            let one = One { places, data: &places.data, from: &places.root, copy: &copy, project, commit };
            let ends = |_: SetupCommand, line: &str, outcome: Outcome| -> IdeResult<()> {
                results.lock().push(tried(line, outcome));
                Ok(())
            };
            let (so_far, told, all) = (&results, &told, &lines);
            let begins = move |which: SetupCommand| {
                async move {
                    tell_results(report, so_far, told).await?;
                    // After a build that did not pass they are not run.
                    let skipped = so_far.lock().iter().any(|t: &TriedCommand| t.state != TryState::Passed);
                    let line = all.iter().find(|(w, _)| *w == which).filter(|_| !skipped);
                    if let (Some(report), Some((_, line))) = (report, line)
                        && !report.began(PrepareStep::Trying { command: line.clone() }).await?
                    {
                        return Err(IdeError::cancelled());
                    }
                    Ok(())
                }
                .boxed()
            };
            try_all(&one, &lines, cancel, &begins, &ends).await
        }
    };
    let heard = tell_results(report, &results, &told).await;
    let (at, to) = (places.clone(), copy);
    if let Err(e) = blocking(move || drop_try(&at, &to, &note)).await {
        tracing::warn!("removing the copy the commands were tried in: {}", e.message);
    }
    ended?;
    heard?;
    Ok(results.into_inner())
}

/// The newest commit of `branch` on the remote, else the person's own of that name.
fn tip_of(root: &Path, branch: &str) -> IdeResult<Option<String>> {
    let there = format!("refs/remotes/{}/{branch}", super::super::review::remote(root));
    match git::commit_of(root, &there)? {
        Some(commit) => Ok(Some(commit)),
        None => git::commit_of(root, &git::branch_ref(branch)),
    }
}

/// Removes the copy of [`try_in`]. Without a note of ours a folder there is somebody else's, and an error.
fn drop_try(places: &Places, copy: &Path, note: &Path) -> IdeResult<()> {
    let made = match std::fs::read_to_string(note) {
        Ok(made) => made,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if std::fs::symlink_metadata(copy).is_ok() {
                return Err(IdeError::unavailable(format!("{} is there already", copy.display())));
            }
            return Ok(());
        }
        Err(e) => return Err(e.into()),
    };
    let mut words = made.split_whitespace();
    let pid = words.next().and_then(|pid| pid.parse::<u32>().ok());
    if pid.is_some_and(|pid| pid != std::process::id() && ide_core::process::process_alive(pid)) {
        return Err(IdeError::unavailable("Another OpenIDEA tries the commands of this repository now"));
    }
    let known: BTreeSet<String> = words.take(1).map(str::to_owned).collect();
    if let Some(kept) = saved::keep(&places.data, copy, &known, saved::Kind::Setup)? {
        tracing::info!("the copy the commands were tried in: {}", kept.said());
    }
    git::drop_checkout(&places.root, copy)?;
    Ok(std::fs::remove_file(note)?)
}

fn tried(line: &str, outcome: Outcome) -> TriedCommand {
    let said = |text: String| secrets::mask(&text);
    let mut tried = TriedCommand {
        command: Some(line.to_owned()),
        from: None,
        state: TryState::CanNotRun,
        ms: None,
        passed: None,
        total: None,
        failing: Vec::new(),
        missing: None,
        note: None,
    };
    let counted = |counts: Option<(u32, u32)>| (counts.map(|c| c.0), counts.map(|c| c.1));
    match outcome {
        Outcome::Passed(ms, counts) => {
            (tried.state, tried.ms) = (TryState::Passed, Some(ms));
            (tried.passed, tried.total) = counted(counts);
        }
        Outcome::Failed { ms, counts, failing, note } => {
            (tried.state, tried.ms) = (TryState::Failed, Some(ms));
            (tried.passed, tried.total) = counted(counts);
            let masked = |f: ide_factory::FailingTest| ide_factory::FailingTest {
                name: said(ide_factory::setup::short(&f.name, 200)),
                why: f.why.map(|w| said(ide_factory::setup::short(&w, 200))),
            };
            tried.failing = failing.into_iter().take(MOST_FAILING).map(masked).collect();
            tried.note = note.map(said);
        }
        Outcome::CanNotRun(missing, note) => {
            tried.missing = missing.map(|m| MissingTool { said: said(m.said), ..m });
            tried.note = note.map(said);
        }
    }
    tried
}

#[derive(Debug, PartialEq)]
enum Outcome {
    /// Milliseconds; tests that passed, and all.
    Passed(f64, Option<(u32, u32)>),
    Failed {
        ms: f64,
        counts: Option<(u32, u32)>,
        failing: Vec<ide_factory::FailingTest>,
        note: Option<String>,
    },
    CanNotRun(Option<MissingTool>, Option<String>),
}

fn outcome(which: SetupCommand, ran: &checks::Ran, missing: Option<MissingTool>) -> Outcome {
    let ms = ran.duration.as_secs_f64() * 1000.0;
    let tests = which == SetupCommand::Tests;
    let counts = checks::counts(&ran.output).filter(|_| tests);
    if ran.passed() {
        return Outcome::Passed(ms, counts);
    }
    if missing.is_some() {
        return Outcome::CanNotRun(missing, None);
    }
    let failing = if tests { checks::failing(&ran.output) } else { Vec::new() };
    let tail = checks::plain(&ran.tail(LINES)).trim().to_owned();
    let note = match ran.code {
        Some(_) => Some(tail).filter(|t| failing.is_empty() && !t.is_empty()),
        None if ran.timed_out => {
            Some(format!("It was stopped after {} minutes.\n{tail}", checks::TIMEOUT.as_secs() / 60).trim().to_owned())
        }
        None => Some(format!("It ended without a result.\n{tail}").trim().to_owned()),
    };
    Outcome::Failed { ms, counts, failing, note }
}

/// Puts the result into the review, unless the person changed the command meanwhile.
fn keep(open: &Open, which: SetupCommand, line: &str, outcome: Outcome) -> IdeResult<()> {
    open.change(|r, rules| {
        if r.accepted_ms.is_some() || r.facts().command(which).command.as_deref() != Some(line) {
            return Ok(());
        }
        let facts = r.facts();
        match outcome {
            Outcome::Passed(ms, counts) => facts.passed(which, ms, counts),
            Outcome::Failed { ms, counts, failing, note } => facts.failed(which, ms, counts, failing, note),
            Outcome::CanNotRun(missing, note) => facts.can_not_run(which, missing, note),
        }
        r.conclude(rules);
        talk::write(r);
        Ok(())
    })
}

/// The tool without which `line` could not run in `dir`.
fn missing(dir: &Path, line: &str, ran: &checks::Ran) -> Option<MissingTool> {
    let output = checks::plain(&ran.output);
    if line.split_whitespace().any(|word| word == "dotnet") {
        let installer = ide_core::process::find_executable("dotnet-install", &ide_core::tool_path::search_path_in(dir));
        let found = dotnet_missing(&ide_sdk::dotnet::status(dir), &output, installer.is_some());
        if found.is_some() {
            return found;
        }
    }
    matches!(ran.code, Some(126 | 127 | 9009)).then(|| no_tool(line, &output))
}

/// A program that is not there, in the words of the shell.
fn no_tool(line: &str, output: &str) -> MissingTool {
    let mut said = output.lines().map(str::trim).filter(|l| {
        let l = l.to_lowercase();
        l.contains("not found") || l.contains("not recognized") || l.contains("permission denied")
    });
    let said = said.next_back().unwrap_or_else(|| output.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or(""));
    // "sh: 1: vitest: not found", "sh: vitest: command not found"
    let named = ["command not found", "not found"].iter().find_map(|end| {
        let before = said.strip_suffix(end)?.trim_end().strip_suffix(':')?;
        before.rsplit(": ").next()
    });
    let first = line.split_whitespace().find(|w| !w.contains('=')).unwrap_or(line);
    let name = named.map(str::trim).filter(|n| !n.is_empty() && !n.contains(' ')).unwrap_or(first);
    let said = if said.is_empty() { format!("{name} could not be started") } else { said.to_owned() };
    MissingTool {
        name: ide_factory::setup::short(name, 60),
        said: ide_factory::setup::short(&said, 200),
        install: None,
    }
}

/// The .NET this project needs and this computer does not have. `installer`: `dotnet-install` is there.
fn dotnet_missing(status: &DotnetStatus, output: &str, installer: bool) -> Option<MissingTool> {
    let major = |version: &str| version.trim().split('.').next()?.parse::<u32>().ok();
    let after = |words: &str| major(output.split_once(words)?.1.trim_start_matches([' ', '\'', '"']));
    let pinned = status.global_json.as_ref().and_then(|g| major(g.version.as_deref()?));
    let newest = status.sdks.iter().filter_map(|s| major(s.version.as_deref()?)).max();
    let (wanted, said) = if !status.found || newest.is_none() {
        (pinned, "This computer has no .NET SDK.".to_owned())
    } else if let Some(target) = after("does not support targeting .NET ") {
        (Some(target), format!("The project is made for .NET {target}, and this computer has {}.", newest?))
    } else if output.contains("You must install or update .NET") {
        let target = after("version '")?;
        (Some(target), format!("The tests run on .NET {target}, and this computer does not have it."))
    } else if status.effective.is_none() {
        let wanted = pinned?;
        let version = status.global_json.as_ref()?.version.as_deref()?;
        // The same major is there, only an older one.
        let has = if newest == Some(wanted) { "another version of it".to_owned() } else { newest?.to_string() };
        (Some(wanted), format!("global.json asks for .NET {version}, and this computer has {has}."))
    } else {
        return None;
    };
    let channel = wanted.map_or("LTS".to_owned(), |v| format!("{v}.0"));
    let install = match () {
        () if installer => format!("dotnet-install --channel {channel}"),
        () if cfg!(windows) => format!(
            "powershell -NoProfile -Command \"& ([scriptblock]::Create((irm https://dot.net/v1/dotnet-install.ps1))) -Channel {channel}\""
        ),
        () => format!("curl -fsSL https://dot.net/v1/dotnet-install.sh | bash -s -- --channel {channel}"),
    };
    Some(MissingTool { name: wanted.map_or(".NET".into(), |v| format!(".NET {v}")), said, install: Some(install) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_sdk::dotnet::GlobalJson;

    fn ran(code: Option<i32>, output: &str) -> checks::Ran {
        checks::Ran { code, output: output.into(), duration: Duration::from_secs(2), timed_out: false }
    }

    fn status(found: bool, sdks: &[&str], pinned: Option<&str>, effective: Option<&str>) -> DotnetStatus {
        let sdk = |version: &&str| ide_sdk::Sdk {
            path: PathBuf::from("/sdk").into(),
            name: (*version).into(),
            version: Some((*version).into()),
            source: "path".into(),
            home: None,
            extra: None,
        };
        DotnetStatus {
            found,
            sdks: sdks.iter().map(sdk).collect(),
            effective: effective.map(Into::into),
            global_json: pinned.map(|version| GlobalJson {
                path: PathBuf::from("/orders/global.json").into(),
                in_project: true,
                error: None,
                version: Some(version.into()),
                roll_forward: None,
            }),
        }
    }

    #[test]
    fn a_missing_dotnet_is_named_with_what_installs_it() {
        let read = |s: &DotnetStatus, output: &str| dotnet_missing(s, output, true);
        let pinned = read(&status(true, &["8.0.404"], Some("9.0.100"), None), "").unwrap();
        assert_eq!(pinned.name, ".NET 9");
        assert_eq!(pinned.said, "global.json asks for .NET 9.0.100, and this computer has 8.");
        assert_eq!(pinned.install.as_deref(), Some("dotnet-install --channel 9.0"));

        let none = read(&status(false, &[], None, None), "sh: dotnet: command not found").unwrap();
        assert_eq!((none.name.as_str(), none.said.as_str()), (".NET", "This computer has no .NET SDK."));

        let there = status(true, &["8.0.404"], None, Some("8.0.404"));
        let target = "error NETSDK1045: The current .NET SDK does not support targeting .NET 9.0.  Either target";
        assert_eq!(read(&there, target).unwrap().name, ".NET 9");
        let runtime = "You must install or update .NET to run this application.\nFramework: 'Microsoft.NETCore.App', version '7.0.0' (arm64)";
        assert_eq!(read(&there, runtime).unwrap().name, ".NET 7");
        assert_eq!(read(&there, "error CS1002: ; expected"), None, "a mistake in the code is no missing tool");
        let script = dotnet_missing(&there, target, false).unwrap().install.unwrap();
        assert!(script.contains("dot.net/v1/dotnet-install") && script.contains("9.0"), "{script}");
    }

    #[tokio::test]
    async fn a_repository_is_tried_in_a_copy_that_is_gone_afterwards() {
        use super::super::super::versions::tests::{git_in, project};
        let p = project();
        let places = Places {
            root: p.root.clone(),
            data: p.dir.path().join("data"),
            worktrees: p.worktrees.clone(),
            tag: "orders-".into(),
        };
        let base = p.dir.path().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let host = Host::new(crate::HostConfig::for_test(&base)).shared();
        let cancel = CancellationToken::new();
        assert!(try_in(&host, &places, "", None, Some("  "), false, None, &cancel).await.unwrap().is_empty());
        let before = git_in(&p.root, &["worktree", "list", "--porcelain"]);
        let results = try_in(&host, &places, "main", Some("exit 3"), Some("exit 0"), false, None, &cancel).await;
        if confine::missing(&p.root).is_some() {
            assert_eq!(results.unwrap_err().kind, ErrorKind::Unavailable);
        } else {
            let states: Vec<TryState> = results.unwrap().into_iter().map(|t| t.state).collect();
            assert_eq!(states, [TryState::Failed, TryState::CanNotRun]);
        }
        // Once the person agreed, it is tried with a sandbox or without one.
        let agreed = try_in(&host, &places, "main", Some("exit 0"), Some("exit 3"), true, None, &cancel).await.unwrap();
        let states: Vec<TryState> = agreed.into_iter().map(|t| t.state).collect();
        assert_eq!(states, [TryState::Passed, TryState::Failed]);
        assert!(try_in(&host, &places, "gone", Some("exit 0"), None, true, None, &cancel).await.is_err());
        assert_eq!(git_in(&p.root, &["worktree", "list", "--porcelain"]), before);

        // Somebody's own folder of that name is not touched.
        let mine = p.worktrees.join("setup-orders-main");
        std::fs::create_dir_all(&mine).unwrap();
        std::fs::write(mine.join("a.txt"), "mine\n").unwrap();
        try_in(&host, &places, "main", Some("exit 0"), None, true, None, &cancel).await.unwrap_err();
        assert_eq!(std::fs::read_to_string(mine.join("a.txt")).unwrap(), "mine\n");
    }

    #[test]
    fn another_missing_tool_is_named_in_its_own_words() {
        let of = |line: &str, output: &str| {
            let tool = no_tool(line, output);
            assert_eq!(tool.install, None);
            (tool.name, tool.said)
        };
        let said = |name: &str, said: &str| (name.to_owned(), said.to_owned());
        assert_eq!(of("pnpm test", "sh: pnpm: command not found\n"), said("pnpm", "sh: pnpm: command not found"));
        assert_eq!(
            of("npm test", "> vitest\n\nsh: 1: vitest: not found\n"),
            said("vitest", "sh: 1: vitest: not found")
        );
        assert_eq!(of("CI=1 make test", ""), said("make", "make could not be started"));
    }

    #[test]
    fn a_run_says_what_is_known_of_it() {
        let tests = SetupCommand::Tests;
        assert_eq!(outcome(tests, &ran(Some(0), "all good"), None), Outcome::Passed(2000.0, None));
        let Outcome::Failed { failing, note, .. } = outcome(tests, &ran(Some(1), "\u{1b}[31mkaputt\u{1b}[0m"), None)
        else {
            panic!("it failed")
        };
        assert_eq!((failing.len(), note.as_deref()), (0, Some("kaputt")));
        let named = "test totals::rounds ... FAILED\n---- totals::rounds stdout ----\nthread 'x' panicked at a.rs:1:1:\nno total\n";
        let Outcome::Failed { failing, note, .. } = outcome(tests, &ran(Some(101), named), None) else {
            panic!("it failed")
        };
        assert_eq!((failing[0].name.as_str(), failing[0].why.as_deref(), note), ("rounds", Some("no total"), None));
        let slow = checks::Ran { timed_out: true, ..ran(None, "test 1") };
        let Outcome::Failed { note, .. } = outcome(SetupCommand::Build, &slow, None) else { panic!("it failed") };
        assert_eq!(note.as_deref(), Some("It was stopped after 20 minutes.\ntest 1"));
    }
}
