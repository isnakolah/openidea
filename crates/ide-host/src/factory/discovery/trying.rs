//! Builds and tests the project as its branch has it, in a copy of its own. The person's folder is
//! never built in, and the copy is gone when this ends.

use super::super::landing::{self, Suite};
use super::super::resources::Places;
use super::super::{blocking, checks, confine, saved};
use super::*;
use crate::project::{agent_worktrees_dir, project_key};
use ide_factory::{MissingTool, TryState};
use ide_sdk::dotnet::DotnetStatus;
use std::collections::BTreeSet;

/// The copy, beside those the team works in.
const COPY: &str = "setup-main";
/// In the host's private folder as long as there is a copy: the process that made it, its
/// commit, and [`FOLDER`] when the folder it is in was made for it.
const MADE: &str = "setup-copy";
const FOLDER: &str = "folder";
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
    let (root, stop) = (open.root.clone(), cancel.clone());
    let main = blocking(move || {
        let Some(branch) = history::main_branch(&root, None, &stop)? else { return Ok(None) };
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
    landing::packages(&places, Some(open.root.clone()), &copy, &project, cancel).await?;
    let mut built = Ok(());
    for (which, line) in lines {
        if *which == SetupCommand::Tests {
            open.step(Step::Testing, 0.0, "Running the tests in the copy");
            tell();
            if let Err(outcome) = built {
                keep(open, *which, line, outcome)?;
                return Ok(());
            }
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
            let suite = Suite { commit: commit.to_owned(), command: line.clone(), passed: ran.passed(), counts };
            landing::remember_suite(&open.paths.data, &suite);
        }
        keep(open, *which, line, outcome)?;
        tell();
    }
    Ok(())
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
